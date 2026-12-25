"""Export self-contained agent runtime and optional static model."""
import base64,json
from pathlib import Path

import io,zipfile
def archive(files):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for key,val in files.items(): z.writestr(key,val if isinstance(val,bytes) else json.dumps(val,ensure_ascii=False))
    return buf.getvalue()



ASSETS=Path(__file__).with_name('motion')


def package(image,rear,rig,options):
    rig['background']=options.get('backdrop') or 'studio'
    rig['scenery']=options.get('scenery') if rig['background']=='custom' else None
    meshes={}
    if options.get('volume'):
        from volume import build_volume
        rig['volume'],meshes=build_volume(image,rear,rig)
    if options.get('useThree'):
        if not rig.get('neutral') or rig.get('volume') or rig.get('head'):
            raise ValueError('Three.js는 정자세 전용입니다.')
        rig['useThree']=True
    payload=json.dumps(rig,ensure_ascii=True,separators=(',',':'),allow_nan=False).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
    scripts={file:(ASSETS/file).read_text() for file in ('motion.js','volume.js','surface.js','camera.js','design.js','renderer.js','agent.js','call.js','movie-mix.js','movie.js','player.js')}
    if rig.get('neutral'):
        for file in ('anime.js','neutral.js'):scripts[file]=(ASSETS/file).read_text()
    if rig.get('identity'):scripts['identity.js']=(ASSETS/'identity.js').read_text()
    if rig.get('live2d'):scripts['live2d.js']=(ASSETS/'live2d.js').read_text()
    if rig.get('head'):scripts['head.js']=(ASSETS/'head.js').read_text()
    if rig.get('useThree'):
        bundle=ASSETS.parents[3]/'.cache/puppet/three.js'
        if not bundle.is_file():
            raise ValueError('Three.js 재생 코드가 없습니다. 서버에서 engine/setup.sh를 실행해 주세요.')
        scripts={'three.js':bundle.read_text(),**scripts}
    html=(ASSETS/'player.html').read_text().replace('/*__ENGINE__*/','\n'.join(scripts.values())).replace('__RIG__',payload)
    files={'index.html':html.encode(),'source/rig.json':payload.encode(),'source/player.html':(ASSETS/'player.html').read_bytes(),'사용법.txt':(ASSETS/'guide.txt').read_bytes()}
    if rig.get('useThree'):
        files['source/three-stage.js']=(ASSETS/'three-stage.js').read_bytes()
    files.update(meshes)
    for file,content in scripts.items():files['source/'+file]=content.encode()
    return dict(model=html,zip=base64.b64encode(archive(files)).decode())
