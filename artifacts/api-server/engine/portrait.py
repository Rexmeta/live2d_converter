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
