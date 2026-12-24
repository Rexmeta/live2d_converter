"""Deterministic, source-registered portrait reconstruction. No network or generated portrait."""
import io,sys,json,base64
from pathlib import Path
import numpy as np
import cv2 as cv
from PIL import Image,ImageOps,UnidentifiedImageError
from portrait import normalize,detect,photo_face
from master import encode
W,H=1024,1200

ROOT=Path(__file__).resolve().parents[3]/'.cache/puppet'
cv.setNumThreads(1)


def canvas(raw):
    im=Image.open(io.BytesIO(base64.b64decode(raw,validate=True)),formats=['PNG','JPEG','WEBP','GIF','BMP','TIFF','AVIF'])
    if im.width*im.height>16000000:raise ValueError('1600만 화소 이하 이미지를 선택하세요.')
    im=normalize(im)
    return im

def locate(im):
    human=photo_face(im,ROOT)
    if human:
        x,y,w,h,lx,ly,rx,ry,nx,ny,x1,y1,x2,y2,confidence=human
        g=rx-lx;mx=(x1+x2)/2;my=(y1+y2)/2
        if g>24 and my>max(ly,ry):
            return [lx,ly,rx,ry,mx,my,x+w*.5,min(im.height-2,max(my+.18*g,y+.975*h)),g*.245,min(.33*g,max(g*.14,abs(x2-x1)*.47)),max(.62*g,min(w*.5,g*1.7))],[]
    reasons=[];p,_=detect(im,ROOT,reasons);w,h=im.size;rgb=np.array(im.convert('RGB'));gray=cv.cvtColor(rgb,cv.COLOR_RGB2GRAY)
    if '얼굴을 감지하지 못함' in reasons:raise ValueError('한 명의 정면 얼굴을 찾지 못했습니다. 얼굴 중심으로 여백을 줄여 다시 선택하세요.')
    lx,ly,rx,ry,mx,my,cx,cy,r,mr,fw=[v*(h if i in (1,3,5,7) else w) for i,v in enumerate(p)]
    g=rx-lx;ey=(ly+ry)/2
    if g<28 or abs(ly-ry)>.28*g:raise ValueError('양쪽 눈을 구분하기 어렵습니다. 더 큰 정면 이미지를 사용하세요.')
    # Find the fine lip line below the nose; contrast relative to adjacent skin matters more than redness.
    a=int(cx-.17*g);b=int(ey+.41*g);window=gray[b:int(min(ey+.88*g,cy-.09*g)),a:int(cx+.17*g)]
    if window.size:
        diff=cv.GaussianBlur(window,(0,0),max(2,g*.03)).astype(float)-window
        n,cc,stats,centers=cv.connectedComponentsWithStats((diff>13).astype('uint8'))
        options=[]
        for i,(x,y,ww,hh,area) in enumerate(stats[1:],1):
            u,v=centers[i]+[a,b]
            if .041*g<ww<.33*g and hh<.185*g and abs(u-cx)<.125*g:
                options.append((ww-abs(u-cx)-.32*abs(v-ey-.64*g),u,v,ww,hh))
        if options:
            _,mx,my,ww,hh=max(options);mr=max(.057*g,.61*ww)
            if '입 위치가 불분명함' in reasons:reasons.remove('입 위치가 불분명함')
    line=gray[:,int(cx-.05*g):int(cx+.05*g)].mean(axis=1);edges=np.abs(np.diff(line));lo=int(max(my+.13*g,cy-.14*g));hi=min(h-2,int(cy+.21*g))
    if hi>lo and edges[lo:hi].max()>6:cy=lo+int(edges[lo:hi].argmax())
    values=[lx,ly,rx,ry,mx,my,cx,max(cy,my+.13*g),r,mr,fw]
    return values,reasons


def reconstruct(raw,manual=None):
    im=canvas(raw);w,h=im.size
    fit=ImageOps.contain(im,(W-170,H-148),Image.Resampling.LANCZOS);sx,sy=fit.width/w,fit.height/h
    ox,oy=(W-fit.width)//2,(H-fit.height)//2
    if manual:
        coords=[(v*H-oy)/sy if i in (1,3,5,7) else (v*W-(ox if i<8 else 0))/sx for i,v in enumerate(manual)];reasons=[]
    else:coords,reasons=locate(im)
    lx,ly,rx,ry,mx,my,cx,cy,r,mr,fw=coords;g=rx-lx;ey=(ly+ry)/2
    if not(24<g and .13*g<=r<.455*g and .02*g<mr<.35*g and .55*g<fw<1.9*g and 0<lx<rx<w and 0<mx<w and max(ly,ry)<my<cy<h and 0<cx<w):
        raise ValueError('눈·입·턱 위치와 크기를 확인하세요. 각 점은 원본 안쪽에 두고 눈은 겹치지 않게 맞춰 주세요.')
    pts=[(v*sy+oy)/H if i in (1,3,5,7) else (v*sx+(ox if i<8 else 0))/W for i,v in enumerate(coords)]
    surface=Image.new('RGBA',(W,H))
    surface.paste(fit,(ox,oy))
    return surface,list(map(float,pts)),reasons


def analyze(raw):
    surface,points,reasons=reconstruct(raw)
    return dict(points=points,width=W,height=H,preview=encode(surface),review=True,
                message=' · '.join(dict.fromkeys(reasons)),zip='',model='')

if __name__=='__main__':
    try:
        data=json.load(sys.stdin);result=analyze(data['image'])
    except (UnidentifiedImageError,Image.DecompressionBombError,OSError):result=dict(error=422,message='이미지 형식이나 해상도를 확인하세요.')
    except ValueError as e:result=dict(error=422,message=str(e))
    print(json.dumps(result))
