"""Run with PYTHONPATH=.cache/puppet/testlibs python3 artifacts/api-server/engine/benchmark.py generated-artifacts/{boy,mochi}."""
from pathlib import Path
import io,sys
from PIL import Image,ImageDraw
import rig

def variants(folder):
    im=Image.open(folder/'parts.png').convert('RGB').resize((1024,1024))
    yield 'original',im,True
    dim=im.point([*range(256),*[int(v*.60) for v in range(256)],*range(256)])
    yield 'dim green',dim,True
    noise=im.copy();ImageDraw.Draw(noise).ellipse((35,235,48,248),'black')
    yield 'speck',noise,True
    near=Image.new('RGB',im.size,'lime');near.paste(im.crop((0,0,1024,205)),(0,128));near.paste(im.crop((0,296,1024,1024)),(0,296))
    yield 'tight rows',near,True
    for label,box in [('missing eye',(512,260,1024,510)),('missing mouth',(410,760,610,1024)),('empty',(0,0,1024,1024))]:
        bad=im.copy();ImageDraw.Draw(bad).rectangle(box,'lime');yield label,bad,False

def run():
    errors=0
    for f in map(Path,sys.argv[1:]):
        for name,img,valid in variants(f):
            b=io.BytesIO();img.save(b,'PNG')
            try:
                tiles=rig.grid(rig.key(b.getvalue()))
                ok=list(map(len,tiles))==[2,2,2,3] and all(18<p.width<340 for row in tiles for p in row)
                detail='parsed'
            except rig.SheetError as e: ok=False;detail=str(e)
            errors+=ok!=valid
            print(f.name,name,'PASS' if ok==valid else 'FAIL',detail)
    assert not errors,errors
if __name__=='__main__':run()
