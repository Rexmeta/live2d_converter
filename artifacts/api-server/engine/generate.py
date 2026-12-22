import base64, io, json, subprocess, sys, zipfile
from pathlib import Path
from datetime import datetime, timezone
from PIL import Image, ImageOps
import numpy as np
from psd_tools import PSDImage

ROOT=Path(__file__).resolve().parents[3]/'.cache/puppet'
Image.MAX_IMAGE_PIXELS=16000000

def detect(img):
    # A bright central face framed by darker eyes in an upright portrait.
    a=np.array(img.resize((200,200)),dtype=float)
    r,g,b,alpha=a.transpose(2,0,1)
    y,x=np.indices(r.shape)
    skin=(r>210)&(g>175)&(b>135)&(r>b+7)&(alpha>170)&(x>47)&(x<153)&(y>28)&(y<117)
    cx,cy=(np.median(x[skin]),np.median(y[skin])) if skin.sum()>300 else (100,82)
    points=[]
    for side in [-1,1]:
        mask=(abs(y-cy+4)<19)&((x-cx)*side>7)&((x-cx)*side<31)&(alpha>180)&(r<112)&(b>r-15)
        if mask.sum()>12: points.extend([np.median(x[mask]),np.median(y[mask])])
        else: points.extend([cx+side*17,cy-5])
    gap=points[2]-points[0]; mid=(points[0]+points[2])/2; height=(points[1]+points[3])/2
    lips=(abs(x-mid)<10)&(abs(y-height-gap*.58)<10)&(r-g>29)&(r>180)&(alpha>150)
    mx,my=(np.median(x[lips]),np.median(y[lips])) if lips.sum()>6 else (mid,height+gap*.58)
    return [min(.99,max(.01,float(t)/200)) for t in [*points,mx,my,mid,my+gap*.32,gap*.29,gap*.15,gap*1.04]]

def layers(im,points):
    w,h=im.size
    lx,ly,rx,ry,mx,my,cx,cy,eye,mouth,radius=[t*(h if i in (1,3,5,7) else w) for i,t in enumerate(points)]
    a=np.array(im);y,x=np.indices((h,w)); psd=PSDImage.new('RGBA',(w,h))
    def ellipse(u,v,s,t): return ((x-u)/s)**2+((y-v)/t)**2<=1
    def add(name,pixels,mask):
        if not np.any(mask&(pixels[:,:,3]>20)): return
        layer=pixels.copy();layer[~mask]=0
        psd.create_pixel_layer(Image.fromarray(layer),name=name)
    if rx-lx<eye or my<min(ly,ry) or cy<my: raise ValueError('눈을 화면 왼쪽부터 지정한 뒤 입과 턱 위치를 확인하세요.')
    base=a.copy(); parts=[]
    for name,u,v,s,t in [('Left',lx,ly,eye,.85*eye),('Right',rx,ry,eye,.85*eye),('Mouth',mx,my,mouth,mouth*.8)]:
        mask=ellipse(u,v,s,t)
        if np.mean(a[mask,3]>50)<.55: raise ValueError('눈이나 입이 투명한 부분과 겹칩니다. 위치와 크기를 조정하세요.')
        ring=ellipse(u,v,s*1.22,t*1.22)&~mask&(a[:,:,3]>150)
        if not ring.any(): raise ValueError('얼굴이 가려지지 않은 이미지를 사용하세요.')
        color=np.percentile(a[ring,:3],70,axis=0)
        base[mask,:3]=color
        if name=='Mouth':
            # Keep a narrow line visible when the mouth mesh folds shut.
            lip=ellipse(u,v,s*.54,max(1.1,s*.085))
            base[lip,:3]=np.percentile(a[mask,:3],10,axis=0)*[.83,.69,.68]
            parts.append((name,a,mask))
            continue
        dark=a[:,:,:3].mean(axis=2)<min(183,color.mean()*.84)
        lid=mask&dark&(y<v-t*.42)
        iris=mask&dark&~lid&ellipse(u,v,s*.69,t*.94)
        white=a.copy();white[iris,:3]=[249,247,245];white[lid,:3]=color
        parts.extend([(name+' Eye White',white,mask),(name+' Iris',a,iris),(name+' Eyelash',a,lid)])
    face=ellipse(cx,cy-radius*1.20,radius,radius*1.23)
    # The neck and hanging hair need an overlap across the rotation seam.
    # Feather the head above the fixed shoulders instead of cutting both at the jaw.
    flank=np.clip((np.abs(x-cx)/radius-.50)*2,0,1)
    seam=cy+radius*(.08+.40*flank)
    torso=base.copy()
    torso[:,:,3]=(base[:,:,3]*np.clip((y-seam)/radius*6+3,0,1)).astype(np.uint8)
    fringe=base.copy()
    fringe[:,:,3]=(base[:,:,3]*np.clip((seam-y)/radius*4+1,0,1)).astype(np.uint8)
    inner=ellipse(cx,cy-radius*1.2,radius*.87,radius*1.02)
    add('Clothes',torso,torso[:,:,3]>0)
    add('Back Hair',fringe,~inner)
    add('Face',base,face)
    for item in parts: add(*item)
    psd.save('avatar.psd')

def archive(files):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for key,val in files.items(): z.writestr(key,val if isinstance(val,bytes) else json.dumps(val,ensure_ascii=False))
    return buf.getvalue()

def compile_card(data):
    layers(img,data['points'])
    subprocess.run([ROOT/'ps2/bin/psd2live-headless','--input','avatar.psd','--output','out','--atlas','2048','--no-cmo3'],check=True,stdout=sys.stderr,timeout=55)
    out=Path('out'); settings=out/'avatar.model3.json'
    subprocess.run(['node',Path(__file__).with_name('check.mjs'),settings],check=True,stdout=sys.stderr,timeout=12)
    refs=json.loads(settings.read_text())['FileReferences']
    files=[settings.name,refs['Moc'],refs['Physics'],refs['DisplayInfo'],*refs['Textures'],*[e['File'] for e in refs['Expressions']],*[v['File'] for group in refs['Motions'].values() for v in group]]
    model=archive({f:(out/f).read_bytes() for f in files})
    manifest=dict(format='airi-character-card',version=1,createdAt=datetime.now(timezone.utc).isoformat(),card=dict(path='card.json',spec='chara_card_v3'),resources=dict(displayModel=dict(format='live2d-zip',name='avatar.zip',path='models/body-model.zip',controls=dict(disabledExpressions=[],disabledMotions=[]))))
    card=dict(spec='chara_card_v3',spec_version='3.0',data=dict(name=data['name'],description=data['description'],personality='',scenario='',first_mes='',alternate_greetings=[],group_only_greetings=[],character_version='1.0.0',creator='',creator_notes='',system_prompt='',post_history_instructions='',mes_example='',tags=[],extensions=dict(airi=dict(contextWindow=-1,avatarModels=[],modules={},agents={}))))
    return model,archive({'manifest.json':manifest,'card.json':card,'models/body-model.zip':model})

try:
    data=json.load(sys.stdin)
    img=Image.open(io.BytesIO(base64.b64decode(data['image'],validate=True)),formats=['PNG','JPEG'])
    if min(img.size)<200 or img.width*img.height>16000000: raise ValueError('한 변 200px 이상, 1600만 화소 이하 이미지를 선택하세요.')
    img=ImageOps.exif_transpose(img).convert('RGBA');img.thumbnail((1024,1100))
    if not img.getbbox(): raise ValueError('그림이 비어 있습니다.')
    message='배경이 불투명합니다. 투명 PNG를 권장합니다.' if img.getextrema()[3][0]>100 else ''
    points=data['points'] or detect(img)
    model,card=compile_card(data) if data['points'] else (b'',b'')
    print(json.dumps(dict(points=points,message=message,model=base64.b64encode(model).decode(),zip=base64.b64encode(card).decode())))
except (ValueError,OSError) as e:
    print(json.dumps(dict(points=[],model='',zip='',message=str(e) if str(e) and '가' in str(e) or '세요' in str(e) else 'PNG 또는 JPG 이미지를 다시 선택하세요.')))
