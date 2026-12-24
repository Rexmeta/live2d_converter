"""Build a portable motion scene directly from the approved continuous character surface."""
import base64,json
from pathlib import Path
from master import encode
import io,zipfile
def archive(files):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for key,val in files.items(): z.writestr(key,val if isinstance(val,bytes) else json.dumps(val,ensure_ascii=False))
    return buf.getvalue()



ASSETS=Path(__file__).with_name('motion')


def package(image,points,name,options):
    w,h=image.size
    anchors=[v*(h if i in (1,3,5,7) else w) for i,v in enumerate(points)]
    rig=dict(version=2,name=name[:80],size=image.size,anchors=anchors,texture=encode(image))
    rig['background']=options.get('backdrop') or 'studio'
    rig['scenery']=options.get('scenery') if rig['background']=='custom' else None
    meshes={}
    if options.get('volume'):
        from volume import build_volume
        rig['volume'],meshes=build_volume(image,anchors)
    payload=json.dumps(rig,ensure_ascii=True,separators=(',',':'),allow_nan=False).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
    scripts={file:(ASSETS/file).read_text() for file in ('motion.js','volume.js','surface.js','camera.js','renderer.js','player.js')}
    html=(ASSETS/'player.html').read_text().replace('/*__ENGINE__*/','\n'.join(scripts.values())).replace('__RIG__',payload)
    files={'index.html':html.encode(),'source/rig.json':payload.encode(),'source/player.html':(ASSETS/'player.html').read_bytes(),'사용법.txt':(ASSETS/'guide.txt').read_bytes()}
    files.update(meshes)
    for file,content in scripts.items():files['source/'+file]=content.encode()
    return dict(model=html,zip=base64.b64encode(archive(files)).decode())
