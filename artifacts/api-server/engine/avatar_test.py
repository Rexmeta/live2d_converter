"""Offline regression for character approval, export formats and mesh closure."""
import base64, io, json, zipfile
from collections import Counter
from pathlib import Path
from prepare import prepare
from pixel import analyze
from studio import studio


def exercise(raw,scope,style,volume):
    char=prepare(dict(image=raw,scope=scope,style=style))
    assert 'items' not in char
    art=analyze(char['image'])
    result=studio(dict(image=char['image'],points=art['points'],name='studio',volume=volume,backdrop='mint'))
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(result['zip']))) as z:
        assert not z.testzip() and z.read('index.html').decode()==result['model']
        rig=json.loads(z.read('source/rig.json'))
        assert rig['version']==2 and rig['texture']==art['preview']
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
    print(scope,style,'3D' if volume else '2D',char['width'],char['height'])


if __name__=='__main__':
    raw=base64.b64encode((Path(__file__).resolve().parents[2]/'iru/assets/images/iru.png').read_bytes()).decode()
    exercise(raw,'face','cartoon',False)
    exercise(raw,'upper','illustration',True)
    try:prepare(dict(image=raw,scope='full'))
    except ValueError as error:assert 'AI 완성' in str(error)
    else:raise AssertionError('Cropped drawing was passed off as full length')
