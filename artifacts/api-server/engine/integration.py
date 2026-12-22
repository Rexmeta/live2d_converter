"""Run with PYTHONPATH=.cache/puppet/testlibs after starting both services."""
import base64,io,json,os,pathlib,subprocess,tempfile,time,zipfile
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from PIL import Image
engine=pathlib.Path(__file__).resolve().parent
url='https://'+os.environ['REPLIT_EXPO_DEV_DOMAIN']+'/api/puppet'
def call(image,points=None):
    data=dict(name='Iru',description='',image=base64.b64encode(image).decode(),points=points or [])
    req=Request(url,json.dumps(data).encode(),{'Content-Type':'application/json'})
    with urlopen(req,timeout=100) as resp: result=json.load(resp)
    for _ in range(150):
        if not result.get('job'): return result
        time.sleep(2.5)
        try:
            with urlopen(url+'/jobs/'+result['job'],timeout=30) as resp: result=json.load(resp)
        except HTTPError as e: raise AssertionError(json.load(e)['message'])
    raise AssertionError('job timed out')

def generate(raw,path):
    result=call(raw)
    assert len(result['points'])==11 and not result['review'],result['message']
    assert Image.open(io.BytesIO(base64.b64decode(result['preview']))).size==(result['width'],result['height'])
    output=call(raw,result['points']);card=base64.b64decode(output['zip'])
    with zipfile.ZipFile(io.BytesIO(card)) as z:
        assert z.testzip() is None and z.read('models/body-model.zip')==base64.b64decode(output['model'])
    path.write_bytes(card);print(path.name,len(card),'bytes',flush=True)
    return result['points']

if __name__=='__main__':
    raw=(engine.parents[1]/'iru/assets/images/iru.png').read_bytes()
    with tempfile.TemporaryDirectory() as tmp:
        root=pathlib.Path(tmp)
        try: call(b'bad image')
        except HTTPError as e: assert e.code==422 and json.load(e)['message']
        else: raise AssertionError('invalid image accepted')
        im=Image.open(io.BytesIO(raw));margin=Image.new('RGBA',(2000,700));margin.paste(im,(0,0));buf=io.BytesIO();margin.save(buf,'PNG')
        pts=generate(raw,root/'original.zip');assert generate(buf.getvalue(),root/'margin.zip')==pts
        if os.environ.get('IRU_OUTPUT'):pathlib.Path(os.environ['IRU_OUTPUT']).write_bytes((root/'original.zip').read_bytes())
        subprocess.run(['python3',engine/'fixture.py',root/'second.png'],check=True)
        generate((root/'second.png').read_bytes(),root/'second.zip')
        jpg=io.BytesIO();background=Image.new('RGB',im.size,'white');background.paste(im,mask=im.getchannel('A'));background.save(jpg,'JPEG',quality=95)
        generate(jpg.getvalue(),root/'jpeg.zip')
        subprocess.run(['node',engine/'verify.mjs',root/'original.zip',root/'second.zip',root/'margin.zip',root/'jpeg.zip'],check=True)
