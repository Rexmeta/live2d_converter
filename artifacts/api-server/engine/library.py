"""Lossless layer bundles; registration uses local eye, lip and neck anchors."""
import base64, io, json, sys
from PIL import Image, ImageOps
import numpy as np

from independent import NAMES,ORDER,REQUIRED



def encode(image):
    buf = io.BytesIO()
    image.save(buf, 'PNG')
    return base64.b64encode(buf.getvalue()).decode()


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
    return dict(layers=dict(origin="pixel",version=3,size=[w,h],anchors=anchors,items=layers),thumbs=thumbs,
                shape=[gap/w,(anchors[7]-anchors[1])/gap,anchors[8]/gap,anchors[10]/gap],tags=' '.join(tags))


COLORS={'mint':'#62e7c5','rose':'#ff80af','violet':'#ae87ff','ocean':'#55afff'}


def compose(data):
    ids=data['sources'];packs=data['packs']
    if len(ids)!=len(NAMES) or any(not ids[i] for i in REQUIRED):
        raise ValueError('얼굴, 몸통, 양쪽 눈과 입을 선택하세요.')
    face=packs[ids[0]];size=tuple(face['size']);dst=face['anchors']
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


def mix(data):
    stack,size,preview=compose(data)
    preview.thumbnail((560,560),Image.Resampling.LANCZOS)
    result=dict(width=preview.width,height=preview.height,model='',zip='',points=[],message='',preview=encode(preview))
    if data.get('build'):
        from studio import source_files
        from interactive import package
        face=data['packs'][data['sources'][0]]
        points=[v/size[1 if i in (1,3,5,7) else 0] for i,v in enumerate(face['anchors'])]
        result['sourcesZip']=source_files(stack,points)
        result.update(package(stack,pack(stack,points),data['name']))
    return result

if __name__=='__main__':
    try: print(json.dumps(mix(json.load(sys.stdin))))
    except (KeyError,ValueError) as exc: print(json.dumps(dict(error=422,message=str(exc))))
