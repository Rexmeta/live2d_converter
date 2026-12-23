"""Offline smoke test. Pass already-rendered reference portraits, not API keys.
PYTHONPATH=$PWD/.cache/puppet/testlibs python3 artifacts/api-server/engine/master_test.py generated-artifacts/{boy,mochi}/input.png
"""
import base64, io, json, subprocess, sys, tempfile, zipfile
from pathlib import Path
from PIL import Image
from independent import NAMES,REQUIRED
from library import compose

ENGINE = Path(__file__).resolve().parent

def run(script="generate",**data):
    with tempfile.TemporaryDirectory() as work:
        proc = subprocess.run([sys.executable,ENGINE/(script+'.py')],cwd=work,
                              input=json.dumps(data).encode(),capture_output=True,check=True,timeout=100)
    return json.loads(proc.stdout)

def b64(raw):
    return base64.b64encode(raw).decode()

def formats_test(path):
    sample=Image.open(path).convert('RGB');sample.thumbnail((360,360))
    for fmt in ['PNG','JPEG','BMP','TIFF','WEBP','GIF','AVIF']:
        output=io.BytesIO();sample.save(output,fmt)
        result=run(mode='prepare',image=b64(output.getvalue()))
        assert 'reference' in result,(fmt,result.get('message'))
        assert Image.open(io.BytesIO(base64.b64decode(result['reference']))).format=='PNG'
        print(fmt,'normalized',flush=True)
    empty=io.BytesIO();Image.new('RGB',(320,320),'lime').save(empty,'PNG')
    assert run(mode='master',image=b64(empty.getvalue()))['error']==422

def check(path,target):
    ref=run(mode='master',image=b64(path.read_bytes()))
    assert 'preview' in ref, ref.get('message')
    assert len(ref['points'])==11
    result=run(mode='assemble',image=ref['preview'],points=ref['points'],name='test',description='')
    assert 'zip' in result,result.get('message')
    assert {'눈과 입','얼굴 바탕','몸체','조립 확인'} <= set(result['proof'])
    target.write_bytes(base64.b64decode(result['zip']))
    with zipfile.ZipFile(target) as card:
        assert not card.testzip()
        assert card.read('models/body-model.zip')==base64.b64decode(result['model'])

    thumbs=result['pack']['thumbs']
    assert len(thumbs)==len(NAMES)==28
    assert all(thumbs[i] for i in REQUIRED|{3,5,11,12,18,26,27})
    assert result['pack']['layers']['version']==2
    return result['pack']['layers']


def verify_mix(directory,cards,bundles):
    for a,b in [('0','1'),('1','0')]:
        base=[a if name in bundles[a]['items'] else '' for name in NAMES]
        recipe=dict(packs=bundles,sources=base.copy(),color='mint',name='mixed',description='')
        orig=dict(compose(recipe)[0]);recipe['sources'][3]=b
        other=dict(compose(recipe)[0]);assert orig['Clothes'].tobytes()!=other['Clothes'].tobytes()
        for k in orig.keys()-{'Clothes'}:assert orig[k].tobytes()==other[k].tobytes(),k
        no_clothes=dict(compose({**recipe,'sources':[v if i not in (3,10) else '' for i,v in enumerate(base)]})[0]);assert 'Clothes' not in no_clothes and 'Headwear' not in no_clothes and 'Body' in no_clothes
        for i in [5,6,7,8,9,10,14,15,24,25]:recipe['sources'][i]=b if NAMES[i] in bundles[b]['items'] else ''
        mixed=dict(compose(recipe)[0]);assert orig['Face'].tobytes()==mixed['Face'].tobytes()
        preview=run('library',**recipe)
        assert preview['preview'] and not preview['zip']
        result=run('library',build=True,**recipe)
        assert result['preview']==preview['preview']
        target=Path(directory)/f'mixed-{a}.zip'
        target.write_bytes(base64.b64decode(result['zip']))
        with zipfile.ZipFile(target) as card:
            assert not card.testzip()
            assert card.read('models/body-model.zip')==base64.b64decode(result['model'])
        cards.append(target)

if __name__=='__main__':
    files=list(map(Path,sys.argv[1:]))
    assert files,'Supply test portraits'
    formats_test(files[0])
    with tempfile.TemporaryDirectory() as directory:
        cards=[Path(directory)/f'{i}.zip' for i in range(len(files))]
        bundles={str(i):check(file,card) for i,(file,card) in enumerate(zip(files,cards))}
        if len(files)>1: verify_mix(directory,cards,bundles)
        subprocess.run(['node',ENGINE/'verify.mjs',*cards],check=True)
