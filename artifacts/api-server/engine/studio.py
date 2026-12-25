"""Compile a live avatar after rendering its neutral pose."""
import json,sys,re
from master import thumbnail
from interactive import package


def studio(data):
    a=data['profile'].copy();scope=data['scope'];a.update(scope=scope,style=data['style'])
    # A second design can supply missing clothing but never replaces the face.
    design=data.get('design')
    if design:
        if a['inferred']:
            for key in ('pants','denim','shoes','stature','build','legs','waist'):
                if not design['inferred']:a[key]=design[key]
        if not a['topVisible']:
            for key in ('cloth','accent','jacket','openCoat','bib','sheen'):a[key]=design[key]
        for key in ('earrings','choker','long'):
            if design[key] and not a[key]:
                a[key]=True
                detail={'earrings':'studs','choker':'rings','long':'length'}[key]
                a[detail]=design[detail]
    text=data.get('description','').lower()
    for key,terms in [('jacket','정장(?! 바지)|재킷|자켓|suit|jacket'),('glasses','안경|glasses'),('earrings','귀걸이|earring'),('choker','초커|choker'),('hood','후드|hoodie'),('long','긴 ?머리|long hair'),('fringe','앞머리|bangs')]:
        if re.search(terms,text):a[key]=not bool(re.search('(?:'+terms+')(?:은|는|을|를)? ?(?:없|제외|빼)',text))
    if re.search('단발|짧은 ?머리|short hair',text):a['long']=False
    for word,color in {'검정':'#292634','검은':'#292634','금발':'#dfb975','갈색':'#7c4b3b','은발':'#d3ced9','빨간':'#b2314d','파란':'#355dbe','분홍':'#e795ac','보라':'#8e72c3','하얀':'#f7f4ff'}.items():
        if word in ('금발','은발') and word in text:a['hair']=color
        for key,terms in [('hair','머리|헤어'),('cloth','옷|후드|정장|재킷|셔츠'),('iris','눈|홍채')]:
            if re.search(word+' *(?:'+terms+')',text):a[key]=color
    for choice in re.findall('청바지|정장 바지|스커트|치마|jeans|trousers|skirt',text):
        a['skirt']=choice in ('스커트','치마','skirt')
        a['denim']=choice in ('청바지','jeans')
        a['pants']='#385886' if a['denim'] else '#383341' if a['skirt'] else '#272836'
        a['shoes']='#e5dfdb' if a['denim'] else '#302630'
    a['eyeSize']=round(a['eyeSize']*(.92 if a['style']=='portrait' else 1),3)
    unit={'face':2.42,'upper':min(1.7,1170/(376+273*a['stature'])),'full':1140/(376+836*a['stature'])}[scope]
    size=[1024,1200];eye=round(212*unit);span=round(235*a['eyeSpan']*a['width'],2)
    rig=dict(version=3,name=data['name'][:80],size=size,profile=a,eye=eye,span=span,scale=unit,solid=bool(data.get('volume')))
    from fitting import draw,optimize
    proof={};metrics={}
    if data.get('depth') and (not data.get('observation',{}).get('photo') or scope!='face' or rig['solid']):
        raise ValueError('정면 사진과 얼굴 범위만 지원합니다.')
    if data.get('neutral'):
        from neutral import build_neutral
        proof,metrics=build_neutral(rig,data)
    elif data.get('identity'):
        from identity import compile_identity
        compile_identity(rig,data)
    elif data.get('observation'):proof,metrics=optimize(rig,data)
    if rig.get('head'):
        profile=rig['profile']
        rig['profile']={key:profile[key] for key in ('scope','style','skin','hair','iris','fit')}
        for key in ('gems','lower','trim','garment'):
            rig['profile']['fit'].pop(key,None)
    image,rear=draw(rig)
    if not image.getbbox():raise ValueError('기본 포즈가 비어 있습니다.')
    proof['코드 기본 포즈']=thumbnail(image)
    return dict(message='',proof=proof,metrics=metrics,warning=metrics.get('warning'),**package(image,rear,rig,data))

if __name__=='__main__':
    try:result=studio(json.load(sys.stdin))
    except ValueError as e:result=dict(error=422,message=str(e))
    print(json.dumps(result))
