"""Separate the foreground and measure features for the selected rig compiler."""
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
    gray=rgb.mean(axis=2);saturation=np.ptp(rgb,axis=2)
    def limit(n,lo,hi):return round(float(np.clip(n,lo,hi)),3)
    def distance(c):return np.linalg.norm(rgb-c,axis=2)
    # Sample scalp separately from the sides (which can contain skin or lapels).
    scalp=(v<-.48)&(v>-.76)&(u<.41)
    hair=sample(scalp,sample((u>.48)&(u<.64)&(abs(v)<.32),[71,52,64]))
    nearhair=(distance(hair)<60)&visible&(distance(hair)<distance(skin))
    locks=nearhair&(u>.39)&(u<.78)&(v>.22)&(v<1.75)
    bridge=(locks&(v<.52)).sum()/(w*h)
    length=np.percentile(np.nonzero(locks)[0]-cy,90)/h if bridge>.028 else .1
    fringe=nearhair&(u<.33)&(v>-.44)&(v<-.235)
    # Edge tangent of the front locks, independent of framing.
    gx,gy=cv.spatialGradient(np.uint8(gray));gx=gx[fringe].astype(float);gy=gy[fringe].astype(float)
    sweep=limit(-3*np.sum(gx*gy)/(1+np.sum(gx*gx)),-1,1)
    tips=[]
    for band in np.linspace(-.34,.34,7):
        rows=np.nonzero(nearhair&(abs((xx-cx)/w-band)<.04)&(v>-.4)&(v<-.12))[0]
        tips.append(limit(((np.percentile(rows,94)-cy)/h+.36)*4,0,1) if len(rows) else 0)

    eyes=(u>.108)&(u<.375)&(v>-.23)&(v<.025)&visible&(gray<skin.mean()*.68)
    ey,ex=np.nonzero(eyes);ex=abs(ex-cx)/w
    span=(face[6]-face[4])/w if face else (2*np.median(ex) if len(ex) else .47)
    tilt=0;size=.88;aspect=.87
    if len(ex)>10:
        extent=np.ptp(np.percentile(ex,[4,96]))
        height=np.ptp(np.percentile(ey,[5,95]))/h
        size=limit(extent*(4.1 if face else 5.98),.78,1.26);aspect=limit(height/max(.08,extent),.6,1.22)
        inner=ey[ex<np.median(ex)];outer=ey[ex>np.median(ex)]
        if len(inner) and len(outer):tilt=limit((np.median(inner)-np.median(outer))*250/h,-8,10)
    iris=sample(eyes&(saturation>17)&(gray>42)&(u<.32),[70,69,97]);iris=np.clip(iris+(iris-iris.mean())*.4,22,225)
    # Metallic studs form small desaturated islands around the ear rim.
    metal=(saturation<21)&(gray>83)&(gray<226)&visible&(u>.449)&(u<.595)&(v>-.015)&(v<.23)
    studs=[]
    for side in [-1,1]:
        stats=cv.connectedComponentsWithStats(np.uint8(metal&((xx-cx)*side>0)))[2][1:]
        studs.append(sum(1 for x,y,b,d,n in stats if .006*w<b<.048*w and .006*h<d<.11*h and n>4))
    bands=((gray<skin.mean()*.5)&visible&(u<.21)&(v>.46)&(v<.76)).sum(axis=1)>.22*w
    rings=int(np.count_nonzero(bands&~np.roll(bands,1)))
    jaw=(distance(skin)<39)&visible&(v>.26)&(v<.34)&(u<.44)
    jawWidth=limit(np.percentile(np.nonzero(jaw)[1],95)-np.percentile(np.nonzero(jaw)[1],5),0,w)/w if jaw.any() else .55
    bottom=np.nonzero(visible)[0].max();height=bottom-cy
    full=height/h>5.9
    t=(yy-cy)/max(1,height)
    def breadth(start,end,default):
        rows=visible.sum(axis=1)[((t>start)&(t<end)).ravel()]
        return float(np.median(rows)/w) if full and len(rows) else default
    shoulders=breadth(.12,.2,2.9);waist=breadth(.31,.39,2.5);leg=breadth(.61,.76,1.48)
    region=(u<1.1)&(u>.39)&(v>.94)&(v<1.6)&visible
    garment=sample(region,sample((u<.42)&(v>.93)&(v<1.45),[49,43,58]))
    bib=sample((u<.29)&(v>.89)&(v<1.46),garment)
    lining=sample((u<.28)&(v>2.5)&(v<3),garment)
    openCoat=bool(lining.mean()>garment.mean()+55 and lining.mean()>180 and np.ptp(lining)<35)
    if openCoat:bib=lining
    accent=sample(region&(saturation>48)&(gray<175),iris)
    lower=sample((t>.56)&(t<.78),[51,47,67]) if full else np.array([51,47,67])
    shoes=sample(t>.944,[39,34,47]) if full else np.array([39,34,47])
    denim=lower[2]-lower[0]>23
    return dict(skin=hexcolor(skin),hair=hexcolor(hair),iris=hexcolor(iris),cloth=hexcolor(garment),bib=hexcolor(bib),
                openCoat=openCoat,jacket=bool(np.linalg.norm(bib-garment)>58),accent=hexcolor(accent),long=bool(length>.55),
                length=limit(length*270 if height/h>1 else 390,260,472),fringe=bool(fringe.sum()>.037*w*h),tips=tips,sweep=sweep,
                earrings=max(studs)>=2,studs=studs,choker=rings>0,rings=min(3,rings),
                width=limit(w/h*(1.17 if face else 1),.81,1.1),jawWidth=limit(jawWidth,.34,.79),
                eyeSize=size,eyeAspect=aspect,eyeSpan=limit(span,.4,.55),tilt=tilt,
                mouth=limit((face[12]-face[10])/w*57 if face else 12,10,28),
                topVisible=bool(region.sum()>10),inferred=not full,build=limit(shoulders/2.9,.84,1.28),waist=limit(waist/shoulders if shoulders else .86,.68,1.04),
                legs=limit(leg/1.48,.75,1.25),stature=limit(height/h*.215,1.28,1.94) if full else (1.68 if face else 1.24),
                pants=hexcolor(lower),shoes=hexcolor(shoes),denim=bool(denim),
                sheen=limit(gray[region].std()/135,.08,.39) if region.any() else .17)


def prepare(data):
    original=decode(data['image'])
    im=isolate(original.copy())
    out=dict(image=encode(im),proof={'외형 참고':thumbnail(original)})
    try:
        out['profile']=profile(im)
    except ValueError:
        if not data.get('poseProposal'):raise
        # Explicit paid recovery only. Keep the isolated subject, never send
        # the background or attempt a second edit on a failed proposal.
        out['warning']='원본에서 얼굴을 찾지 못해 보완한 정면 그림을 기준으로 그립니다.'

    if data.get('fit') or data.get('identity'):
        from fitting import observe
        out['observation'],out['warning']=observe(im,ROOT,out['profile'],data.get('depth'))
        out['proof']['배경 분리']=thumbnail(im)
    return out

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
