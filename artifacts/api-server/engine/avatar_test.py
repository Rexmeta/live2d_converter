"""Offline regression for character approval, export formats and mesh closure."""
import base64, io, json, zipfile
from collections import Counter
from pathlib import Path
from prepare import prepare

from studio import studio


def exercise(raw,scope,style,volume):
    char=prepare(dict(image=raw,scope=scope,style=style))
    result=studio(dict(profile=char['profile'],scope=scope,style=style,name='studio',volume=volume,backdrop='mint'))
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(result['zip']))) as z:
        assert not z.testzip() and z.read('index.html').decode()==result['model']
        assert z.read('source/call.js') in z.read('index.html') and b'id="callOpen"' in z.read('index.html')
        assert z.read('source/movie.js') in z.read('index.html') and z.read('source/movie-mix.js') in z.read('index.html')
        assert b'id="filmStart"' in z.read('index.html')
        rig=json.loads(z.read('source/rig.json'))
        assert rig['version']==3 and 'texture' not in rig and 'anchors' not in rig
        assert not {'items','layers','order'}.intersection(rig)
        assert rig['background']=='mint' and ('volume' in rig)==volume
        assert ('3D/character.obj' in z.namelist())==volume
        if volume:
            edges=Counter()
            for line in z.read('3D/character.obj').decode().splitlines():
                if line.startswith('f '):
                    ids=[int(t.split('/')[0]) for t in line.split()[1:]]
                    for a,b in zip(ids,ids[1:]+ids[:1]):
                        edges[tuple(sorted((a,b)))]+=1
            assert edges and set(edges.values())=={2}
    print(scope,style,'3D' if volume else '2D',rig['size'])


def reference_regression():
    # No prompt or external edit. Keep source features even if an optional
    # generated design proposes a different color, eye size and hairstyle.
    root=Path(__file__).resolve().parents[3]
    ref=next((root/'attached_assets').glob('880b82*.jpg'),None)
    if not ref:
        print('Optional original illustration unavailable; testing profile merge on sample.')
        sample=prepare({'image':base64.b64encode((root/'artifacts/iru/assets/images/iru.png').read_bytes()).decode()})['profile']
        return check_options(dict(sample,inferred=True,earrings=True,long=True))
    source=prepare({'image':base64.b64encode(ref.read_bytes()).decode()})['profile']
    assert source['long'] and source['fringe'] and source['sweep']<-.15
    assert source['studs'][1]>=2 and source['earrings'] and source['rings']==2
    assert source['inferred'] and source['eyeSize']>1.05 and source['eyeAspect']>.85
    assert int(source['iris'][1:3],16)>int(source['iris'][3:5],16)+25
    check_options(source)

def check_options(source):
    design=dict(source,iris='#231187',eyeSize=.77,long=False,earrings=False,inferred=False,stature=1.79)
    for text in ('청바지','정장 바지','플리츠 스커트'):
        result=studio(dict(profile=source,design=design,description=text,scope='full',style='illustration',name='example'))
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(result['zip']))) as z:
            profile=json.loads(z.read('source/rig.json'))['profile']
            for key in ('iris','eyeSize','studs','long','inferred'):
                assert profile[key]==source[key]
            assert profile['stature']==design['stature']
            assert profile['denim']==(text=='청바지') and profile['skirt']==('스커트' in text)
            assert z.read('source/design.js') in z.read('index.html')

if __name__=='__main__':
    raw=base64.b64encode((Path(__file__).resolve().parents[2]/'iru/assets/images/iru.png').read_bytes()).decode()
    exercise(raw,'face','cartoon',False)
    exercise(raw,'upper','illustration',True)
    exercise(raw,'full','portrait',True)
    reference_regression()
