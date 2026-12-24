"""Build a portable motion scene directly from the registered pixel layers."""
import base64,json
from pathlib import Path
import numpy as np
from independent import NAMES,ORDER,REQUIRED
import io,zipfile
def archive(files):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for key,val in files.items(): z.writestr(key,val if isinstance(val,bytes) else json.dumps(val,ensure_ascii=False))
    return buf.getvalue()



ASSETS=Path(__file__).with_name('motion')


def package(stack,bundle,name,options=None):
    options=options or {}
    layers=bundle['layers']
    items={NAMES.index(n):v for n,v in layers['items'].items()}
    if not REQUIRED.issubset(items):raise ValueError('눈·입·얼굴·몸통을 선택한 뒤 다시 만들어 주세요.')
    mouth=np.array(dict(stack)['Mouth']);pixels=mouth[mouth[:,:,3]>100,:3]
    tone=np.median(pixels,axis=0) if len(pixels) else [85,49,65]
    rig=dict(version=1,name=name[:80],size=layers['size'],anchors=layers['anchors'],order=[i for i in ORDER if i in items],items=items,ink='#'+''.join('%02x'%int(v) for v in tone))
    rig['background']=options.get('backdrop') or 'studio'
    rig['scenery']=options.get('scenery') if rig['background']=='custom' else None
    meshes={}
    if options.get('volume'):
        from volume import build_volume
        from studio import preview
        rig['volume'],meshes=build_volume(preview(stack),layers['anchors'])
    payload=json.dumps(rig,ensure_ascii=True,separators=(',',':'),allow_nan=False).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
    scripts={file:(ASSETS/file).read_text() for file in ('motion.js','volume.js','surface.js','camera.js','renderer.js','player.js')}
    html=(ASSETS/'player.html').read_text().replace('/*__ENGINE__*/','\n'.join(scripts.values())).replace('__RIG__',payload)
    files={'index.html':html.encode(),'source/rig.json':payload.encode(),'source/player.html':(ASSETS/'player.html').read_bytes(),'사용법.txt':(ASSETS/'guide.txt').read_bytes()}
    files.update(meshes)
    for file,content in scripts.items():files['source/'+file]=content.encode()
    return dict(model=html,zip=base64.b64encode(archive(files)).decode())
