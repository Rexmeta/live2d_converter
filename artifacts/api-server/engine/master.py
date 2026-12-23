"""Construct animation layers only from a newly rendered, registered master.
The upload is never used as texture. Geometry is in master pixels throughout.
"""
import io, base64
import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw
from psd_tools import PSDImage


def thumbnail(image):
    img=image.copy(); img.thumbnail((420,420),Image.Resampling.LANCZOS)
    flat=Image.new('RGB',img.size,'#484258');flat.paste(img,mask=img.getchannel('A'))
    buf=io.BytesIO();flat.save(buf,'JPEG',quality=88)
    return base64.b64encode(buf.getvalue()).decode()


def matte(image):
    """Use the connected outer solid color, not all green pixels in clothes."""
    rgba=np.array(image.convert('RGBA'));rgb=rgba[:,:,:3].astype('float32')
    if np.mean(rgba[:,:,3]<12)>.1: return image.convert('RGBA')
    edge=np.concatenate([rgb[:6].reshape(-1,3),rgb[:,:5].reshape(-1,3),rgb[:,-5:].reshape(-1,3)])
    color=np.median(edge,axis=0)
    chroma=color[1]-max(color[0],color[2])>65
    if chroma:
        similarity=rgb[:,:,1]-np.maximum(rgb[:,:,0],rgb[:,:,2]); raw=similarity>60
        distance=(color[1]-max(color[0],color[2]))-similarity
    else:
        distance=np.linalg.norm(rgb-color,axis=2);raw=distance<39
    _,labels=cv.connectedComponents(raw.astype('uint8'))
    ids=np.unique(np.r_[labels[0],labels[:,0],labels[:,-1]])
    bg=np.isin(labels,ids[ids>0]);
    if bg.mean()<.08 or bg.mean()>.96:
        raise ValueError('배경과 캐릭터가 분리되지 않았습니다. 마스코트 방식으로 다시 그려 보세요.')
    a=(~bg).astype('uint8')*255
    if chroma:
        near=cv.dilate(bg.astype('uint8'),np.ones((5,5),np.uint8))>0
        # Remove the fringe without desaturating green details inside the costume.
        rgba[:,:,1][near]=np.minimum(rgba[:,:,1],np.maximum(rgb[:,:,0],rgb[:,:,2])+4)[near]
    rgba[:,:,3]=cv.GaussianBlur(a,(3,3),.65)
    return Image.fromarray(rgba)


def refine_mouth(img,points):
    # Track dark lip strokes separately from skin redness, especially on warm skin.
    w,h=img.size; lx,ly,rx,ry=points[:4];gap=(rx-lx)*w
    cx=(lx+rx)*w/2;eye=(ly+ry)*h/2;chin=points[7]*h
    x,y=round(cx-.31*gap),round(eye+.35*(chin-eye))
    region=np.array(img)[max(0,y):round(eye+.84*(chin-eye)),max(0,x):round(cx+.31*gap),:3].astype('float32')
    if not region.size:return
    luma=cv.cvtColor(region,cv.COLOR_RGB2GRAY); contrast=np.median(luma)-luma
    red=region[:,:,0]-region[:,:,1];mask=(contrast>39)|(red>np.median(red)+32)
    rows=np.sum(mask,axis=1);best=int(np.argmax(rows))
    if rows[best]<.065*gap:return
    iy,ix=np.where(mask);near=abs(iy-best)<gap*.095
    if not near.any():return
    lo,hi=np.percentile(ix[near],[1,99]);center=(lo+hi)/2+max(0,x)
    if abs(center-cx)>.14*gap:return
    points[4]=round(float(center/w),6); points[5]=round(float((np.median(iy[near])+y)/h),6)
    points[9]=round(float(np.clip((hi-lo)*.54,gap*.13,gap*.28)/w),6)


def layers(image,points):
    w,h=image.size
    lx,ly,rx,ry,mx,my,cx,chin,er,mr,r=[round(n*(h if i in (1,3,5,7) else w)) for i,n in enumerate(points)]
    gap=rx-lx
    if gap<max(14,.09*w) or gap>w*.62 or chin-max(ly,ry)<.045*h:
        raise ValueError('눈 간격이나 턱 위치가 얼굴 비율과 맞지 않습니다. 양쪽 눈 중심과 턱 끝을 맞추세요.')
    r=int(np.clip(r,gap*.76,gap*1.6));er=int(np.clip(er,gap*.18,gap*.43));mr=int(np.clip(mr,gap*.09,gap*.36))
    arr=np.array(image);rgb=arr[:,:,:3].copy();alpha=arr[:,:,3]
    yy,xx=np.ogrid[:h,:w]
    def ellipse(x,y,a,b):return ((xx-x)/max(1,a))**2+((yy-y)/max(1,b))**2<=1
    def layer(mask,pixels=rgb,opacity=alpha):
        soft=cv.GaussianBlur(mask.astype('uint8')*255,(3,3),.7)
        return Image.fromarray(np.dstack([pixels,np.minimum(soft,opacity)]))
    def inpaint(mask):
        return cv.inpaint(rgb,mask.astype('uint8'),max(3,round(gap*.04)),cv.INPAINT_NS)
    features=[];holes=np.zeros((h,w),bool);lids=[]
    for side,x,y in [('Left',lx,ly),('Right',rx,ry)]:
        zone=ellipse(x,y,er*1.04,er*.81)
        eye=zone & (alpha>100)
        if eye.sum()<er*er or rgb[eye].std()<7:
            raise ValueError(('왼쪽' if side=='Left' else '오른쪽')+' 눈 영역에 눈동자가 보이지 않습니다. 눈 중심을 지정하세요.')
        features.append((side+' Eye White',layer(eye)))
        holes|=zone
        # The blink stroke is a continuous arc; preserve glasses on the stationary layer.
        gray=cv.cvtColor(rgb,cv.COLOR_RGB2GRAY)
        stroke=Image.new('RGBA',(w,h)); pen=ImageDraw.Draw(stroke)
        color=tuple(int(v) for v in np.percentile(rgb[eye],6,axis=0))
        u=er*.84
        pen.arc((x-u,y-er*.37,x+u,y+er*.28),8,172,fill=color,width=max(2,round(.088*er)))
        lids.append((side+' Eyelash',stroke))
        brow=ellipse(x,y-er*1.33,er*1.13,er*.31)&~zone&(alpha>128)
        if brow.sum()>40:
            ink=brow&(gray<np.median(gray[brow])-22)
            if ink.sum()>er:
                features.append((side+' Brow',layer(ink)))
                holes|=cv.dilate(ink.astype('uint8'),np.ones((3,3),np.uint8))>0
    mouth=ellipse(mx,my,mr*1.36,min(mr*1.16,.8*(chin-my)))
    if (mouth&(alpha>120)).sum()<mr: raise ValueError('입 중심을 얼굴 안쪽에 놓으세요.')
    holes|=mouth
    # Generate a deformable interior even for a reference with a closed mouth.
    mouth_img=Image.new('RGBA',(w,h));pen=ImageDraw.Draw(mouth_img)
    a=max(4,min(mr,round(gap*.21)));b=max(3,round(a*.64));edge=max(1,a//11)
    dark=rgb[mouth].astype(float).mean(axis=1);tone=rgb[mouth][np.argmin(dark)]
    line=tuple(np.minimum(tone,[112,48,60]).tolist())
    pen.ellipse((mx-a,my-b,mx+a,my+b),fill='#702d44',outline=line,width=edge)
    pen.ellipse((mx-a*.7,my,mx+a*.7,my+b*.82),fill='#eb8994')
    features.append(('Mouth',mouth_img))
    clean=inpaint(holes)
    for x,y in ((lx,ly),(rx,ry)):
        # Sample cheek color rather than pulling dark glasses/iris pixels into a blink.
        cheek=ellipse(x,y+er,er*.62,er*.45)&(alpha>160)
        if cheek.sum()<10: continue
        skin=np.percentile(rgb[cheek],65,axis=0)
        blend=cv.GaussianBlur(ellipse(x,y,er*1.05,er*.83).astype('float32'),(0,0),max(1,er*.085))
        clean=(clean+(skin-clean)*blend[:,:,None]).clip(0,255).astype('uint8')
    # The chin and face width define the curved seam even with high collars,
    # long hair, a wide mascot neck or a fully occluded neck.
    jaw=chin+gap*.055-np.minimum(.33,((xx-cx)/r)**2*.23)*r
    head=yy<=jaw
    if np.sum(~head&(alpha>120))<.012*w*h:
        raise ValueError('턱 아래에 몸체가 부족합니다. 턱을 확인하거나 상반신이 보이도록 다시 그려 보세요.')
    # Fill a hidden overlap behind the jaw instead of duplicating a strip of chin.
    under=(yy>jaw-.32*gap)&head
    side=abs(xx-cx)>r*.78
    under=under|((yy>jaw-.57*gap)&head&side)
    torso=clean.copy(); rows=np.clip(np.ceil(jaw[0]+.06*gap).astype(int),0,h-1)
    torso[under]=np.broadcast_to(clean[rows,np.arange(w)],rgb.shape)[under]
    coverage=alpha.copy()
    coverage[under]=np.broadcast_to(alpha[rows,np.arange(w)],alpha.shape)[under]
    # The overlap must stay inside the existing silhouette at rest. Keep it
    # narrow at the neck, and extend only where actual long locks continue.
    limit=abs(xx-cx)<gap*.32
    continuing=cv.erode(alpha,np.ones((5,5),np.uint8))>128
    under &= continuing & (limit|side)
    body=layer(~head|under,torso,coverage)
    # Separate the outer crown and side locks; keep forehead and facial features clear.
    inside=ellipse(cx,(ly+ry)/2,r*.93,max(chin-(ly+ry)/2,r*.82))
    hair=head&~inside&~holes&((yy<min(ly,ry)-er*1.45)|(abs(xx-cx)>r*.96))
    hair=cv.morphologyEx(hair.astype('uint8'),cv.MORPH_OPEN,np.ones((5,5),np.uint8))>0
    inner=cv.erode(hair.astype('uint8'),np.ones((13,13),np.uint8))>0
    face=layer(head&~inner,clean)
    stack=[('Clothes',body),('Face',face),*lids,*features]
    if (hair&(alpha>100)).sum()>300:stack.append(('Front Hair',layer(hair)))
    return render(stack,(w,h)),stack


def render(stack,size):
    w,h=size
    face=dict(stack)['Face'];body=dict(stack)['Clothes']
    psd=PSDImage.new('RGBA',(w,h));parts=Image.new('RGBA',(w,h));composite=Image.new('RGBA',(w,h))
    for name,img in stack:
        box=img.getbbox()
        if not box: raise ValueError('기준점이 캐릭터 밖에 있습니다. 위치 초기화 후 조정하세요.')
        psd.create_pixel_layer(img.crop(box),name=name,left=box[0],top=box[1])
        composite.alpha_composite(img)
        if name not in ('Face','Clothes','Front Hair'):parts.alpha_composite(img)
    return psd,{'몸체':body,'얼굴 바탕':face,**({'머리 윤곽':stack[-1][1]} if stack[-1][0]=='Front Hair' else {}),'눈과 입':parts.crop(parts.getbbox()),'조립 확인':composite}
