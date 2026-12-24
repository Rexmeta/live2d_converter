"""Build a portable motion scene directly from the registered pixel layers."""
import base64,json
from pathlib import Path
import numpy as np
from independent import NAMES,ORDER,REQUIRED
from compile_psd import archive

ASSETS=Path(__file__).with_name('motion')


def package(stack,bundle,name):
    layers=bundle['layers']
    items={NAMES.index(n):v for n,v in layers['items'].items()}
    if not REQUIRED.issubset(items):raise ValueError('눈·입·얼굴·몸통을 선택한 뒤 다시 만들어 주세요.')
    mouth=np.array(dict(stack)['Mouth']);pixels=mouth[mouth[:,:,3]>100,:3]
    tone=np.median(pixels,axis=0) if len(pixels) else [85,49,65]
    rig=dict(version=1,name=name[:80],size=layers['size'],anchors=layers['anchors'],order=[i for i in ORDER if i in items],items=items,ink='#'+''.join('%02x'%int(v) for v in tone))
    payload=json.dumps(rig,ensure_ascii=True,separators=(',',':'),allow_nan=False).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
    scripts={file:(ASSETS/file).read_text() for file in ('motion.js','renderer.js','player.js')}
    html=(ASSETS/'player.html').read_text().replace('/*__ENGINE__*/','\n'.join(scripts.values())).replace('__RIG__',payload)
    files={'index.html':html.encode(),'source/rig.json':payload.encode(),'source/player.html':(ASSETS/'player.html').read_bytes(),'사용법.txt':(ASSETS/'guide.txt').read_bytes()}
    for file,content in scripts.items():files['source/'+file]=content.encode()
    return dict(interactive=True,model=html,zip=base64.b64encode(archive(files)).decode())
