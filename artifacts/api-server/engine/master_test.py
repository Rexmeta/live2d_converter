"""Offline end-to-end independent drawing and cross-wardrobe regression test."""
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
config=dict(skin='#ffdecb',hair='#624666',iris='#219eac',secondIris='#219eac',cloth='#38476b',trim='#f2e2cf',accent='#eb567a',face='oval',eyeSize=100,spacing=112,tilt=-4,mouthSize=92,browArch=16,outfit='jacket',embroidery=[],length='twin',wave=26,fringe='swept',parting=12,tuft=True,ornament='ribbon',glasses=False)

def check(plan):
    d=run('studio',mode='draft',plan=plan,slots=[3,5,6,7,8,9,10])
    assert {NAMES[i] for i in REQUIRED}<=set(d['items'])
    args=dict(items=d['items'],points=d['points'],base=d['points'])
    proof=run('studio',mode='proof',passes={'3':d['guides']['3'],'5':d['guides']['3']},**args)
    assert proof['rejected']==[5] and proof['items']['Front Hair']==d['items']['Front Hair']
    bad=d['points'].copy();bad[2]=bad[0]+.01
    assert run('studio',mode='proof',**{**args,'points':bad})['error']==422
    result=run('studio',mode='build',plan=plan,name='test',description='',**args)
    validate(result)
    return result['pack']['layers']


def validate(result,min_parts=25):
    assert not result.get('error'),result.get('message')
    for k in ['model','zip','sourcesZip']:
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(result[k]))) as z:
            assert not z.testzip()
            if k=='sourcesZip':
                assert 'character.psd' in z.namelist()
                pngs=[n for n in z.namelist() if n.endswith('.png')]
                assert len(pngs)>=min_parts
                for png in pngs:
                    img=Image.open(io.BytesIO(z.read(png)))
                    assert img.mode=='RGBA' and img.size==(1024,1200)
                    l,t,r,b=img.getbbox()
                    assert l>0 and t>0 and r<1024 and (b<1200 or 'Body' in png or 'Clothes' in png),png
    with tempfile.TemporaryDirectory() as directory:
        file=Path(directory)/'card.zip';file.write_bytes(base64.b64decode(result['zip']))
        subprocess.run(['node',ENGINE/'verify.mjs',file],check=True)

if __name__=='__main__':
    if len(sys.argv)>1:formats_test(sys.argv[1])
    a=check(config)
    b=check({**config,'hair':'#3178b5','outfit':'hoodie','cloth':'#209374','length':'crop','tuft':False,'ornament':'none','fringe':'spiky','glasses':True,'face':'tapered','spacing':122,'eyeSize':86})
    sources=['a' if n in a['items'] else '' for n in NAMES]
    args=dict(sources=sources,packs={'a':a,'b':b},color='original')
    one=dict(compose(args)[0]);sources[3]='b';sources[10]='';two=dict(compose(args)[0])
    assert 'Headwear' not in two and one['Clothes'].tobytes()!=two['Clothes'].tobytes()
    assert all(one[n].tobytes()==part.tobytes() for n,part in two.items() if n!='Clothes')
    validate(run('library',build=True,name='cross',description='',**args))
    print('Independent wardrobe and ornament change passed')
