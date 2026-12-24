"""Exercise source reconstruction, correction, library replay and export offline."""
import base64,json,os,sys,tempfile
from pathlib import Path
import io,zipfile
def validate(output,total):
    bundle=zipfile.ZipFile(io.BytesIO(base64.b64decode(output['zip'])))
    assert not bundle.testzip() and bundle.read('index.html').decode()==output['model']
    assert len(json.loads(bundle.read('source/rig.json'))['items'])==total

from pixel import reconstruct
from library import compose,encode
from studio import studio


def check(file,folder):
    raw=base64.b64encode(file.read_bytes()).decode()
    res=reconstruct(raw)
    assert '눈 감기' in res['proof'] and len(res['items'])>=12
    adjusted=res['points'].copy();adjusted[4]+=.003
    edited=reconstruct(raw,adjusted)
    assert abs(edited['points'][4]-adjusted[4])<1e-6
    assert edited['items']['Mouth']!=res['items']['Mouth']
    old=Path.cwd();os.chdir(folder)
    try:
        output=studio(dict(mode='build',name='Iru',description='',items=res['items'],base=res['points'],points=res['points'],plan={'pixel':True}),{})
        validate(output,len(res['items']))
        pack=output['pack'];mix=compose(dict(packs={'a':pack['layers']},sources=['a' if thumb else '' for thumb in pack['thumbs']],color='original'))
        assert encode(mix[2])==res['preview']
        print('Restored, corrected and replayed',len(res['items']),'layers',flush=True)
        return output
    finally:os.chdir(old)

if __name__=='__main__':
    for path in sys.argv[1:] or [Path(__file__).resolve().parents[2]/'iru/assets/images/iru.png']:
        with tempfile.TemporaryDirectory() as folder:check(Path(path),folder)
