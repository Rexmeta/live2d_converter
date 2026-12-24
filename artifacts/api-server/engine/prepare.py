"""Extract appearance variables only. Never use source pixels as animation geometry."""
import io,base64,json,sys
from pathlib import Path
import cv2 as cv
import numpy as np
import onnxruntime as ort
from PIL import Image,ImageOps,UnidentifiedImageError
from portrait import face_box,photo_face,normalize
from master import encode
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

def profile(im):
    face=photo_face(im,ROOT)
    if face:
        x,y,w,h=face[:4];cx=x+w/2;cy=y+h*.51
    else:
        box=face_box(im,ROOT)
        if not box:raise ValueError('얼굴이 보이는 사진 또는 일러스트 한 장을 선택하세요.')
        cx,cy,w,h,_=box
    rgba=np.asarray(im);rgb=rgba[:,:,:3].astype(float);visible=rgba[:,:,3]>100
    yy,xx=np.ogrid[:im.height,:im.width];u=np.abs((xx-cx)/w);v=(yy-cy)/h
    def sample(region, fallback):
        a=rgb[region&visible]
        return np.median(a,axis=0) if len(a)>10 else np.array(fallback)
    def hexcolor(color):return '#'+''.join('%02x'%int(t) for t in np.clip(color,0,255))
    skin=sample((u<.23)&(v>.08)&(v<.25),[227,177,153]);
    hair=sample(((v<-.49)&(v>-.73)&(u<.43))|((u>.47)&(u<.65)&(v>-.33)&(v<.24)),[71,52,64])
    gray=rgb.mean(axis=2);saturation=np.ptp(rgb,axis=2)
    eyes=(u>.12)&(u<.33)&(v>-.19)&(v<.04)&visible&(gray<skin.mean()*.77)
    iris=sample(eyes&(saturation>15),[70,69,97]);iris=np.clip(iris+(iris-iris.mean())*.6,22,225)
    region=(u<.44)&(v>.83)&(v<1.35)&visible
    garment=sample(region,[49,43,58]);
    accent=sample(region&(saturation>48)&(gray<175),iris)
    jacket=bool(region.sum() and gray[region].std()>47 and abs(gray[region].mean()-gray[region].min())>86)

    nearhair=np.linalg.norm(rgb-hair,axis=2)<69
    locks=visible&nearhair&(u>.4)&(u<.74)&(v>.23)&(v<1.2)
    length=float(np.percentile(np.broadcast_to(v,visible.shape)[locks],90)) if locks.sum()>.015*w*h else .1
    bands=((gray<skin.mean()*.5)&visible&(u<.21)&(v>.46)&(v<.73)).sum(axis=1)>.22*w
    choker=bool(np.count_nonzero(bands&~np.roll(bands,1))>=2)

    bang=float((nearhair&visible&(u<.17)&(v>-.35)&(v<-.24)).sum()/max(1,.037*w*h))
    return dict(skin=hexcolor(skin),hair=hexcolor(hair),iris=hexcolor(iris),cloth=hexcolor(garment),
                jacket=jacket,accent=hexcolor(accent),long=bool(length>.55),fringe=bang>.46,choker=bool(choker),width=round(float(np.clip(w/h,.81,1.12)),3),
                eyeSize=round(float(np.clip(.84+eyes.sum()/(w*h)*6,.84,1.16)),3),
                sweep=round(float(np.clip((cx/im.width-.5)*4,-.6,.6)),3))


def prepare(data):
    im=isolate(decode(data['image']))
    return dict(image=encode(im),profile=profile(im),proof={'외형 참고':thumbnail(im)})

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
