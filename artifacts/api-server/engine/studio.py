"""Part-first production. Assemble completed independent layers."""
import base64,io,json,sys,subprocess
from pathlib import Path
import numpy as np
from PIL import Image,ImageOps,UnidentifiedImageError
from artwork import draw,W,H
from independent import NAMES,ORDER,REQUIRED
from library import encode,pack
from master import render,thumbnail
from compile_psd import compile_psd,archive

Image.MAX_IMAGE_PIXELS=16000000

def proxy(piece):
    # Only a single independent drawing is shown to the detail painter.
    fit=ImageOps.contain(piece,(896,896),Image.Resampling.LANCZOS)
    page=Image.new('RGBA',(1024,1024),'#00ff00')
    left,top=(1024-fit.width)//2,(1024-fit.height)//2
    page.alpha_composite(fit,(left,top))
    alpha=Image.new('L',page.size);alpha.paste(fit.getchannel('A'),(left,top))
    return page.convert('RGB'),alpha


def unpack(raw):
    return Image.open(io.BytesIO(base64.b64decode(raw,validate=True)),formats=['PNG','JPEG','WEBP']).convert('RGBA')


def paint(piece,raw):
    """Apply an isolated paint pass only when silhouette and registration agree.
    Preserve the native ink edge and all hidden geometry. No portrait fallback.
    """
    page,expected=proxy(piece)
    try:result=unpack(raw).resize(page.size,Image.Resampling.LANCZOS)
    except (UnidentifiedImageError,Image.DecompressionBombError,OSError,ValueError):return None
    pixels=np.asarray(result).astype('int16');target=np.asarray(expected)>128
    chroma=pixels[:,:,1]-np.maximum(pixels[:,:,0],pixels[:,:,2]);fg=(chroma<85)&(pixels[:,:,3]>128)
    if (fg&target).sum()/max(1,(fg|target).sum())<.88:return None
    if (fg&target).sum()/max(1,target.sum())<.94:return None
    if np.abs(pixels[:,:,:3][target]-np.asarray(page)[target]).mean()>64:return None
    # Only use the interior where the two independent drawings agree.
    import cv2 as cv
    distance=cv.distanceTransform((fg&target).astype('uint8'),cv.DIST_L2,3)
    blend=Image.fromarray((np.clip((distance-2)/7,0,1)*236).astype('uint8'))
    box=expected.getbbox()
    painted=result.crop(box).resize(piece.size,Image.Resampling.LANCZOS)
    painted.putalpha(piece.getchannel('A'))
    return Image.composite(painted,piece,blend.crop(box).resize(piece.size))


def position(items,base,points,absolute=False):
    def pixels(values):return [v*(H if i in (1,3,5,7) else W) for i,v in enumerate(values)]
    src,dst=(base,points) if absolute else (pixels(base),pixels(points))
    if src!=dst and (not .7<dst[10]/src[10]<1.3 or abs(dst[7]-src[7])>76):
        raise ValueError('턱 이동이나 얼굴 크기가 목의 여유 범위를 넘었습니다. 위치를 초기화하세요.')
    if src!=dst and (dst[2]-dst[0] < 2.30*dst[8] or any(abs(dst[i]-src[i])>56 for i in range(6))):
        raise ValueError('눈이 겹치거나 얼굴 밖으로 벗어납니다. 눈 크기와 중심을 다시 맞추세요.')
    out=[]
    for i in ORDER:
        name=NAMES[i]
        if name not in items:continue
        x,y,raw=items[name];piece=unpack(raw)
        k=6;sx=sy=1
        if i in [1,11,12,13,14,15,16,17,22,23,24,25]:
            k=0 if name.startswith('Left') else 2;sx=sy=dst[8]/src[8]
        elif i in [2,26,27]:k=4;sx=sy=dst[9]/src[9]
        elif i==21:
            sx=(dst[2]-dst[0])/(src[2]-src[0]);k=0
        elif i==18:k=4
        elif i not in [3,4]:
            sx=dst[10]/src[10]
            if absolute and i in [5,6,7,8,9,10]:sx=1
        if not .57<sx<1.45:raise ValueError('파츠 크기가 허용 범위를 벗어났습니다. 눈 또는 입 크기를 초기화하세요.')
        x=round(dst[k]+(x-src[k])*sx);y=round(dst[k+1]+(y-src[k+1])*sy)
        w,h=round(piece.width*sx),round(piece.height*sy)
        if i in [3,4] and y+h>H:h=H-y
        if x<0 or x+w>W or y<0 or y+h>H:
            raise ValueError('파츠 끝이 화면 밖으로 나갑니다. 턱 위치와 얼굴 폭을 초기화하세요.')
        if (w,h)!=piece.size:piece=piece.resize((w,h),Image.Resampling.LANCZOS)
        frame=Image.new('RGBA',(W,H));frame.alpha_composite(piece,(x,y));out.append((name,frame))
    return out


def preview(stack):
    image=Image.new('RGBA',(W,H))
    for name,img in stack:
        if 'Eye Close' not in name:image.alpha_composite(img)
    return image


def source_files(stack,points,plan=None):
    files={'character.psd':Path('avatar.psd').read_bytes(), 'layout.json':dict(points=points,layers=[n for n,_ in stack],canvas=list(stack[0][1].size))}
    if plan:files['design.json']=plan
    for z,(name,frame) in enumerate(stack):
        buf=io.BytesIO();frame.save(buf,'PNG');files[f'parts/{z:02}-{name}.png']=buf.getvalue()
    return base64.b64encode(archive(files)).decode()


def studio(data,proof):
    mode=data['mode']
    if mode=='draft':
        stack,points=draw(data['plan'])
        items=pack(stack,points)['layers']['items']
        for i in REQUIRED:
            if NAMES[i] not in items:raise ValueError('필수 파츠 작화 실패 · 새 설계를 요청하세요.')
        guides={}
        for i in data.get('slots',[]):
            if NAMES[i] in items:guides[i]=encode(proxy(unpack(items[NAMES[i]][2]))[0])
        return dict(items=items,points=points,guides=guides)
    items=data['items'];points=data['points'];rejected=[]
    for key,raw in data.get('passes',{}).items():
        name=NAMES[int(key)]
        painted=paint(unpack(items[name][2]),raw)
        if painted is None:rejected.append(int(key))
        else:items[name][2]=encode(painted)
    stack=position(items,data['base'],points)
    flat=preview(stack)
    if mode=='proof':
        for i,label in [(0,'얼굴 바탕'),(4,'몸통'),(3,'의상'),(5,'앞머리'),(6,'왼쪽 옆머리'),(7,'오른쪽 옆머리'),(8,'왼쪽 뒷머리'),(9,'오른쪽 뒷머리'),(10,'장식'),(14,'홍채'),(18,'코'),(2,'입 안')]:
            if NAMES[i] in items:proof[label]=thumbnail(unpack(items[NAMES[i]][2]))
        proof['전체 작화']=thumbnail(flat)
        return dict(points=points,width=W,height=H,items=items,rejected=rejected,preview=encode(flat),message='',review=bool(rejected),zip='',model='')
    psd,_=render(stack,(W,H));psd.save('avatar.psd')
    proof['모델 조립']=thumbnail(flat)
    bundle=pack(stack,points);bundle['layers']['origin']='cel';bundle['tags']='독립 작화 '+bundle['tags']
    if data['plan'].get('pixel'):
        bundle['layers']['origin']='pixel';bundle['tags']='코드 복원 '+bundle['tags']
    if data['plan'].get('sourceAligned'):bundle['tags']='독립 작화 원본 복원 '+bundle['tags']
    data['longLocks']=all(NAMES[i] in items for i in (8,9))
    if data.get('interactive'):
        from interactive import package
        return dict(pack=bundle,message='',points=points,sourcesZip=source_files(stack,points,data['plan']),**package(stack,bundle,data['name']))
    model,card=compile_psd(data)
    return dict(pack=bundle,message='',points=points,model=base64.b64encode(model).decode(),zip=base64.b64encode(card).decode(),sourcesZip=source_files(stack,points,data['plan']))


if __name__=='__main__':
    proof={}
    try:result=studio(json.load(sys.stdin),proof)
    except ValueError as e:result=dict(error=422,message=str(e))
    except subprocess.SubprocessError:result=dict(error=422,message='작화 또는 모션 검사가 중단되었습니다. 기준점을 초기화하고 다시 조립하세요.')
    print(json.dumps(dict(**result,proof=proof)))
