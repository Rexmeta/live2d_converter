"""Lossless layer bundles; registration uses local eye, lip and neck anchors."""
import base64, io, json, sys, subprocess
from PIL import Image, ImageOps
import numpy as np
import master
from independent import NAMES,ORDER,REQUIRED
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
    thumbs=['']*len(NAMES)
    layers={}
    for name,img in stack:
        box=img.getbbox()
        layers[name]=[*box[:2],encode(img.crop(box))]
        crop=img.crop(box);crop.thumbnail((100,100),Image.Resampling.LANCZOS)
        thumbs[NAMES.index(name)]=encode(crop)
    arr=np.array(dict(stack).get('Clothes',dict(stack)['Body'])); pixels=arr[arr[:,:,3]>160,:3]
    tint=pixels.mean(axis=0)
    eyes=np.array(dict(stack)['Left Iris']);visible=eyes[:,:,3]>125
    coverage=(eyes[:,:,:3].mean(axis=2)[visible]<120).mean()
    tags=['밝은' if tint.mean()>145 else '차분한', '따뜻한' if tint[0]>tint[2] else '시원한', '큰 눈' if anchors[8]/gap>.32 or coverage>.63 else '작은 눈']
    return dict(layers=dict(version=2,size=[w,h],anchors=anchors,items=layers),thumbs=thumbs,
                shape=[gap/w,(anchors[7]-anchors[1])/gap,anchors[8]/gap,anchors[10]/gap],tags=' '.join(tags))


COLORS={'mint':'#62e7c5','rose':'#ff80af','violet':'#ae87ff','ocean':'#55afff'}


def compose(data):
    ids=data['sources'];packs=data['packs']
    if len(ids)!=len(NAMES) or any(not ids[i] for i in REQUIRED):
        raise ValueError('얼굴, 몸통, 양쪽 눈과 입을 선택하세요.')
    face=packs[ids[0]];size=tuple(face['size']);dst=face['anchors']
    if face.get('origin') in ('cel','pixel'):
        from studio import position,preview as flatten
        selected={}
        for key in set(ids)-{''}:
            source=packs[key]
            subset={NAMES[i]:source['items'][NAMES[i]] for i in ORDER if ids[i]==key}
            selected.update(position(subset,source['anchors'],dst,absolute=True))
        if data['color']!='original' and 'Clothes' in selected:
            img=selected['Clothes'];tone=ImageOps.colorize(img.convert('L'),'#171326','white',COLORS[data['color']]).convert('RGBA')
            tone.putalpha(img.getchannel('A'));selected['Clothes']=Image.blend(img,tone,.75)
        stack=[(NAMES[i],selected[NAMES[i]]) for i in ORDER if ids[i]]
        return stack,size,flatten(stack)
    stack=[];preview=Image.new('RGBA',size)
    for i in ORDER:
        if not ids[i]:continue
        pack=packs[ids[i]];name=NAMES[i];src=pack['anchors']
        if name not in pack['items']:raise ValueError('선택한 세트에 이 파츠가 없습니다. 다른 파츠를 선택하세요.')
        x,y,raw=pack['items'][name]
        img=Image.open(io.BytesIO(base64.b64decode(raw))).convert('RGBA')
        if i==3 and data['color']!='original':
            tone=ImageOps.colorize(img.convert('L'),'#171326','white',COLORS[data['color']]).convert('RGBA')
            tone.putalpha(img.getchannel('A'));img=Image.blend(img,tone,.75)
        if ids[i]!=ids[0]:
            ratio=(dst[2]-dst[0])/(src[2]-src[0]); k=6
            if i in (1,11,13,12,14,15,16,17,22,23,24,25):
                k=0 if name.startswith('Left') else 2;ratio=dst[8]/src[8]
            elif i in (2,26,27):k=4;ratio=min(ratio*1.4,max(ratio*.85,dst[9]/src[9]))
            elif i in (18,21):k=0
            # Align the scalp to the eye line, not the bottom of the canvas.
            sx=sy=ratio
            if i in (5,6,7,8,9,10,19,20):
                sx=dst[10]/src[10];sy=dst[1]/src[1]
                y=round(y*sy)
            else:y=round(dst[k+1]+(y-src[k+1])*ratio)
            x=round(dst[k]+(x-src[k])*sx)
            if min(sx,sy)<.18 or max(sx,sy)>5:raise ValueError('파츠 비율 차이가 너무 큽니다. 비슷한 크기의 파츠를 선택하세요.')
            width=round(img.width*sx);height=round(img.height*sy)
            if i in (3,4):height=size[1]-y
            img=img.resize((max(1,width),max(1,height)),Image.Resampling.LANCZOS)
        frame=Image.new('RGBA',size);frame.alpha_composite(img,(x,y))
        if not frame.getbbox():raise ValueError('파츠가 화면 밖에 있습니다. 다른 파츠를 선택하세요.')
        stack.append((name,frame))
        if i not in (16,17):preview.alpha_composite(frame)
    return stack,size,preview


def mix(data):
    if len(data['sources'])==4:return legacy(data)
    stack,size,preview=compose(data)
    return finish(data,stack,size,preview)


def legacy(data):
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
    return finish(data,stack,size,preview)


def finish(data,stack,size,preview):
    preview.thumbnail((560,560),Image.Resampling.LANCZOS)
    result=dict(width=preview.width,height=preview.height,model='',zip='',points=[],message='',preview=encode(preview))
    if data.get('build'):
        psd,_=master.render(stack,size);psd.save('avatar.psd')
        data['longLocks']=all(k in dict(stack) for k in ('Left Back Hair','Right Back Hair'))
        face=data['packs'][data['sources'][0]]
        if face.get('origin') in ('cel','pixel'):
            from studio import source_files
            result['sourcesZip']=source_files(stack,[v/size[1 if i in (1,3,5,7) else 0] for i,v in enumerate(face['anchors'])])
        if data.get('interactive'):
            from interactive import package
            points=[v/size[1 if i in (1,3,5,7) else 0] for i,v in enumerate(face['anchors'])]
            result.update(package(stack,pack(stack,points),data['name']))
            return result
        model,card=compile_psd(data)
        result.update(model=base64.b64encode(model).decode(),zip=base64.b64encode(card).decode())
    return result


if __name__=='__main__':
    try: print(json.dumps(mix(json.load(sys.stdin))))
    except ValueError as exc: print(json.dumps(dict(error=422,message=str(exc))))
    except subprocess.SubprocessError: print(json.dumps(dict(error=422,message='모션 검사 실패 · 얼굴과 같은 세트의 눈으로 바꿔 보세요.')))
