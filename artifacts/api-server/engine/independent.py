"""Registered PSD layers. Slot indices are stable identifiers in saved recipes."""
import base64, io
import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw, ImageOps

NAMES=['Face','Left Eye White','Mouth','Clothes','Body','Front Hair',
       'Left Front Hair','Right Front Hair','Left Back Hair','Right Back Hair','Headwear',
       'Left Brow','Right Brow','Right Eye White','Left Iris','Right Iris',
       'Left Eye Close','Right Eye Close','Nose','Left Ear','Right Ear','Glasses',
       'Left Face Detail','Right Face Detail','Left Iris Highlight','Right Iris Highlight',
       'Mouth Tongue','Mouth Lip']
ORDER=[8,9,4,3,19,20,0,22,23,16,17,1,13,14,15,24,25,18,2,26,27,11,12,5,6,7,21,10]
REQUIRED={0,1,2,4,13,14,15,16,17}


def guides(raw,alpha,points):
    """Align the matte by its outer bbox, reject shifted or unconstrained paintings."""
    if not raw:return None
    try:
        guide=Image.open(io.BytesIO(base64.b64decode(raw)),formats=['PNG','JPEG','WEBP'])
        if guide.width*guide.height>16000000:return None
        guide=guide.convert('RGB');guide.thumbnail((1280,1280))
        edge=Image.fromarray((np.asarray(guide).max(axis=2)>110).astype('uint8')*255)
        bbox=edge.getbbox();target=Image.fromarray(alpha).getbbox()
        if not bbox or not target:return None
        frame=Image.new('RGB',(alpha.shape[1],alpha.shape[0]))
        frame.paste(guide.crop(bbox).resize((target[2]-target[0],target[3]-target[1]),Image.Resampling.NEAREST),target[:2])
        # black background, red hair, cyan ornaments, yellow skin, blue garments,
        # magenta glasses, green ears. Primary colors survive JPEG encoding.
        rgb=np.asarray(frame).astype('int16');labels=(rgb[:,:,0]>130)*4+(rgb[:,:,1]>130)*2+(rgb[:,:,2]>130)
        visible=alpha>110;fg=labels>0
        if np.sum(fg&visible)<.82*np.sum(fg|visible):return None
        labels[~visible]=0
        lx,ly,rx,ry,_,_,cx,chin=points[:8];gap=rx-lx
        if (labels==6).sum()<gap**2*.32 or (labels[chin:]==1).sum()<gap**2*.3:return None
        if not all((labels[y-3:y+4,x-3:x+4]==6).any() for x,y in [(lx,ly),(rx,ry)]):return None
        return labels
    except (OSError,ValueError,Image.DecompressionBombError):return None


def separate(img,points,clean,features,lids,guide):
    w,h=img.size
    lx,ly,rx,ry,mx,my,cx,chin,er,mr,r=points
    g=rx-lx;cy=(ly+ry)//2
    yy,xx=np.ogrid[:h,:w];dx=(xx-cx)/g;dy=(yy-cy)/g
    a=np.asarray(img);rgb=a[:,:,:3];alpha=a[:,:,3];visible=alpha>80
    if visible[chin:].sum()<.012*w*h:raise ValueError('턱 아래 몸통이 부족합니다. 턱 끝을 확인하세요.')
    def oval(x,y,u,v):return ((xx-x)/max(1,u))**2+((yy-y)/max(1,v))**2<=1
    def layer(mask,pixels=rgb,opacity=alpha):
        soft=cv.GaussianBlur(mask.astype('uint8')*255,(3,3),.62)
        return Image.fromarray(np.dstack((pixels,np.minimum(soft,opacity))))
    def flat(mask,color):return layer(mask,np.broadcast_to(np.array(color,dtype='uint8'),rgb.shape),255)
    def expand(mask,n=1):return cv.dilate(mask.astype('uint8'),np.ones((2*n+1,2*n+1),'uint8'))>0
    def heal(pixels,mask):return cv.inpaint(np.ascontiguousarray(pixels),mask.astype('uint8'),max(2,round(g*.035)),cv.INPAINT_NS)
    cheek=(oval(lx,ly+er*1.12,er*.59,er*.32)|oval(rx,ry+er*1.12,er*.59,er*.32))&visible
    if not cheek.any(): raise ValueError('눈 아래에 얼굴이 없습니다. 기준점을 조정하세요.')
    skin=np.percentile(rgb[cheek],64,axis=0)
    delta=np.linalg.norm(rgb.astype('float32')-skin,axis=2)
    jaw=chin+.052*g-np.minimum(.5,abs(dx)**1.8*.34)*g
    oval_face=oval(cx,cy-.11*g,min(r*.94,g*.99),chin-cy+.18*g)&(yy<=jaw)
    eyes=oval(lx,ly,er*1.06,er*.85)|oval(rx,ry,er*1.06,er*.85)
    labels=guides(guide,alpha,points)
    if labels is not None:
        hair=(labels==4)&~eyes
        accessory=labels==3;glasses=labels==5;ears=labels==2
        clothes=(labels==1)&(yy>cy+.3*g)
        skin_area=(labels==6)&(yy<=jaw)
    else:
        # Conservative one-image fallback, using connected crown colors for long locks.
        crown=visible&(dy<-.63)&(abs(dx)<1.12)
        tone=np.median(rgb[crown],axis=0) if crown.any() else skin
        match=np.linalg.norm(rgb.astype('float32')-tone,axis=2)<72
        long=visible&(abs(dx)>.76)&(yy>chin+.12*g)&(yy<chin+.88*g)&match
        length=long.sum()>.24*g*g
        side=visible&(abs(dx)>.76)&(yy<chin+.92*g)&match
        if length:
            side|=visible&(abs(dx)>.79)&(yy<chin+.54*g)
            side|=visible&(abs(dx)>1.25)&(yy<chin+1.34*g)
        else:side&=yy<chin
        hair=visible&(((yy<=jaw)&(~oval_face|((dy<-.34)&(delta>88))))|side)&~eyes
        ears=visible&(abs(dx)>.84)&(abs(dx)<1.22)&(dy>-.04)&(dy<.49)&(delta<60)
        hair&=~ears
        accent=visible&(dy<.14)&(abs(dx)>.68)&(delta>92)&(np.ptp(rgb,axis=2)>62)&~match
        hsv=cv.cvtColor(rgb,cv.COLOR_RGB2HSV)
        ht=int(cv.cvtColor(np.uint8([[tone]]),cv.COLOR_RGB2HSV)[0,0,0])
        diff=np.abs(hsv[:,:,0].astype('int16')-ht)
        accent&=(np.minimum(diff,180-diff)>7)&(hsv[:,:,1]>96)&(dy<-.04)
        if ht<30 and tone[0]-tone[1]<50:
            red=(rgb[:,:,0].astype(float)-rgb[:,:,1]>45)&(rgb[:,:,2].astype(float)-rgb[:,:,1]>-12)
            accent|=visible&red&(abs(dx)>.7)&(dy<.18)
        accent=cv.morphologyEx(accent.astype('uint8'),cv.MORPH_CLOSE,np.ones((5,5),'uint8'))>0
        if ht<30 and tone[0]-tone[1]<50:
            red=(rgb[:,:,0].astype(float)-rgb[:,:,1]>45)&(rgb[:,:,2].astype(float)-rgb[:,:,1]>-12)
            accent|=visible&red&(abs(dx)>.7)&(dy<.18)
        accent=cv.morphologyEx(accent.astype('uint8'),cv.MORPH_OPEN,np.ones((3,3),'uint8'))>0
        accessory=accent if .004*g*g<accent.sum()<.6*g*g else np.zeros_like(visible)
        if accessory.any():accessory=expand(accessory,2)&visible
        rings=np.zeros_like(visible)
        for x,y in [(lx,ly),(rx,ry)]:
            rings|=oval(x,y,g*.42,g*.43)&~oval(x,y,g*.29,g*.27)
        bridge=(abs(dx)<.15)&(abs(dy)<.1)&(delta>100)
        glasses=((rings|((abs(dx)<.23)&(abs(dy)<.12)))&(delta>85)&~eyes) if bridge.sum()>.004*g*g else np.zeros_like(visible)
        clothes=visible&(yy>jaw)&~side&~((abs(dx)<.34)&(yy<chin+.4*g)&(delta<70))
        clothes&=~((yy<chin+.37*g)&(abs(dx)<.52)&(delta<115))
        clothes&=~((abs(dx)>.72)&(yy<chin+.18*g))
        if length:clothes&=~((yy<chin+.53*g)&(abs(dx)>.58)&(delta>125))
        if length:
            # Trace lateral tails beyond the shoulders without assigning the whole
            # side of a sleeve to the hair layer. Recover exposed collar edges.
            tail=visible&(yy>chin-.12*g)&(yy<chin+2.18*g)&(abs(dx)>.63)
            warm=(rgb[:,:,0].astype(float)>rgb[:,:,2]+4.)&(delta>73)
            tail&=(match|warm|((abs(dx)>1.24)&(delta>57)))&(delta>55)
            tail|=visible&(yy>chin-.13*g)&(yy<chin+.2*g)&(abs(dx)>.44)
            tail=cv.morphologyEx(tail.astype('uint8'),cv.MORPH_OPEN,np.ones((3,3),'uint8'))>0
            hair=np.where(yy>chin-.08*g,tail,hair)
            clothes=visible&(yy>chin+.075*g+.28*g*np.clip(abs(dx)-.36,0,1))&~hair
            clothes&=~((abs(dx)<.3)&(yy<chin+.34*g)&(delta<85))
        else:
            clothes&=~((abs(dx)<.27)&(yy<chin+.19*g))
            clothes|=visible&(abs(dx)>.56)&(yy>chin-.04*g)&(delta>93)&~hair
        hair|=visible&(dy<-.72)&~accessory
        skin_area=oval_face&visible&~hair
    hair&=~accessory&~glasses
    out={};blank=Image.new('RGBA',img.size)
    # Neutral underlayer, including the neck and a fitted base shirt. Never copy
    # garment pixels into Body. Use shoulder width independent of costume outline.
    depth=(yy-chin)/g
    axis=abs(dx)
    neck=(axis<.315+.09*np.clip(depth*2,0,1)**2)&(depth>=-.27)&(depth<.62)
    shading=.83+.15*np.clip((depth+.05)*3,0,1)-.045*dx
    base=layer(neck,np.clip(shading[:,:,None]*skin,0,255).astype('uint8'),255)
    shoulder=1.05+float(np.clip((w/g-3.5)*.22,-.2,.35))
    spread=axis/shoulder
    top=.31+.29*spread**1.9
    collar=.51-.19*(axis/.375)**2
    shirt=(depth>=np.maximum(top,collar))&(spread<1-.20*np.exp(-np.maximum(0,depth-.43)*3))
    seam=np.abs(axis-(.78*shoulder-.08*np.sin(depth*2)))<.009
    rim=(depth<collar+.042)|(depth<top+.018)|(seam&(depth>.81))
    tone=.83+.2*np.cos(dx*2.5)+.065*np.cos(depth*5)-.24*rim
    fabric_base=(tone[:,:,None]*np.array([83,88,115])).astype('uint8')
    base.alpha_composite(layer(shirt,fabric_base,255));out[4]=base
    # Discard disconnected matte specks (notably around loose hair ends).
    _,ids,stats,_=cv.connectedComponentsWithStats(clothes.astype('uint8'))
    clothes&=stats[:,cv.CC_STAT_AREA][ids]>.016*g*g
    if labels is None:
        clothes&=~((axis<.4)&(depth<.34)&(delta<60))
        clothes&=~((axis>1.39)&(depth>.85)&(rgb[:,:,2].astype(float)-rgb[:,:,0]>15)&(delta<115))
    if clothes.sum()<.18*g*g:raise ValueError('의상 영역이 부족합니다. 어깨가 보이도록 기준 그림을 바꿔 주세요.')
    # Complete the fabric behind occluding strands, not the neck or surrounding air.
    hull=np.zeros_like(alpha);contours,_=cv.findContours(clothes.astype('uint8'),cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)
    cv.fillConvexPoly(hull,cv.convexHull(np.vstack(contours)),255)
    missing=(hull>0)&~clothes&(hair|accessory)&(yy>chin+.25*g)
    missing&=(abs(dx)<1.06)&(cv.distanceTransform((~clothes).astype('uint8'),cv.DIST_L2,3)<g*.12)
    # Fill from known cloth samples only, never from neighboring hair.
    fabric=rgb.copy()
    if missing.any():
        _,indices=cv.distanceTransformWithLabels((~clothes).astype('uint8'),cv.DIST_L2,5,labelType=cv.DIST_LABEL_PIXEL)
        fabric[missing]=rgb[clothes][indices[missing]-1]
    out[3]=layer(clothes|missing,fabric)
    if accessory.sum()>10:out[10]=layer(accessory)
    if glasses.sum()>10:out[21]=layer(glasses)
    # Back locks run uninterrupted past the jaw. Keep a small overlap at the
    # roots so a rotation does not expose a straight cut across the scalp.
    restored=heal(rgb,expand(accessory)) if accessory.any() else rgb
    root=hair|(accessory&expand(hair,max(2,int(.12*g))))
    back=root&((yy>jaw)|((abs(dx)>1.03)&(dy>-.3)))
    front=root&~back
    border=.72+.14*np.clip(-dy,0,1.7)
    for i,mask in [(5,front&(abs(dx)<=border)),(6,front&(dx<-border)),(7,front&(dx>border)),
                   (8,back&(dx<0)),(9,back&(dx>=0))]:
        if mask.sum()>max(15,g*g*.003):out[i]=layer(expand(mask)&root,restored)
    # Restore forehead and temples beneath removable hair. No accessory, brow,
    # nose, eyewear or eye pixels may be baked into the skin underlay.
    grad=np.clip(1.025-.105*(dx**2+dy**2),.82,1.02)
    base_rgb=np.clip(grad[:,:,None]*skin,0,255).astype('uint8')
    edge=oval_face&~(cv.erode(oval_face.astype('uint8'),np.ones((max(3,round(g*.022)),)*2,'uint8'))>0)
    base_rgb[edge]=(skin*.56).astype('uint8')
    face=layer(oval_face,base_rgb,255)
    nose=oval(cx,cy+.34*g,.115*g,.129*g)&visible&~eyes&(yy<my-.1*g)
    nose_ink=nose&(delta>28)
    if nose_ink.sum()>2:out[18]=layer(nose_ink)
    else:
        tip=blank.copy();ImageDraw.Draw(tip).ellipse((cx-.017*g,cy+.32*g,cx+.017*g,cy+.35*g),fill=tuple((skin*.69).astype(int)));out[18]=tip
    erase=expand(nose_ink|glasses|accessory)
    skin_pixels=heal(clean,erase)
    mapped=dict(features)
    for j,(side,x,y) in enumerate([('Left',lx,ly),('Right',rx,ry)]):
        ear=ears&((xx<cx) if not j else (xx>=cx))
        if ear.sum()>12:out[19+j]=layer(ear)
        blush=oval(x,y+er*1.22,er*.72,er*.36)&skin_area&~eyes
        if blush.any():
            out[22+j]=layer(blush,skin_pixels)
            skin_pixels[blush]=skin
        eyebrow=mapped.get(side+' Brow')
        if eyebrow is None:
            eyebrow=blank.copy();ImageDraw.Draw(eyebrow).arc((x-er*.73,y-er*1.23,x+er*.73,y-er*.72),200,340,fill='#533b40',width=max(1,er//12))
        out[11+j]=eyebrow
        out[16+j]=lids[j][1]
        white=oval(x,y,er*1.04,er*.81)&visible
        iris=oval(x,y,.63*er,.74*er)&white
        eye_rgb=heal(rgb,glasses) if glasses.any() else rgb
        gleam=iris&(eye_rgb.min(axis=2)>225)&oval(x,y,.48*er,.58*er)
        if gleam.sum()>1:out[24+j]=layer(gleam,eye_rgb)
        out[14+j]=layer(iris,heal(eye_rgb,gleam) if gleam.any() else eye_rgb)
        sclera=eye_rgb.copy();sclera[iris]=[249,247,250]
        out[1 if not j else 13]=layer(white,sclera)
    # Restrict texture transfer to smooth skin. Eyeglasses, colored bangs and
    # narrow linework are not a substitute for the cheek underpainting.
    use=skin_area&oval_face&~expand(root)&~ears&~expand(eyes)&~edge&(delta<38)
    use&=(abs(dx)<.8)&(dy>-.47)&~oval(mx,my,1.4*mr,1.2*mr)
    # Use low-frequency tint only; residual strokes under a hidden part otherwise
    # become visible as a second eye or fringe after swapping.
    weight=cv.GaussianBlur(use.astype('float32'),(0,0),max(1,g*.085))
    tint=cv.GaussianBlur((skin_pixels.astype('float32')-skin)*use[:,:,None],(0,0),max(1,g*.085))
    face=layer(oval_face,np.clip(base_rgb+tint*weight[:,:,None]*.55,0,255).astype('uint8'),255)
    out[0]=face
    mouth=np.asarray(mapped['Mouth']);mask=mouth[:,:,3]>0
    interior=cv.erode(mask.astype('uint8'),np.ones((max(3,mr//6|1),)*2,'uint8'))>0
    tongue=mask&(mouth[:,:,0]>190)
    if tongue.any():out[26]=layer(tongue,mouth[:,:,:3],255)
    if interior.any():out[27]=layer(mask&~interior,mouth[:,:,:3],255)
    out[2]=flat(mask,(112,45,68))
    return [(NAMES[i],out[i]) for i in ORDER if i in out and out[i].getbbox()],labels is not None
