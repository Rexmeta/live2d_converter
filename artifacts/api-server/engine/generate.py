import base64, io, json, subprocess, sys, zipfile
from pathlib import Path
from datetime import datetime, timezone
from PIL import Image, ImageOps
import numpy as np
from psd_tools import PSDImage

ROOT=Path(__file__).resolve().parents[3]/'.cache/puppet'
Image.MAX_IMAGE_PIXELS=16000000

from portrait import normalize, detect, cv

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
        if not mask.any() or np.mean(a[mask,3]>50)<.55: raise ValueError('눈이나 입이 투명한 부분과 겹칩니다. 위치와 크기를 조정하세요.')
        ring=ellipse(u,v,s*1.22,t*1.22)&~mask&(a[:,:,3]>150)
        if not ring.any(): raise ValueError('얼굴이 가려지지 않은 이미지를 사용하세요.')
        color=np.percentile(a[ring,:3],70,axis=0)
        # Reconstruct hidden skin from its boundary rather than leaving a flat patch.
        restored=cv.inpaint(a[:,:,:3].copy(),mask.astype('uint8'),max(2,int(s*.18)),cv.INPAINT_TELEA)
        base[mask,:3]=.65*restored[mask]+.35*color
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
    # Estimate side locks from colours sampled outside the face, not a fixed crop.
    lab=cv.cvtColor(base[:,:,:3],cv.COLOR_RGB2Lab).astype(np.float32)
    opaque=base[:,:,3]>120
    side=np.abs(x-cx)>radius*.94
    locks=np.zeros_like(opaque)
    for direction in (-1,1):
        sample=opaque&side&((x-cx)*direction>0)&(y>ly-radius*.4)&(y<cy)
        if sample.sum()<40: continue
        pigment=np.median(lab[sample],axis=0)
        near=np.linalg.norm(lab-pigment,axis=2)<39
        region=near&opaque&((x-cx)*direction>radius*.90)&(y>cy-radius*.5)
        _,labels=cv.connectedComponents(region.astype('uint8'))
        roots=np.unique(labels[sample&region])
        locks|=np.isin(labels,roots[roots>0])
    # Blend the seam into the original torso to avoid gaps while turning.
    torso[locks,3]=(torso[locks,3]*.38).astype(np.uint8)
    fringe[locks]=base[locks]
    add('Clothes',torso,torso[:,:,3]>0)
    hair=~face
    add('Left Back Hair',fringe,hair&(x<cx))
    add('Right Back Hair',fringe,hair&(x>=cx))
    add('Face',base,face)
    brow=ly+(ry-ly)*(x-lx)/max(1,rx-lx)-eye*1.02
    bangs=face&(y<brow)&opaque&(lab[:,:,0]<191)
    if bangs.sum()>50:
        add('Front Hair',a,bangs)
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
    img=normalize(img)
    message='배경이 불투명합니다. 배경도 함께 움직일 수 있습니다.' if img.getextrema()[3][0]>100 else ''
    result=dict(message=message,model='',zip='')
    if data['points']:
        model,card=compile_card(data)
        result.update(points=data['points'],model=base64.b64encode(model).decode(),zip=base64.b64encode(card).decode())
    else:
        points,review=detect(img,ROOT)
        buf=io.BytesIO();img.save(buf,'PNG')
        if review: result['message']='얼굴이나 입 위치가 불확실합니다. 눈·입·턱을 직접 맞춘 뒤 생성하세요.'
        result.update(points=points,review=review,width=img.width,height=img.height,preview=base64.b64encode(buf.getvalue()).decode())
    print(json.dumps(result))
except (Image.UnidentifiedImageError,Image.DecompressionBombError):
    print(json.dumps(dict(error=422,message='파일 형식이나 크기를 확인하세요. PNG 또는 JPG만 지원합니다.')))
except ValueError as e:
    print(json.dumps(dict(error=422,message=str(e) if '세요' in str(e) else '이미지나 기준점이 유효하지 않습니다.')))
except subprocess.TimeoutExpired:
    print(json.dumps(dict(error=504,message='모델 생성 시간이 초과되었습니다. 더 작은 이미지로 시도하세요.')))
except subprocess.CalledProcessError as e:
    print(json.dumps(dict(error=422,message='눈과 입의 움직임 검사에 실패했습니다. 위치와 크기를 조정하세요.' if e.cmd[0]=='node' else '파츠 변환에 실패했습니다. 눈과 입 영역이 겹치지 않는지 확인하세요.')))
