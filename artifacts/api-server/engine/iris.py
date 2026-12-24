"""Recover intact circular irises, keeping highlights on separate registered cels."""
import numpy as np
import cv2 as cv
from PIL import Image


def recover(source,plan,offset,scale):
    if 21 in plan['slots']:return {}
    h,w=source.shape[:2];found=[]
    for i in [1,13]:
        t,l,b,r=np.rint(np.asarray(plan['boxes'][str(i)])*[h,w,h,w]/1000).astype(int)
        if min(l,t)<0 or r>w or b>h or min(r-l,b-t)<32:return {}
        eye=source[t:b,l:r];eh,ew=eye.shape[:2];gray=cv.cvtColor(eye,cv.COLOR_RGB2GRAY)
        circles=cv.HoughCircles(cv.GaussianBlur(gray,(5,5),1.2),cv.HOUGH_GRADIENT,1,min(eh,ew)*.55,
            param1=65,param2=max(16,round(eh*.15)),minRadius=int(.22*eh),maxRadius=int(.51*eh))
        if circles is None:return {}
        cx,cy,radius=map(float,circles[0][0]);y,x=np.indices(gray.shape);dist=np.hypot(x-cx,y-cy)/radius
        if not .24<cx/ew<.76 or min(cx,cy,ew-cx,eh-cy)<radius*.97:return {}
        # Both sides must abut lighter sclera, not skin, a spectacle or a lash.
        for half in (x<cx,x>cx):
            side=half&(np.abs(y-cy)<radius*.6);outer=gray[side&(dist>1.05)&(dist<1.25)];inner=gray[side&(dist>.8)&(dist<.96)]
            if not len(outer) or not len(inner) or outer.mean()-inner.mean()<32:return {}
        xy=np.array([cx+l,cy+t]);pred=plan['boxes'].get(str(len(found)+14))
        if pred:
            a,bottom=np.array(pred).reshape(2,2)[:,::-1]*[w/1000,h/1000]
            if np.linalg.norm((a+bottom)/2-xy)>radius*.55:return {}
        found.append((xy,radius))
    if abs(found[0][1]/found[1][1]-1)>.17:return {}
    result={}
    for j,(center,radius) in enumerate(found):
        d=round(2*radius);plane=cv.getRectSubPix(source,(d,d),tuple(center));y,x=np.indices((d,d));dist=np.hypot(x-(d-1)/2,y-(d-1)/2)
        # A pale bang or sclera crossing the upper rim must not travel with a pupil.
        # Reconstruct only asymmetric rim occlusions using the same iris at mirrored radius.
        level=cv.cvtColor(plane,cv.COLOR_RGB2GRAY).astype('int16')
        edge=(dist>radius*.64)&(dist<radius*1.06)&(y<d*.41)
        strand=(edge&(level-level[:,::-1]>38)&(level>105)).astype('uint8')
        strand=cv.dilate(strand,np.ones((max(3,d//14),)*2,'uint8'))>0
        plane[strand]=plane[:,::-1][strand]
        alpha=np.clip((radius-dist)*255,0,255).astype('uint8');rgba=np.dstack((plane,alpha));size=round(d*scale)
        origin=np.rint(center*scale+offset-size/2).astype(int).tolist()
        if 24+j in plan['slots']:
            value=plane.min(axis=2);light=(value>177)&(dist<radius*.88)
            if .003<light.mean()<.16:
                glare=cv.dilate(light.astype('uint8')*255,np.ones((3,3),'uint8'))
                rgba[:,:,:3]=cv.inpaint(plane,glare,max(2,d//24),cv.INPAINT_TELEA)
                glow=Image.fromarray(np.dstack((plane,cv.GaussianBlur(glare,(3,3),.7)))).resize((size,size),Image.Resampling.LANCZOS)
                result[24+j]=(origin,glow)
        result[14+j]=(origin,Image.fromarray(rgba).resize((size,size),Image.Resampling.LANCZOS))
    return result
