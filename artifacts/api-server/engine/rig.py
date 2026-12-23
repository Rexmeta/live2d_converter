"""Assemble AI-redrawn sheets into the layer stack that PSD2Live rigs.

Sheets (all drawn on flat green): base (bald head + body), the same base with hair painted on, and a parts sheet laid out as brow / open eye / closed eye / mouth rows.
"""
import io
import cv2 as cv
import numpy as np
from PIL import Image
from psd_tools import PSDImage

L=Image.Resampling.LANCZOS

class SheetError(ValueError):
    """The named sheet is unusable; the caller may redraw just that sheet."""
    def __init__(self,sheet,message):
        super().__init__(message);self.sheet=sheet

def key(data):
    """Chroma-key a green-screen sheet into RGBA."""
    rgb=np.array(Image.open(io.BytesIO(data)).convert('RGB').resize((1024,1024),L),np.float32)
    r,g,b=rgb.transpose(2,0,1)
    # Estimate the actual key color; Gemini often returns muted green or JPEG.
    border=np.concatenate((rgb[:16].reshape(-1,3),rgb[:,:16].reshape(-1,3),rgb[:,-16:].reshape(-1,3)))
    bg=np.median(border,axis=0)
    strength=bg[1]-max(bg[0],bg[2])
    if strength<65: bg=np.array([0,255,0]);strength=255
    alpha=np.clip((strength-11-(g-np.maximum(r,b)))/max(40,strength-23),0,1)
    clean=(rgb-(1-alpha[:,:,None])*bg)/np.maximum(.01,alpha[:,:,None])
    clean[:,:,1]=np.minimum(clean[:,:,1],np.maximum(clean[:,:,0],clean[:,:,2])+4)
    out=Image.fromarray(np.dstack([clean,alpha*255]).clip(0,255).astype('uint8'))
    # Drop faint green fringe specks so they do not count as parts.
    a=np.asarray(out.getchannel('A'))
    keep=cv.morphologyEx((a>40).astype('uint8'),cv.MORPH_OPEN,np.ones((3,3),np.uint8))
    arr=np.array(out);arr[keep==0,3]=0
    return Image.fromarray(arr)

def head_metrics(base):
    a=np.asarray(base.getchannel('A'))>128
    rows=a.sum(axis=1)
    ys=np.nonzero(rows>3)[0]
    if len(ys)<200: raise SheetError('base','기본 몸체 이미지가 비어 있습니다.')
    height=a.shape[0];top=int(ys[0])
    smooth=np.convolve(rows,np.ones(9)/9,'same')
    lo,hi=top+int(height*.12),top+int(height*.5)
    neck_row=lo+int(np.argmin(np.where(smooth[lo:hi]>3,smooth[lo:hi],1e9)))
    if lo>=height: raise SheetError('base','머리 윗부분이 잘려 목 위치를 계산하지 못했습니다.')
    neck=float(smooth[neck_row]);peak=float(smooth[top:neck_row].max())
    if neck<=0 or neck>peak*.62: raise SheetError('base','머리와 목의 경계를 찾지 못했습니다.')
    cut=neck_row
    while cut>top and smooth[cut]<=neck*1.3: cut-=1
    if cut-top<70: raise SheetError("base","얼굴 높이가 너무 작아 목과 분리되지 않습니다.")
    mid=top+int((cut-top)*.5)
    row=np.nonzero(a[mid])[0]
    if len(row)<40: raise SheetError("base","얼굴 중심의 윤곽이 끊어져 있습니다.")
    return dict(top=top,cut=cut,cx=float(np.median(np.nonzero(a[top:cut])[1])),face=float(row[-1]-row[0]+1))

def register(base,dressed,m):
    """The image model re-renders the base when it paints hair, so scale/shift can drift.
    Fit a similarity transform on the body below the chin and warp the dressed sheet back."""
    def gray(im,fill):
        flat=Image.new('RGBA',im.size,fill);flat.alpha_composite(im)
        return cv.cvtColor(np.asarray(flat.convert('RGB')),cv.COLOR_RGB2GRAY)
    g0,g1=gray(base,(128,128,128,255)),gray(dressed,(128,128,128,255))
    mask=np.zeros(g0.shape,'uint8');mask[m['cut']+20:]=255
    # A pixel-aligned edit needs no feature matching, even on flat clothing.
    body=(np.asarray(base.getchannel('A'))>128)&(mask>0)
    if body.sum()>5000 and np.mean(cv.absdiff(g0,g1)[body]<10)>.96:
        return dressed
    orb=cv.ORB_create(3000)
    k0,d0=orb.detectAndCompute(g0,mask);k1,d1=orb.detectAndCompute(g1,None)
    if d0 is None or d1 is None or len(k0)<20 or len(k1)<20: raise SheetError('hair','머리카락 이미지를 몸체와 맞추지 못했습니다.')
    pairs=cv.BFMatcher(cv.NORM_HAMMING,crossCheck=True).match(d1,d0)
    if len(pairs)<20: raise SheetError('hair','머리카락 이미지를 몸체와 맞추지 못했습니다.')
    src=np.float32([k1[p.queryIdx].pt for p in pairs]);dst=np.float32([k0[p.trainIdx].pt for p in pairs])
    matrix,inliers=cv.estimateAffinePartial2D(src,dst,ransacReprojThreshold=3)
    if matrix is None or inliers.sum()<15:
        raise SheetError('hair',f'옷과 어깨의 일치 지점이 {int(inliers.sum()) if inliers is not None else 0}개입니다. 정렬에 15개가 필요합니다.')
    scale=float(np.hypot(matrix[0,0],matrix[1,0]))
    if not .6<scale<1.6: raise SheetError('hair','머리카락 이미지 크기가 맞지 않습니다.')
    warped=cv.warpAffine(np.asarray(dressed),matrix,base.size,flags=cv.INTER_LANCZOS4,borderValue=(0,0,0,0))
    return Image.fromarray(warped)

def split_hair(base,dressed,m):
    """The hair sheet is the base with hair painted on. Subtract the base to get the hair,
    then split it into the part that follows the head (front) and the part behind it (back)."""
    dressed=register(base,dressed,m)
    b=np.asarray(base).astype(np.int16);d=np.asarray(dressed).astype(np.int16)
    sil=b[:,:,3]>128;drawn=d[:,:,3]>128
    # Real hair differs a lot from what it covers; repainted shading differs a little.
    # Keep weak differences only where they connect to strong ones, so highlights stay in.
    delta=np.abs(b[:,:,:3]-d[:,:,:3]).max(axis=2)
    strong=(drawn&(~sil|(delta>82))).astype('uint8')
    weak=(drawn&(~sil|(delta>34))).astype('uint8')
    weak=cv.morphologyEx(weak,cv.MORPH_OPEN,np.ones((5,5),np.uint8))
    n,lab=cv.connectedComponents(weak,connectivity=8)
    seeds=np.unique(lab[(strong>0)&(weak>0)]);mask=np.isin(lab,seeds[seeds>0]).astype('uint8')
    mask=cv.morphologyEx(mask,cv.MORPH_CLOSE,np.ones((9,9),np.uint8))
    outer,_=cv.findContours(mask,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)
    filled=np.zeros_like(mask);cv.drawContours(filled,outer,-1,1,-1)
    # Fill only small enclosed gaps (highlights), not big openings such as the face between locks.
    gaps=cv.subtract(filled,mask);n,lab,st,_=cv.connectedComponentsWithStats(gaps)
    for i in range(1,n):
        if st[i,4]<1200: mask[lab==i]=1
    count,labels,stats,_=cv.connectedComponentsWithStats(mask,connectivity=8)
    for i in range(1,count):
        if stats[i,4]<120: mask[labels==i]=0
    size=base.size;empty=lambda:Image.new('RGBA',size)
    if mask[:m['cut']].sum()<400:
        raise SheetError('hair','머리 영역에서 몸체와 다른 머리카락을 분리하지 못했습니다.')
    head=np.zeros(sil.shape,'uint8');head[:m['cut']+1]=sil[:m['cut']+1]
    radius=max(3,int(m['face']*.15))
    hull=cv.dilate(head,cv.getStructuringElement(cv.MORPH_ELLIPSE,(2*radius+1,2*radius+1)))
    hull=np.maximum(hull,(sil&(np.arange(sil.shape[0])[:,None]>m['cut'])).astype('uint8'))
    pixels=np.array(dressed)
    pixels[:,:,3]=(mask*pixels[:,:,3]).astype('uint8')
    # Soften the cut so edges keep their anti-aliasing.
    front=pixels.copy();front[hull==0]=0
    back=pixels.copy();back[hull>0]=0
    hair_color=np.median(pixels[pixels[:,:,3]>128][:,:3],axis=0)
    under=cv.erode(head,np.ones((9,9),np.uint8))
    fill=np.zeros_like(pixels);fill[under>0]=[*hair_color.astype('uint8'),255]
    back_layer=Image.fromarray(fill);back_layer.alpha_composite(Image.fromarray(back))
    # Hair behind the head that sat inside the head hull in the painting would otherwise vanish.
    return back_layer,Image.fromarray(front)

def components(sheet,name,minimum=260,kernel=9):
    a=np.asarray(sheet.getchannel('A'))
    mask=cv.dilate((a>90).astype('uint8'),np.ones((kernel,kernel),np.uint8))
    count,labels,stats,_=cv.connectedComponentsWithStats(mask,connectivity=8)
    found=[(i,*stats[i,:4]) for i in range(1,count) if stats[i,4]>minimum]
    if not found: raise SheetError(name,'얼굴 파츠 시트가 비어 있습니다.')
    return labels,found

def clusters(spans,gap):
    """Merge overlapping 1-D spans (start,end,payload) into groups."""
    groups=[]
    for s,e,p in sorted(spans,key=lambda t:t[0]):
        if groups and s<=groups[-1][1]+gap: groups[-1][1]=max(groups[-1][1],e);groups[-1][2].append(p)
        else: groups.append([s,e,[p]])
    return [g[2] for g in groups]

def grid(sheet):
    """Return rows (brow, open, closed, mouth) of left-to-right cropped pieces."""
    labels,found=components(sheet,'parts')
    # Try progressively tighter grouping before spending another generation.
    names=['눈썹','뜬 눈','감은 눈','입'];want=[2,2,2,3]
    problem=None
    for gap in (18,8,0,-1):
        if gap<0:
            labels,found=components(sheet,"parts",120,3);gap=0
        clean=[c for c in found if max(c[3:])>=26]
        rows=clusters([(c[2],c[2]+c[4],c) for c in clean],gap)
        if len(rows)!=4: continue
        groups=[]
        for band,n,title in zip(rows,want,names):
            for spacing in (20,8,0,32):
                cols=clusters([(c[1],c[1]+c[3],c) for c in band],spacing)
                if len(cols)==n: break
            if len(cols)!=n:
                problem=f'{title} 행: {n}개가 필요하지만 {len(cols)}개로 분리됐습니다. 누락 또는 겹침을 확인하세요.'
                break
            groups.append(cols)
        if len(groups)==4: break
    else:
        raise SheetError('parts',problem or f'얼굴 시트에서 {len(rows)}개 행을 찾았습니다. 눈썹·뜬 눈·감은 눈·입 4행이 필요합니다.')
    result=[]
    for title,cols in zip(names,groups):
        pieces=[]
        for col in cols:
            ids=[c[0] for c in col]
            mask=np.isin(labels,ids)
            tile=np.array(sheet);tile[~mask]=0
            img=Image.fromarray(tile);box=img.getchannel('A').point(lambda v:255 if v>90 else 0).getbbox()
            if not box or box[2]-box[0]<18 or box[2]-box[0]>420:
                raise SheetError('parts',f'{title} {len(pieces)+1}번째 그림의 폭이 너무 작거나 다른 파츠와 붙었습니다.')
            pieces.append(img.crop(box))
        result.append(pieces)
    return result

def clamp(v,lo,hi): return max(lo,min(hi,v))

def build(sheets,points):
    """sheets: dict of bytes. points: detector output (relative). Returns (rig PSDImage, proof dict)."""
    base=key(sheets['base']);m=head_metrics(base)
    back,front=split_hair(base,key(sheets['hair']),m)
    brows,eyes,closed,mouths=grid(key(sheets['parts']))
    size=base.size
    def plane(): return Image.new('RGBA',size)
    def put(img,cx,cy,scale):
        w,h=max(1,round(img.width*scale)),max(1,round(img.height*scale))
        layer=plane();layer.alpha_composite(img.resize((w,h),L),(round(cx-w/2),round(cy-h/2)));return layer

    arr=np.array(base);head=arr.copy();head[m['cut']+1:]=0
    body=arr.copy();body[:max(0,m['cut']-14)]=0
    # The redrawn scalp can poke above the redrawn hair; trim it where front hair covers the column.
    cover=np.asarray(front.getchannel('A'))>128
    for x in np.nonzero(cover.any(axis=0))[0]:
        top_hair=int(np.argmax(cover[:,x]))
        head[:min(m['cut'],top_hair+8),x]=0
    clothes=Image.fromarray(body);face=Image.fromarray(head)

    lx,ly,rx,ry,mx,my,pcx,chin,_,mouth_r,radius=points
    # Source image is normalized to <=1024 wide; ratios are relative, so use a unit frame.
    unit=1024.0
    source_box=2*radius*unit
    hs=clamp(m['face']/source_box,.3,3.0)
    gap=(rx-lx)*unit*hs
    cx=m['cx'];cut=m['cut']
    eye_y=cut-(chin-(ly+ry)/2)*unit*hs
    mouth_y=cut-(chin-my)*unit*hs
    mouth_x=cx+(mx-pcx)*unit*hs
    ex=[cx-gap/2,cx+gap/2]
    k_eye=clamp(.57*gap,.18*m['face'],.38*m['face'])/eyes[0].width
    k_mouth=clamp(2*mouth_r*unit*hs,.08*m['face'],.24*m['face'])/max(p.width for p in mouths)

    stack=[('Back Hair',back),('Clothes',clothes),('Face',face)]
    names=['Left','Right']
    for i in range(2):
        stack.append((names[i]+' Brow',put(brows[i],ex[i],eye_y-.36*gap,k_eye)))
    eye_layers=[put(eyes[i],ex[i],eye_y,k_eye) for i in range(2)]
    closed_layers=[put(closed[i],ex[i],eye_y+.09*eyes[i].width*k_eye,k_eye) for i in range(2)]
    for i in range(2): stack.append((names[i]+' Eye White',eye_layers[i]))
    mouth_layers=[put(p,mouth_x,mouth_y,k_mouth) for p in mouths]
    stack.append(('Mouth',mouth_layers[1]))
    stack.append(('Front Hair',front))

    stack=[(n,im) for n,im in stack if im.getbbox() or 'Hair' not in n]
    union=None
    for name,im in stack:
        b=im.getbbox()
        if not b: raise ValueError('조립 영역 밖으로 파츠가 벗어났습니다. 눈·입·턱 위치를 다시 맞추세요.')
        union=b if union is None else (min(union[0],b[0]),min(union[1],b[1]),max(union[2],b[2]),max(union[3],b[3]))
    pad=24;crop=(max(0,union[0]-pad),max(0,union[1]-pad),min(size[0],union[2]+pad),min(size[1],union[3]+pad))
    rig=PSDImage.new('RGBA',(crop[2]-crop[0],crop[3]-crop[1]))
    def shifted(im):
        out=im.crop(crop);return out
    for name,im in stack:
        cropped=shifted(im)
        if name.endswith('Eye White'):
            # The eyelash mesh stays visible when the eye-white mesh collapses on blink.
            e=np.asarray(cropped);rows,cols=np.nonzero(e[:,:,3]>100)
            lid=np.zeros_like(e)
            for col in np.unique(cols):
                top=rows[cols==col].min()
                if top<rows.min()+int(.2*(rows.max()-rows.min())):
                    lid[top:top+max(8,int(.05*(rows.max()-rows.min()))),col]=e[top:top+max(8,int(.05*(rows.max()-rows.min()))),col]
            lash=Image.fromarray(lid);lb=lash.getbbox()
            if lb: rig.create_pixel_layer(lash.crop(lb),name=name.replace('Eye White','Eyelash'),left=lb[0],top=lb[1])
        b=cropped.getbbox()
        rig.create_pixel_layer(cropped.crop(b),name=name,left=b[0],top=b[1])

    def compose(layers):
        frame=plane()
        for im in layers: frame.alpha_composite(im)
        return frame.crop(crop)
    mp={'Back Hair':back,'Front Hair':front,**dict(stack)}
    proof=dict(
        rest=compose([mp['Back Hair'],mp['Clothes'],mp['Face'],mp['Left Brow'],mp['Right Brow'],*eye_layers,mouth_layers[0],mp['Front Hair']]),
        blink=compose([mp['Back Hair'],mp['Clothes'],mp['Face'],mp['Left Brow'],mp['Right Brow'],*closed_layers,mouth_layers[2],mp['Front Hair']]),
        bare=compose([mp['Back Hair'],mp['Clothes'],mp['Face']]),
    )
    return rig,proof
