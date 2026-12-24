"""Deterministic, source-registered portrait reconstruction. No network or generated portrait."""
import io,sys,json,base64
from pathlib import Path
import numpy as np
import cv2 as cv
from PIL import Image,ImageOps,UnidentifiedImageError
from portrait import normalize,detect,photo_face
from independent import NAMES,ORDER
from library import encode
from master import thumbnail
from studio import W,H,preview
from iris import recover

ROOT=Path(__file__).resolve().parents[3]/'.cache/puppet'
cv.setNumThreads(1)


def canvas(raw):
    im=Image.open(io.BytesIO(base64.b64decode(raw,validate=True)),formats=['PNG','JPEG','WEBP','GIF','BMP','TIFF','AVIF'])
    if im.width*im.height>16000000:raise ValueError('1600만 화소 이하 이미지를 선택하세요.')
    im=normalize(im)
    # Preserve the framing of a close-up; never invent a torso outside the photograph.
    if im.getchannel('A').getextrema()[0]==255:
        rgb=np.asarray(im.convert('RGB'));corners=np.concatenate([rgb[:6,:6],rgb[:6,-6:],rgb[-6:,:6],rgb[-6:,-6:]])
        bg=np.median(corners.reshape(-1,3),axis=0)
        if np.percentile(np.linalg.norm(corners-bg,axis=2),90)<14:
            near=(np.linalg.norm(rgb-bg,axis=2)<22).astype('uint8');_,cc=cv.connectedComponents(near)
            border=np.unique(np.r_[cc[0],cc[-1],cc[:,0],cc[:,-1]]);alpha=~np.isin(cc,border[border>0])
            if .1<alpha.mean()<.96:im.putalpha(Image.fromarray(alpha.astype('uint8')*255))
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


def grow(mask,r):
    r=max(1,int(r));return cv.dilate(mask.astype('uint8'),cv.getStructuringElement(cv.MORPH_ELLIPSE,(2*r+1,2*r+1)))>0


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
    rgba=np.array(im);rgb=rgba[:,:,:3];alpha=rgba[:,:,3];gray=cv.cvtColor(rgb,cv.COLOR_RGB2GRAY);visible=alpha>25
    Y,X=np.ogrid[:h,:w];offset=(ox,oy);layers={};proof={}
    def put(i,color,mask):
        if mask.dtype==bool:mask=mask.astype('uint8')*255
        if not mask.any():return
        layer=Image.fromarray(np.dstack([color,mask])).resize(fit.size,Image.Resampling.LANCZOS)
        frame=Image.new('RGBA',(W,H));frame.alpha_composite(layer,offset);layers[i]=frame
    def ellipse(x,y,a,b):return ((X-x)/a)**2+((Y-y)/b)**2<=1
    def heal(color,mask):
        return cv.inpaint(np.ascontiguousarray(color),mask.astype('uint8')*255,max(2,min(8,g*.034)),cv.INPAINT_TELEA)
    def patch(x,y):return rgb[int(np.clip(y,0,h-1)),int(np.clip(x,0,w-1))].copy()
    face=rgb.copy();holes=np.zeros((h,w),bool);eyeMasks=[]
    eyes=[(lx,ly),(rx,ry)];boxes={}
    for j,(x,y) in enumerate(eyes):
        boxes[str(1+12*j)]=[1000*(y-r*.90)/h,1000*(x-r*1.08)/w,1000*(y+r*.82)/h,1000*(x+r*1.08)/w]
    print("PIX_EYES",file=sys.stderr,flush=True)
    recovered=recover(rgb,dict(slots=[1,13,14,15,24,25],boxes=boxes),np.zeros(2),1)
    for j,(x,y) in enumerate(eyes):
        # A registered iris is removed from the sclera before gaze motion.
        if 14+j in recovered:
            (u,v),piece=recovered[14+j];radius=piece.width/2;x=u+radius;y=v+radius
        else:
            radius=.54*r;u,v=round(x-radius),round(y-radius)
            reasons.append(('왼쪽' if not j else '오른쪽')+' 홍채 경계 추정')
        disc=ellipse(x,y,radius,radius);area=ellipse(x,y-r*.08,r*1.13,r*.93)&visible
        if visible[disc].mean()<.70 or not area.any():raise ValueError('눈이 투명 영역과 겹칩니다. 양쪽 눈 위치를 확인하세요.')
        for idx in [14+j,24+j]:
            if idx in recovered:
                (a,b),cell=recovered[idx];page=Image.new('RGBA',im.size);page.alpha_composite(cell,(a,b));arr=np.array(page);put(idx,arr[:,:,:3],arr[:,:,3]);
        if 14+j not in recovered:put(14+j,rgb,disc&visible)
        # Include individual lash tips along the outer corner, without moving the entire temple.
        direction=1 if j else -1
        tips=(gray<108)&visible&((X-x)*direction>.68*r)&((X-x)*direction<1.36*r)&(Y>y-.88*r)&(Y<y+.21*r)
        area|=grow(tips,1)&visible
        outer=area&~grow(disc,r*.04);light=outer&(gray>np.percentile(gray[area],75));white=rgb.copy()
        base=np.percentile(rgb[light],65,axis=0) if light.any() else [245,240,239]
        fill=grow(disc,r*.024);white[fill]=np.clip(base,0,255)
        border=outer&(gray<np.percentile(gray[area],30));lash=border&(Y<y-radius*.32)
        tone=np.percentile(rgb[lash],17,axis=0) if lash.any() else np.percentile(rgb[area],6,axis=0)
        fade=np.clip(cv.distanceTransform(area.astype('uint8'),cv.DIST_L2,3)/(r*.12),0,1)
        fade[area&(gray<123)]=1
        put(1+12*j,white,np.uint8(fade*255));eyeMasks.append(area);holes|=grow(area,r*.03)
        # Trace a tapered lid in the source ink colour, separate from the open eye.
        q=(X-x)/r;curve=y+r*(.15-.29*q*q)+(.08 if not j else -.08)*(X-x)
        lid=(np.abs(Y-curve)<np.maximum(.85,r*(.026+.043*(1-q*q))))&(abs(q)<.94)
        for step in (.65,.83,.94):
            x0=x+direction*r*step;y0=y+r*(.15-.29*step*step+.08*step)
            length=(X-x0)*direction
            lid|=(length>0)&(length<r*.14)&(np.abs(Y-y0-length*.45)<max(1,r*.016))
        put(16+j,np.broadcast_to(np.uint8(tone),rgb.shape),lid)
        brow=ellipse(x,y-1.46*r,.91*r,.26*r)&visible&(gray<np.percentile(gray[area],52))
        if .006*r*r<brow.sum()<.21*r*r:
            brow=grow(brow,1);put(11+j,rgb,brow);holes|=brow
    # Rebuild skin under animation layers from adjacent unobstructed colours.
    mouth=ellipse(mx,my,mr*1.13,max(mr*.85,g*.041))&visible
    if mouth.sum()<6:raise ValueError('입 위치가 얼굴 밖입니다. 입 중심을 다시 맞춰 주세요.')
    holes|=grow(mouth,max(2,g*.045))
    clean=heal(face,holes)
    for area,(x,y) in zip(eyeMasks,eyes):
        cheek=ellipse(x,y+1.12*r,r*.46,r*.14)&visible
        if cheek.any():
            tone=np.median(rgb[cheek],axis=0)
            mix=cv.GaussianBlur(area.astype('float32'),(0,0),max(1,r*.13))[:,:,None]*.91
            clean=np.uint8(clean*(1-mix)+mix*tone)
    # Recover lip colour and width; leave contraction to the rig, not the source layer.
    lip=rgb[mouth][gray[mouth].argmin()];skin=np.median(rgb[mouth],axis=0)
    inside=ellipse(mx,my,mr,max(2,mr*.49));color=np.broadcast_to(np.uint8(lip*.68+np.array([56,13,24])*.32),rgb.shape).copy()
    put(2,color,inside);tongue=ellipse(mx,my+mr*.22,.68*mr,.24*mr)&inside
    put(26,np.broadcast_to(np.uint8(.4*skin+.6*np.array([215,101,116])),rgb.shape),tongue)
    outline=inside&~ellipse(mx,my,max(1,mr-1.6),max(1,mr*.49-1.5));put(27,np.broadcast_to(lip,rgb.shape),outline)
    nose=ellipse((mx+cx)/2,ey+.51*(my-ey),.095*g,.108*g)&visible&~holes
    if nose.any():
        # Feather the periphery so moving the tip never reveals a circular patch.
        feather=np.clip(cv.distanceTransform(nose.astype('uint8'),cv.DIST_L2,3)/max(2,g*.048),0,1)
        put(18,rgb,np.uint8(feather*255));clean=heal(clean,feather>.55)
    # Overlap the neck, side locks and head margins. The neutral composition stays registered.
    print("PIX_HAIR",file=sys.stderr,flush=True)
    cut=cy+.045*g;body=(Y>cut)&visible&(abs(X-cx)<fw*(.56+np.clip((Y-cut)/g,0,1)*1.12))
    # In full-length shots, sleeves, lower garments and legs extend beyond
    # the head's horizontal span. They must never follow a hair spring.
    if h-cy>4*g:
        body|=visible&((Y>cy+.45*g)|((Y>cy-.2*g)&(abs(X-cx)>1.65*fw)))
    if body.sum()<20:raise ValueError('턱 아래 여백이 부족합니다. 목 일부가 보이는 원본을 사용하세요.')
    clothes=body&(Y>cy+.33*g)
    if h-cy<.60*g or clothes.sum()<.15*g*g:clothes[:]=False;reasons.append('의상이 거의 보이지 않아 의상 파츠 생략')
    headZone=(Y<=cut)&visible&~body
    side=visible&~body&(abs(X-cx)>fw*(.84+.05*np.sin((Y-ey)/g*3)))&(Y>ey-.62*g)
    side&=~grow(holes,g*.025)
    # Keep an overlapping top band above the eye animation area.
    forehead=visible&(Y<ey-.73*r)&(abs(X-cx)<=fw*1.2)&~side&~holes
    bangs=forehead&(Y<ey-r*(1.22+.28*np.cos((X-cx)/r*2)))
    if bangs.sum()>.08*g*g:put(5,clean,bangs)
    else:bangs[:]=False
    head=(headZone|(body&(Y<=cut+max(3,.02*g))&(abs(X-cx)<fw)))&~side&~bangs
    # Fill hidden overlap bands so head turns cannot expose transparent seams.
    band=max(3,int(.095*g));headExtra=grow(head,band)&visible&~head&(side|bangs)
    base=heal(clean,headExtra);put(0,base,np.where(head|headExtra,alpha,0))
    for j in [0,1]:
        lock=side&((X<cx) if not j else (X>=cx));rear=visible&~headZone&~body&~side&((X<cx) if not j else (X>=cx))
        if lock.any():
            # Extend the rear mass under each lock, independent of the facial plane.
            rear|=lock&visible
            put(6+j,clean,np.where(lock,alpha,0))
        if rear.any():
            mask=grow(rear,band)&visible
            under=heal(clean,mask&~rear)
            under=cv.GaussianBlur(under,(0,0),max(1,g*.014));under[rear&~lock]=rgb[rear&~lock]
            put(8+j,under,np.where(mask,alpha,0))
    # Keep clothing and the neck on separate planes. The unseen torso uses a neutral underlay.
    torso=rgb.copy()
    if clothes.any():
        inset=cv.erode(clothes.astype('uint8'),np.ones((5,5),'uint8'))>0
        torso[inset]=np.percentile(rgb[clothes],38,axis=0)
    extra=grow(body,band)&visible&~body&headZone
    torso=heal(torso,extra)
    put(4,torso,np.where(body|extra,alpha,0));put(3,rgb,np.where(clothes,alpha,0))
    for i in [0,4,3,5,6,7,8,9]:
        if i in layers:
            # Restore the original alpha along transparent exterior edges.
            layer=layers[i];matte=Image.new('L',(W,H));matte.paste(fit.getchannel('A'),offset)
            layer.putalpha(Image.fromarray(np.minimum(np.asarray(layer.getchannel('A')),np.asarray(matte))))
    stack=[(NAMES[i],layers[i]) for i in ORDER if i in layers and layers[i].getbbox()]
    composite=preview(stack);closed=Image.new('RGBA',(W,H));items={}
    for name,layer in stack:
        i=NAMES.index(name);box=layer.getbbox();items[name]=[*box[:2],encode(layer.crop(box))]
        if i not in [1,13,14,15,24,25]:closed.alpha_composite(layer)
    for i,label in [(14,'왼쪽 홍채'),(15,'오른쪽 홍채'),(5,'앞머리'),(0,'눈과 입 아래 복원'),(3,'의상')]:
        if i in layers:proof[label]=thumbnail(layers[i].crop(layers[i].getbbox()))
    proof['눈 감기']=thumbnail(closed);proof['복원 합성']=thumbnail(composite)
    if any(k not in items for k in ['Body','Face','Left Iris','Right Iris','Left Eye White','Right Eye White','Left Eye Close','Right Eye Close','Mouth']):
        raise ValueError('필수 레이어를 복원하지 못했습니다. 한 명의 얼굴과 목이 보이는 원본으로 시도하세요.')
    return dict(items=items,points=list(map(float,pts)),width=W,height=H,preview=encode(composite),proof=proof,review=True,message=' · '.join(dict.fromkeys(reasons)),zip='',model='')

if __name__=='__main__':
    try:
        data=json.load(sys.stdin);result=reconstruct(data['image'],data.get('points'))
    except (UnidentifiedImageError,Image.DecompressionBombError,OSError):result=dict(error=422,message='이미지 형식이나 해상도를 확인하세요.')
    except ValueError as e:result=dict(error=422,message=str(e))
    print(json.dumps(result))
