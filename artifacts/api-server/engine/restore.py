"""Source-space segmentation and per-cel reconstruction. No flattened portrait as a rig layer."""
import json,sys,math
import cv2 as cv
import numpy as np
from PIL import Image,ImageDraw,ImageColor,ImageOps
from studio import W,H,unpack,preview,encode,thumbnail
from independent import NAMES,ORDER
cv.setNumThreads(1)


def geometry(plan,size):
    w,h=size
    boxes={int(i):np.array([l*w,t*h,r*w,b*h])/1000 for i,(t,l,b,r) in plan['boxes'].items()}
    def mid(i):return (boxes[i][:2]+boxes[i][2:])/2
    left,right=mid(1),mid(13);center=(left+right)/2;gap=right[0]-left[0]
    face=boxes[0];fw=face[2]-face[0];chin=face[3]
    if gap<10 or not 1.2<fw/gap<4 or not .35<(chin-center[1])/gap<2.4 or abs(left[1]-right[1])>gap*.28:
        raise ValueError('눈과 턱의 위치가 맞지 않습니다. 정면을 향한 캐릭터 한 명을 선택하세요.')
    scale=min(512/fw,340/(chin-center[1]),395/max(1,center[1]-face[1]),264/gap)
    offset=np.array([512,440])-center*scale
    transform=lambda a:a*scale+np.tile(offset,len(a)//2)
    b={i:transform(v) for i,v in boxes.items()};jaw=b[0][3];g=gap*scale
    cx=(b[0][0]+b[0][2])/2
    mx,my=transform(mid(2));mw=np.clip(b[2][2]-b[2][0],22,115)
    if not 450<my<jaw:raise ValueError('입이 눈과 턱 사이에 없습니다. 입이 보이는 이미지로 다시 분석하세요.')
    radius=min(g*.40,(b[1][2]-b[1][0]+b[13][2]-b[13][0])/4)
    points=[*transform(left),*transform(right),mx,my,cx,jaw,radius,mw/2,fw*scale/2]
    points=[float(v/(H if i in (1,3,5,7) else W)) for i,v in enumerate(points)]
    def rect(x,y,w,h):return np.array([x-w/2,y-h/2,x+w/2,y+h/2])
    for j,eye in enumerate([1,13]):
        x,y=transform(mid(eye));sign=2*j-1;eh=b[eye][3]-b[eye][1];ew=b[eye][2]-b[eye][0]
        if not 15<eh<210 or not 30<ew<245:raise ValueError('눈 영역을 식별하지 못했습니다. 더 선명한 원본을 사용하세요.')
        b.setdefault(14+j,rect(x,y,eh*.84,eh*.9));b.setdefault(11+j,rect(x,y-eh,ew*.8,15))
        b[16+j]=rect(x,y,ew,eh*.32);b.setdefault(19+j,rect(cx+sign*fw*scale*.48,475,65,115))
        b.setdefault(24+j,rect(x,y-eh*.16,eh*.41,eh*.2));b.setdefault(22+j,rect(x,y+eh*.8,80,22))
        b.setdefault(6+j,rect(cx+sign*fw*scale*.46,490,99,634))
        b.setdefault(8+j,rect(cx+sign*135,586,350,970))
    b.setdefault(5,np.array([220,60,804,367]));b.setdefault(18,rect(512,440+(my-440)*.64,18,25))
    b[2]=rect(mx,my,mw,mw*.60);b[27]=rect(mx,my,mw*1.04,mw*.64);b[26]=rect(mx,my+mw*.13,mw*.65,mw*.21)
    # Overlap the neck under the jaw, complete both shoulders even in face-only uploads.
    b[4]=np.array([160,jaw-89,864,H]);b[3]=np.array([95,jaw+43,929,H]);
    for i in [8,9]:
        b[i][2 if i==8 else 0]=cx+(14 if i==8 else -14)
    result={}
    for i in plan['slots']:
        if i not in b:raise ValueError(f'{NAMES[i]} 영역이 없습니다. 원본을 다시 분석하세요.')
        box=np.round(np.clip(b[i],[8,8,8,8],[W-8,H-8,W-8,H if i in [3,4] else H-8])).astype(int)
        if min(box[2:]-box[:2])<3:raise ValueError(f'{NAMES[i]} 위치가 잘못되었습니다. 원본을 다시 분석하세요.')
        result[i]=box.tolist()
    return result,points,offset,scale


def segments(img,plan,boxes,offset,scale):
    w,h=img.size;source=np.array(img.convert('RGB'));masks={}
    for key,poly in plan['visible'].items():
        i=int(key)
        if i not in boxes or i in (2,16,17,26,27):continue
        xy=np.array(poly).reshape(-1,2)[:,::-1]*[w/1000,h/1000]
        mask=np.zeros((h,w),'uint8');cv.fillPoly(mask,[np.rint(xy).astype('int32')],255)
        if cv.countNonZero(mask)<9:continue
        # Refine polygon boundaries with foreground/background colour models.
        kernel=np.ones((5,5),'uint8');core=cv.erode(mask,kernel)
        if cv.countNonZero(core)>40 and cv.countNonZero(mask)<.85*w*h:
            labels=np.where(mask,cv.GC_PR_FGD,cv.GC_BGD).astype('uint8');labels[core>0]=cv.GC_FGD
            labels[cv.dilate(mask,kernel)>mask]=cv.GC_PR_BGD
            try:
                cv.grabCut(source,labels,None,None,None,2,cv.GC_INIT_WITH_MASK)
                mask=(labels%2)*255
            except cv.error:pass
        masks[i]=mask
    # Subtract foreground overlaps before filling small occlusions, never bake eyes into the face.
    covered=np.zeros((h,w),'uint8');out={};viz=source.copy()
    for i in reversed(ORDER):
        if i not in masks:continue
        raw=masks[i];visible=cv.bitwise_and(raw,cv.bitwise_not(cv.dilate(covered,np.ones((3,3),'uint8'))))
        covered|=raw
        if i in (0,1,13,14,15,4):
            for other in ({0:[1,13,11,12,18,2,22,23],1:[14],13:[15],14:[24],15:[25],4:[3]}[i]):
                if other in boxes:
                    l,t,r,b=boxes[other];a,z=np.rint((np.array([[l,t],[r,b]])-offset)/scale).astype(int)
                    cv.rectangle(visible,tuple(a-2),tuple(z+2),0,-1)
        if cv.countNonZero(visible)<5:continue
        l,t,r,b=boxes[i];matrix=np.float32([[scale,0,offset[0]-l],[0,scale,offset[1]-t]])
        arr=cv.warpAffine(np.dstack([source,visible]),matrix,(r-l,b-t),flags=cv.INTER_LINEAR)
        # Inpaint only pinholes; larger hidden surfaces are completed by the reference painter.
        alpha=arr[:,:,3];holes=cv.morphologyEx(alpha,cv.MORPH_CLOSE,np.ones((3,3),'uint8'))-alpha
        holes[:2]=0;holes[-2:]=0;holes[:,:2]=0;holes[:,-2:]=0
        if holes.any():
            arr[:,:,:3]=cv.inpaint(arr[:,:,:3],holes,2,cv.INPAINT_TELEA);arr[:,:,3]=alpha+holes
        out[i]=Image.fromarray(arr)
        viz[visible>0]=(source[visible>0]*.55+np.array([(i*79+91)%255,(i*37+174)%255,(i*131+19)%255])*.45).astype('uint8')
    return out,Image.fromarray(viz).convert('RGBA')


def isolated(raw,key,size):
    image=unpack(raw);image.thumbnail((1280,1280));a=np.array(image);color=np.array(ImageColor.getrgb(key))
    border=np.vstack([a[0],a[-1],a[:,0],a[:,-1]])
    if np.mean(border[:,3]<12)<.94:
        if np.mean(np.linalg.norm(border[:,:3]-color,axis=1)<110)<.94:raise ValueError('단색 배경이 아니거나 끝이 잘렸습니다')
        dist=np.linalg.norm(a[:,:,:3]-color,axis=2)
        a[:,:,3]=np.clip((dist-66)*3.2,0,255).astype('uint8')
        # Remove residual key colour from antialiased edges.
        weight=np.maximum(.05,a[:,:,3:]/255)
        a[:,:,:3]=np.clip((a[:,:,:3]-color*(1-weight))/weight,0,255)
    binary=(a[:,:,3]>110).astype('uint8');n,labels,stats,_=cv.connectedComponentsWithStats(binary)
    keep=np.flatnonzero(stats[:,4]>max(5,binary.sum()*.001));keep=keep[keep!=0]
    if not len(keep) or binary.mean()<.001 or binary.mean()>.86:raise ValueError('독립 윤곽을 찾지 못했습니다')
    a[:,:,3][cv.dilate(np.isin(labels,keep).astype('uint8'),np.ones((3,3),'uint8'))==0]=0
    img=Image.fromarray(a);l,t,r,b=img.getbbox()
    if min(l,t,img.width-r,img.height-b)<2:raise ValueError('그림이 가장자리에 닿아 다시 그려야 합니다')
    ratio=((r-l)/(b-t))/(size[0]/size[1])
    if not .40<ratio<2.5:raise ValueError('원본과 가로세로 비율이 크게 다릅니다')
    return img.crop((l,t,r,b)).resize(size,Image.Resampling.LANCZOS)


def main(data):
    plan=data['plan'];mode=data['mode']
    if mode=='prepare':
        source=unpack(data['reference']);boxes,points,offset,scale=geometry(plan,source.size)
        pieces,viz=segments(source,plan,boxes,offset,scale)
        from iris import recover
        recovered=recover(np.array(source.convert('RGB')),plan,offset,scale)
        local={i:dict(item=[*origin,encode(piece)],thumb=thumbnail(piece)) for i,(origin,piece) in recovered.items()}
        return dict(local=local,boxes=boxes,points=points,protected={i:encode(p) for i,p in pieces.items() if p.getbbox()},proof={'원본 분할 영역':thumbnail(viz)})
    if mode in ['guide','merge']:
        i=data['slot'];l,t,r,b=data['box'];size=(r-l,b-t)
        original=unpack(data['protected']) if data.get('protected') else Image.new('RGBA',size)
        if mode=='guide':
            page=Image.new('RGB',(768,768),plan['key']);fit=ImageOps.contain(original,(614,614),Image.Resampling.LANCZOS)
            page.paste(fit,((768-fit.width)//2,(768-fit.height)//2),fit);return dict(guide=encode(page))
        layer=isolated(data['raw'],plan['key'],size)
        mask=np.array(original.getchannel('A'));support=np.array(layer.getchannel('A'))>128
        if (mask>128).sum()>10 and support[mask>128].mean()<.45:raise ValueError('원본과 보완 그림의 위치가 맞지 않습니다')
        # Protect original interior, never copy outside the completed silhouette.
        matte=cv.GaussianBlur(np.minimum(mask,support.astype('uint8')*255),(3,3),.65)
        restored=Image.composite(original,layer,Image.fromarray(matte));restored.putalpha(layer.getchannel('A'))
        return dict(item=[l,t,encode(restored)],thumb=thumbnail(restored),retained=int((matte>220).sum()))
    items=data['items'];frames=[];sheet=Image.new('RGB',(980,7*152),'#726a81');ink=ImageDraw.Draw(sheet)
    for i in ORDER:
        if str(i) not in items:continue
        x,y,raw=items[str(i)];piece=unpack(raw);frame=Image.new('RGBA',(W,H));frame.alpha_composite(piece,(x,y));frames.append((NAMES[i],frame))
        piece.thumbnail((215,128));x=(i%4)*245;y=(i//4)*152;sheet.paste(piece,(x+(245-piece.width)//2,y+15),piece);ink.text((x+6,y+4),str(i),fill='white')
    return dict(preview=encode(preview(frames)),sheet=encode(sheet),items={NAMES[int(i)]:v for i,v in items.items()},width=W,height=H)

if __name__=='__main__':
    try:print(json.dumps(main(json.load(sys.stdin))))
    except (ValueError,OSError,Image.DecompressionBombError) as exc:print(json.dumps(dict(error=422,message=str(exc))))
