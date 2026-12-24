"""Compile a parameter-only live avatar after rendering its neutral pose."""
import json,sys,subprocess,base64,io,re
from pathlib import Path
from PIL import Image
from master import thumbnail
from interactive import package


def studio(data):
    a=data['profile'].copy();scope=data['scope'];a.update(scope=scope,style=data['style'])
    text=data.get('description','').lower()
    for key,terms in [('jacket','정장|재킷|자켓|suit|jacket'),('glasses','안경|glasses'),('earrings','귀걸이|earring'),('choker','초커|choker'),('hood','후드|hoodie'),('long','긴 ?머리|long hair'),('fringe','앞머리|bangs')]:
        if re.search(terms,text):a[key]=not bool(re.search('(?:'+terms+')(?:은|는|을|를)? ?(?:없|제외|빼)',text))
    if re.search('단발|짧은 ?머리|short hair',text):a['long']=False
    for word,color in {'검정':'#292634','검은':'#292634','금발':'#dfb975','갈색':'#7c4b3b','은발':'#d3ced9','빨간':'#b2314d','파란':'#355dbe','분홍':'#e795ac','보라':'#8e72c3','하얀':'#f7f4ff'}.items():
        if word in ('금발','은발') and word in text:a['hair']=color
        for key,terms in [('hair','머리|헤어'),('cloth','옷|후드|정장|재킷|셔츠'),('iris','눈|홍채')]:
            if re.search(word+' *(?:'+terms+')',text):a[key]=color
    a['eyeSize']=round(a['eyeSize']*(.92 if a['style']=='portrait' else 1),3)
    unit={'face':2.42,'upper':1.7,'full':.94}[scope]
    size=[1024,1200];eye=round(212*unit);span=round(112*a['width']**.5,2)
    rig=dict(version=3,name=data['name'][:80],size=size,profile=a,eye=eye,span=span,scale=unit,solid=bool(data.get('volume')))
    pose=subprocess.run(['node',str(Path(__file__).with_name('pose.cjs'))],input=json.dumps(rig),text=True,capture_output=True,timeout=15)
    if pose.returncode:raise ValueError('기본 포즈를 그리지 못했습니다. 서버의 벡터 렌더러를 확인하세요.')
    front,rear=json.loads(pose.stdout)
    def decode(raw):return Image.open(io.BytesIO(base64.b64decode(raw))).convert('RGBA')
    image=decode(front)
    if not image.getbbox():raise ValueError('기본 포즈가 비어 있습니다.')
    return dict(message='',proof={'코드 기본 포즈':thumbnail(image)},**package(image,decode(rear) if rear else None,rig,data))

if __name__=='__main__':
    try:result=studio(json.load(sys.stdin))
    except ValueError as e:result=dict(error=422,message=str(e))
    print(json.dumps(result))
