"""Lossless layer bundles; registration uses local eye, lip and neck anchors."""
import base64, io, json, sys, subprocess
from PIL import Image, ImageOps
import numpy as np
import master
from compile_psd import compile_psd


def encode(image):
    buf = io.BytesIO()
    image.save(buf, 'PNG')
    return base64.b64encode(buf.getvalue()).decode()


def slot(name):
    if 'Brow' in name or name in ('Face','Front Hair'): return 0
    if name == 'Mouth': return 2
    if name == 'Clothes': return 3
    return 1


def pack(stack,points):
    w,h=stack[0][1].size
    anchors=[v*(h if i in (1,3,5,7) else w) for i,v in enumerate(points)]
    gap=anchors[2]-anchors[0]
    groups=[Image.new('RGBA',(w,h)) for _ in range(4)]
    layers={}
    for name,img in stack:
        box=img.getbbox()
        layers[name]=[*box[:2],encode(img.crop(box))]
        if 'Eyelash' not in name: groups[slot(name)].alpha_composite(img)
    thumbs=[]
    for group in groups:
        crop=group.crop(group.getbbox());crop.thumbnail((144,144),Image.Resampling.LANCZOS)
        thumbs.append(encode(crop))
    arr=np.array(groups[3]); pixels=arr[arr[:,:,3]>160,:3]
    tint=pixels.mean(axis=0)
    eyes=np.array(groups[1]);visible=eyes[:,:,3]>125
    coverage=(eyes[:,:,:3].mean(axis=2)[visible]<120).mean()
    tags=['밝은' if tint.mean()>145 else '차분한', '따뜻한' if tint[0]>tint[2] else '시원한', '큰 눈' if anchors[8]/gap>.32 or coverage>.4 else '작은 눈']
    return dict(layers=dict(size=[w,h],anchors=anchors,items=layers),thumbs=thumbs,
                shape=[gap/w,(anchors[7]-anchors[1])/gap,anchors[8]/gap,anchors[10]/gap],tags=' '.join(tags))


COLORS={'mint':'#62e7c5','rose':'#ff80af','violet':'#ae87ff','ocean':'#55afff'}


def mix(data):
    packs=[data['packs'][i] for i in data['sources']]
    size=tuple(packs[0]['size']); dest=packs[0]['anchors']
    stack=[];preview=Image.new('RGBA',size)
    for index in [3,0,1,2]:
        source=packs[index];src=source['anchors']
        for name,(x,y,raw) in source['items'].items():
            if slot(name)!=index: continue
            piece=Image.open(io.BytesIO(base64.b64decode(raw))).convert('RGBA')
            if index:
                k=[0, 0 if 'Left' in name else 2,4,6][index]
                ratio=(dest[2]-dest[0])/(src[2]-src[0])
                if index==1:
                    ratio=dest[8]/src[8]
                    # Feather the donor's skin at the edge of each open eye.
                    if 'White' in name and src!=dest:
                        a=np.array(piece); yy,xx=np.ogrid[:piece.height,:piece.width]
                        d=np.hypot((xx+x-src[k])/src[8],(yy+y-src[k+1])/(src[8]*.8))
                        a[:,:,3]=(a[:,:,3]*np.clip((1.04-d)*6,0,1)).astype('uint8');piece=Image.fromarray(a)
                if index==2: ratio=min(ratio*1.4,max(ratio*.85,dest[9]/src[9]))
                if not .23<ratio<4.2: raise ValueError('비율 차이가 너무 큽니다. 얼굴과 비슷한 크기의 파츠를 선택하세요.')
                x=round(dest[k]+(x-src[k])*ratio);y=round(dest[k+1]+(y-src[k+1])*ratio)
                width,height=[max(1,round(n*ratio)) for n in piece.size]
                if index==3:
                    # Keep shoulders in frame and join the neck even for short torsos.
                    if src!=dest:
                        # Register lower edge separately, preserving the recipient neck.
                        height=size[1]-y
                    if data['color']!='original':
                        toned=ImageOps.colorize(piece.convert('L'),'#171326','white',COLORS[data['color']]).convert('RGBA')
                        toned.putalpha(piece.getchannel('A'));piece=Image.blend(piece,toned,.75)
                piece=piece.resize((width,height),Image.Resampling.LANCZOS)
            frame=Image.new('RGBA',size);frame.alpha_composite(piece,(x,y))
            if index==3 and (src!=dest or data['color']!='original'):
                bx,by,body=packs[0]['items']['Clothes']
                original=Image.new('RGBA',size)
                original.alpha_composite(Image.open(io.BytesIO(base64.b64decode(body))),(bx,by))
                yy,xx=np.ogrid[:size[1],:size[0]]
                gap=dest[2]-dest[0];side=np.abs(xx-dest[6])/gap
                level=(yy-dest[7])/gap
                weight=np.clip((level-.19-.24*np.clip(side,0,1))/.24,0,1)
                if src!=dest:
                    weight*=np.clip((1.01+np.maximum(level-.58,0)*1.6-side)/.18,0,1)
                    weight*=np.asarray(frame)[:,:,3]/255.
                frame=Image.composite(frame,original,Image.fromarray((255*weight).astype('uint8')))
            if not frame.getbbox(): raise ValueError('파츠가 화면 밖에 있습니다. 다른 조합을 선택하세요.')
            stack.append((name,frame))
    stack.sort(key=lambda pair: 4 if pair[0]=='Front Hair' else 2 if 'Eyelash' in pair[0] else {'Clothes':0,'Face':1}.get(pair[0],3))
    for name,img in stack:
        if 'Eyelash' not in name:preview.alpha_composite(img)
    preview.thumbnail((560,560),Image.Resampling.LANCZOS)
    result=dict(width=preview.width,height=preview.height,model='',zip='',points=[],message='',preview=encode(preview))
    if data.get('build'):
        psd,_=master.render(stack,size);psd.save('avatar.psd')
        model,card=compile_psd(data)
        result.update(model=base64.b64encode(model).decode(),zip=base64.b64encode(card).decode())
    return result


if __name__=='__main__':
    try: print(json.dumps(mix(json.load(sys.stdin))))
    except ValueError as exc: print(json.dumps(dict(error=422,message=str(exc))))
    except subprocess.SubprocessError: print(json.dumps(dict(error=422,message='모션 검사 실패 · 얼굴과 같은 세트의 눈으로 바꿔 보세요.')))
