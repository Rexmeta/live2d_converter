"""Isolate one subject and prepare the approved character image before rigging."""
import io,base64,json,sys
from pathlib import Path
import cv2 as cv
import numpy as np
import onnxruntime as ort
from PIL import Image,ImageOps,UnidentifiedImageError
from portrait import face_box,photo_face,normalize
from library import encode
from master import thumbnail
ROOT=Path(__file__).resolve().parents[3]/'.cache/puppet'
cv.setNumThreads(1)

def decode(raw,limit=1536):
    im=Image.open(io.BytesIO(base64.b64decode(raw,validate=True)),formats=['PNG','JPEG','WEBP','GIF','BMP','TIFF','AVIF'])
    if im.width*im.height>16000000 or min(im.size)<64:raise ValueError('64픽셀 이상, 1600만 화소 이하 이미지를 선택하세요.')
    im=ImageOps.exif_transpose(im).convert('RGBA');im.thumbnail((limit,limit),Image.Resampling.LANCZOS)
    return im

def isolate(im):
    if (np.asarray(im.getchannel('A'))<20).mean()>.04:return normalize(im)
    # A close cropped face may have no background at all. A saliency model
    # otherwise deletes hair continuing beyond all four edges of the frame.
    box=face_box(im,ROOT)
    if box and box[2]>.73*im.width and box[3]>.65*im.height:
        sample=np.asarray(im.convert('RGB').resize((48,48)),dtype=np.float32)
        if all(np.std(c,axis=0).mean()>9 for c in (sample[:,0],sample[:,-1],sample[0],sample[-1])):
            return normalize(im)
    opts=ort.SessionOptions();opts.intra_op_num_threads=2
    net=ort.InferenceSession(str(ROOT/'segment.onnx'),opts,providers=['CPUExecutionProvider'])
    frame=np.asarray(im.convert('RGB').resize((320,320)),np.float32)/255
    inp=((frame-[.485,.456,.406])/[.229,.224,.225]).astype('float32').transpose(2,0,1)[None]
    mask=net.run([net.get_outputs()[0].name],{net.get_inputs()[0].name:inp})[0].squeeze()
    lo,hi=mask.min(),mask.max()
    if hi-lo<.08:raise ValueError('배경과 캐릭터를 구분하기 어렵습니다. 대비가 큰 배경이나 투명 PNG를 사용하세요.')
    mask=cv.resize((mask-lo)/(hi-lo),im.size,interpolation=cv.INTER_CUBIC)
    mask=np.clip((mask-.18)/.59,0,1)
    # Saliency can prefer a bright coat over a small face. Project a soft
    # head prior from the unmasked subject before trimming the transparent margin.
    landmark=photo_face(im,ROOT)
    if landmark or box:
        if landmark:
            x,y,w,h=landmark[:4];cx=x+w/2;cy=y+h*.44
        else:cx,cy,w,h,_=box
        yy,xx=np.ogrid[:im.height,:im.width]
        d=((xx-cx)/(.61*w))**2+((yy-cy)/(.74*h))**2
        if np.mean(mask[d<.36])<.85:
            mask=np.maximum(mask,np.clip((1-d)*8,0,1))
    if (mask>.5).mean()<.035:raise ValueError('분리된 인물이 너무 작습니다. 인물 한 명이 크게 보이게 잘라 주세요.')
    # Keep small detached hair details close to the main matte but reject
    # isolated background fragments well outside the subject.
    _,labels,stats,_=cv.connectedComponentsWithStats(np.uint8(mask>.25))
    if len(stats)>1:
        largest=1+np.argmax(stats[1:,4]);far=cv.distanceTransform(np.uint8(labels!=largest),cv.DIST_L2,3)
        mask[(labels!=largest)&(far>min(im.size)*.025)&(stats[labels,4]<stats[largest,4]*.03)]=0
    im.putalpha(Image.fromarray(np.uint8(mask*np.asarray(im.getchannel('A')))))
    return normalize(im)

def stylize(im,style):
    if style=='original':return im
    rgb=np.array(im.convert('RGB'));a=im.getchannel('A')
    if style=='cartoon':
        smooth=cv.bilateralFilter(rgb,9,60,7);smooth=cv.bilateralFilter(smooth,9,45,7)
        out=np.uint8(np.clip(np.rint(smooth/24)*24,0,255));edge=cv.Canny(cv.cvtColor(smooth,cv.COLOR_RGB2GRAY),43,105)
        out=np.uint8(out*(1-.74*cv.GaussianBlur(edge,(3,3),.55)[:,:,None]/255))
    else:
        out=cv.stylization(rgb[:,:,::-1].copy(),sigma_s=48,sigma_r=.38)[:,:,::-1];out=cv.addWeighted(out,.7,rgb,.3,0)
    res=Image.fromarray(out);res.putalpha(a);return res

def prepare(data):
    im=isolate(decode(data['image']));scope=data.get('scope','original');style=data.get('style','original')
    photo=photo_face(im,ROOT);box=None if photo else face_box(im,ROOT)
    proof={'배경 분리':thumbnail(im)}
    if data.get('reference'):return dict(image=encode(im),proof=proof)
    if not photo and not box:raise ValueError('얼굴을 찾지 못했습니다. 한 명의 정면 원본을 선택하거나 AI 완성을 사용하세요.')
    if photo:
        x,y,w,h=photo[:4];cx=x+w*.5;cy=y+h*.5
    else:cx,cy,w,h,_=box
    # Length is measured from the face, never from transparent margins.
    remaining=(im.height-cy)/max(1,h)
    if scope in ('upper','full') and remaining<({'upper':1.24,'full':2.95}[scope]):
        raise ValueError('선택한 범위가 원본에 충분히 보이지 않습니다. AI 완성을 켜거나 범위를 줄여 주세요.')
    if scope in ('face','upper'):
        extent=1.04 if scope=='face' else 2.65
        half=w*(1.07 if scope=='face' else 1.84)
        im=im.crop((max(0,int(cx-half)),max(0,int(cy-1.35*h)),min(im.width,int(cx+half)),min(im.height,int(cy+extent*h))))
    im=stylize(im,style);proof['완성 캐릭터']=thumbnail(im)
    return dict(image=encode(im),width=im.width,height=im.height,proof=proof,photo=bool(photo is not None),message='머리 끝과 몸의 범위를 확인하세요. 잘린 부분은 AI 완성으로 보완할 수 있습니다.')

if __name__=='__main__':
    try:
        data=json.load(sys.stdin)
        if data.get('background'):
            im=decode(data['image'],1280).convert('RGB');buf=io.BytesIO();im.save(buf,'JPEG',quality=90)
            out=dict(image=base64.b64encode(buf.getvalue()).decode())
        else:out=prepare(data)
    except (OSError,cv.error,Image.DecompressionBombError):out=dict(error=422,message='이미지를 읽지 못했습니다. PNG 또는 JPG로 변환하세요.')
    except ValueError as e:out=dict(error=422,message=str(e))
    print(json.dumps(out))
