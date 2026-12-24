"""Register original image layers in a shared coordinate space."""
import base64,io,json,sys
from PIL import Image
from independent import NAMES,ORDER
from library import encode,pack
from master import thumbnail
from interactive import archive,package
W,H=1024,1200

def unpack(raw):
    return Image.open(io.BytesIO(base64.b64decode(raw,validate=True)),formats=['PNG','JPEG','WEBP']).convert('RGBA')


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
    files={'layout.json':dict(points=points,layers=[n for n,_ in stack],canvas=list(stack[0][1].size))}
    if plan:files['design.json']=plan
    for z,(name,frame) in enumerate(stack):
        buf=io.BytesIO();frame.save(buf,'PNG');files[f'parts/{z:02}-{name}.png']=buf.getvalue()
    return base64.b64encode(archive(files)).decode()


def studio(data,proof):
    points=data['points']
    stack=position(data['items'],data['base'],points)
    proof['장면 합성']=thumbnail(preview(stack))
    bundle=pack(stack,points)
    bundle['tags']='코드 복원 '+bundle['tags']
    return dict(pack=bundle,message='',points=points,sourcesZip=source_files(stack,points),**package(stack,bundle,data['name'],data))

if __name__=='__main__':
    proof={}
    try:result=studio(json.load(sys.stdin),proof)
    except ValueError as e:result=dict(error=422,message=str(e))
    print(json.dumps(dict(**result,proof=proof)))
