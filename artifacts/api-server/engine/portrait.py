"""Normalize before detection so the editing and rendering planes match."""
import cv2 as cv
import numpy as np
from PIL import Image, ImageOps

cv.setNumThreads(1)

def normalize(img):
    img=ImageOps.exif_transpose(img).convert('RGBA')
    alpha=img.getchannel('A')
    bbox=alpha.point(lambda v: 255 if v>12 else 0).getbbox()
    if not bbox or min(bbox[2]-bbox[0],bbox[3]-bbox[1])<64:
        raise ValueError('캐릭터가 비어 있거나 너무 작습니다. 더 큰 이미지를 선택하세요.')
    if alpha.getextrema()[0]<13:
        img=ImageOps.expand(img.crop(bbox),border=8,fill=0)
    img.thumbnail((1024,1100), Image.Resampling.LANCZOS)
    return img


def face_box(img, root):
    import onnxruntime as ort
    options=ort.SessionOptions()
    options.intra_op_num_threads=2
    net=ort.InferenceSession(str(root/'face.onnx'),options,providers=['CPUExecutionProvider'])
    rgb=Image.new('RGB',img.size,'white');rgb.paste(img,mask=img.getchannel('A'))
    scale=600/max(img.size)
    w,h=[round(n*scale) for n in img.size];x,y=(640-w)//2,(640-h)//2
    frame=Image.new('RGB',(640,640),(114,)*3);frame.paste(rgb.resize((w,h)),(x,y))
    tensor=cv.dnn.blobFromImage(np.asarray(frame),1/255.)
    out=net.run(None,{'images':tensor})[0][0].T
    candidates=out[out[:,4]>.29]
    if not len(candidates): return None
    boxes=candidates[:,:4].copy();boxes[:,:2]-=boxes[:,2:]/2
    ids=cv.dnn.NMSBoxes(boxes.tolist(),candidates[:,4].tolist(),.29,.45)
    if len(ids)>1: raise ValueError('얼굴이 여러 개입니다. 한 명만 남도록 자른 뒤 다시 선택하세요.')
    cx,cy,bw,bh,conf=candidates[ids[0]]
    return (cx-x)/scale,(cy-y)/scale,bw/scale,bh/scale,conf


def detect(img,root,reasons=None):
    if reasons is None: reasons=[]
    w,h=img.size; a=np.asarray(img); y,x=np.indices((h,w),dtype=np.float32)
    gray=cv.cvtColor(a,cv.COLOR_RGBA2GRAY).astype(np.float32)
    visible=a[:,:,3]>128
    if visible.sum()<500 or gray[visible].std()<4: raise ValueError('얼굴을 찾지 못했습니다. 정면 캐릭터 이미지를 선택하세요.')
    box=face_box(img,root)
    if box is None:
        cx,cy,bw,bh,score=w/2,h*.37,min(w*.68,h*.51),min(w*.68,h*.51),0
    else: cx,cy,bw,bh,score=box
    if box is None: reasons.append('얼굴을 감지하지 못함')
    elif score<.48: reasons.append('얼굴 인식 신뢰도가 낮음')
    if bw<110 or bw<w*.23: reasons.append('얼굴이 작음')
    if cy-bh*.5<0 or cy+bh*.5>h: reasons.append('얼굴 일부가 잘림')
    eyes=[]
    for side in [-1,1]:
        dx=(x-cx)*side/bw;dy=(y-cy)/bh
        window=(dx>.09)&(dx<.395)&(dy>-.355)&(dy<.15)&visible
        # Weight the dark iris more than isolated lashes and outlines.
        weights=np.clip(175-gray,0,130)*window*np.exp(-((dx-.228)**2+(dy+.09)**2)/.024)
        if weights.sum()<bw*bh*.17:
            reasons.append('왼쪽 눈이 불분명함' if side<0 else '오른쪽 눈이 불분명함');eyes.extend([cx+side*bw*.23,cy-.09*bh])
        else: eyes.extend([(x*weights).sum()/weights.sum(),(y*weights).sum()/weights.sum()+.019*bh])
    lx,ly,rx,ry=eyes;gap=rx-lx;mid=(lx+rx)/2
    if abs(ry-ly)>gap*.22: reasons.append('양쪽 눈의 높이 차이가 큼')
    mx=mid-(ry-ly)*.5;my=(ly+ry)/2+gap*.57
    area=(abs(x-mx)<gap*.23)&(abs(y-my)<gap*.17)&visible
    red=a[:,:,0].astype(float)-a[:,:,1]; lip=area&((red>29)|(gray<137))
    if lip.sum()>max(2,gap*gap*.0006): mx,my=np.median(x[lip]),np.median(y[lip])
    else: reasons.append('입 위치가 불분명함')
    chin=max(my+.20*gap,cy+.42*bh)
    values=[lx/w,ly/h,rx/w,ry/h,mx/w,my/h,mid/w,chin/h,gap*.29/w,gap*.16/w,bw*.50/w]
    if min(values)<.005 or max(values)>.995: reasons.append('기준점이 화면 밖에 있음')
    return [round(float(np.clip(v,.005,.995)),6) for v in values],bool(reasons)


def photo_face(im,root):
    w,h=im.size
    img=Image.new('RGB',(w,h),'white');img.paste(im,mask=im.getchannel('A'))
    net=cv.FaceDetectorYN_create(str(root/'photo.onnx'),'',(w,h),.78,.35,100)
    _,rows=net.detect(cv.cvtColor(np.asarray(img),cv.COLOR_RGB2BGR))
    if rows is None:return None
    rows=[row for row in rows if row[-1]>.89 or row[3]<h*.2]
    if not rows:return None
    if len(rows)>1:raise ValueError('여러 명의 얼굴이 있습니다. 한 명만 남도록 잘라 주세요.')
    return rows[0].tolist()
