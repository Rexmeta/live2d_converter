"""Register the Iru pilot sheets. Run from project root with the engine PYTHONPATH."""
import base64, io, json, zipfile
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from psd_tools import PSDImage

source=Path('attached_assets/generated_images')
out=Path('generated-artifacts/redraw');out.mkdir(parents=True,exist_ok=True)
size=(880,1080)
L=Image.Resampling.LANCZOS

def key(i):
    rgb=np.array(Image.open(source/f'redraw-{i}.png').convert('RGB'),np.float32)
    r,g,b=rgb.transpose(2,0,1)
    spill=g-np.maximum(r,b)
    alpha=np.clip((244-spill)/232,0,1)
    clean=(rgb-(1-alpha[:,:,None])*[0,255,0])/np.maximum(.01,alpha[:,:,None])
    clean[:,:,1]=np.minimum(clean[:,:,1],np.maximum(clean[:,:,0],clean[:,:,2])+4)
    return Image.fromarray(np.dstack([clean,alpha*255]).clip(0,255).astype('uint8'))

sheets=[key(i) for i in range(4)]
def piece(n,box):
    im=sheets[n]; tile=im.crop(tuple(round(v*d/540) for v,d in zip(box,im.size*2)))
    mask=tile.getchannel('A').point(lambda a:255 if a>90 else 0)
    return tile.crop(mask.getbbox())

def plane():return Image.new('RGBA',size)
def place(img,x,y,w,h):
    layer=plane();layer.alpha_composite(img.resize((round(2*w),round(2*h)),L),(round(2*x-100),round(2*y)));return layer

stack=[]
def add(name,group,layer,**flags):
    stack.append((name,layer,dict(group=group,**flags)))

def sprite(name,group,n,box,rect,**flags):
    add(name,group,place(piece(n,box),*rect),**flags)

sprite('Back Hair','뒷머리',1,(272,0,540,278),(125,51,290,363))
for side,x in [('L',107),('R',354)]:
    left=side=='L';box=(0,280,270,540) if left else (270,280,540,540)
    sprite(('Left' if left else 'Right')+' Back Hair','왼쪽 양갈래' if left else '오른쪽 양갈래',1,box,(x,111,82,349),tail=('25%' if left else '75%')+' 24%')

base=place(sheets[0],0,0,540,540)
# Register the new jaw contour on the unpainted head. Fill the hidden neck under it.
mask=Image.new('L',size);draw=ImageDraw.Draw(mask)
outline=[(0,0),(540,0),(540,261),(335,261),(313,277),(297,285),(277,293),(270,294),(263,293),(243,285),(227,277),(205,261),(0,261)]
draw.polygon([(2*x-100,2*y) for x,y in outline],255)
head=plane();head.paste(base,mask=mask)
body=plane();body.paste(base,mask=mask.point(lambda t:255-t))
neck=ImageDraw.Draw(body);neck.polygon([(398,519),(482,519),(479,588),(401,588)],fill='#f6d9bd' )
add('Clothes','목 · 교복',body);add('Face','얼굴',head)
for left in [True,False]:
    side='L' if left else 'R';x=220 if left else 320;start=0 if left else 270
    name='Left' if left else 'Right';group='왼쪽 눈' if left else '오른쪽 눈'
    sprite(name+' Brow','눈썹',2,(start,50,start+270,83),(x-19,175,38,6))
    sprite(name+' Eye White',group,2,(start,83,start+270,240),(x-28,189,56,49),side=side,eye=0)
    sprite(name+' Closed',group,2,(start,313,start+270,380),(x-26,211,52,15),side=side,eye=1)
for i,(box,rect) in enumerate([((20,440,160,520),(258,260,24,3)),((200,435,330,530),(259,253,22,18)),((380,440,525,530),(254,253,32,16))]):
    sprite(['Mouth Rest','Mouth','Mouth Smile'][i],'입',2,box,rect,mouth=i)
for left in [True,False]:
    start=0 if left else 270
    sprite(('Left' if left else 'Right')+' Front Hair','옆머리',3,(start,0,start+270,540),(178 if left else 334,112,30,231))
sprite('Front Hair','앞머리',1,(0,0,255,250),(151,22,238,188),bang=True)

def visible(opt,closed=False,mouth=1):
    return opt.get('eye',int(closed))==int(closed) and opt.get('mouth',mouth)==mouth

def compose(closed=False,mouth=1,exclude=(),shift=0):
    frame=plane()
    for name,im,opt in stack:
        if visible(opt,closed,mouth) and opt['group'] not in exclude:
            frame.alpha_composite(im,(shift if opt.get('bang') else 0,0))
    return frame

def preview():
    check=Image.new('RGB',(1320,540),'#39334f')
    for i,im in enumerate([compose(),compose(True,2,shift=45),compose(exclude=['앞머리','옆머리','입','왼쪽 눈','오른쪽 눈','눈썹'])]):
        im=im.resize((440,540),L);check.paste(im,(440*i,0),im)
    check.save(out/'proof.png')


def export():
    artwork=PSDImage.new('RGBA',size)
    rig=PSDImage.new('RGBA',size)
    assets=[]
    with zipfile.ZipFile(out/'Iru-parts.zip','w',compression=zipfile.ZIP_DEFLATED) as bundle:
        for i,(name,im,opt) in enumerate(stack):
            data=io.BytesIO();im.save(data,'PNG');png=data.getvalue()
            bundle.writestr(f'layers/{i:02d}-{name}.png',png)
            layer=artwork.create_pixel_layer(im,name=name)
            layer.visible=visible(opt)
            if visible(opt):
                if name.endswith('Eye White'):
                    # The eyelash mesh remains visible even when the eye-white mesh collapses.
                    eye=np.asarray(im); rows,cols=np.nonzero(eye[:,:,3]>100)
                    lid=np.zeros_like(eye)
                    for col in np.unique(cols):
                        top=rows[cols==col].min()
                        if top<rows.min()+46:
                            lid[top:top+12,col]=eye[top:top+12,col]
                    lash=Image.fromarray(lid);bounds=lash.getbbox()
                    rig.create_pixel_layer(lash.crop(bounds),name=name.replace('Eye White','Eyelash'),left=bounds[0],top=bounds[1])
                bounds=im.getbbox()
                rig.create_pixel_layer(im.crop(bounds),name=name,left=bounds[0],top=bounds[1])
            assets.append(dict(**opt,url='data:image/png;base64,'+base64.b64encode(png).decode()))
        artwork.save(out/'Iru.psd');rig.save(out/'avatar.psd')
        compose().save(out/'Iru.png')
        html=Path(__file__).with_name('inspect.html').read_text().replace('__DATA__',json.dumps(assets,ensure_ascii=False))
        (out/'Iru.html').write_text(html)
        for name in ['Iru.psd','Iru.png','Iru.html','proof.png']:bundle.write(out/name,name)
    check=PSDImage.open(out/'Iru.psd')
    assert len(check)==len(stack) and sum(l.visible for l in check)==len(stack)-4
    check.composite().resize((440,540),L).save(out/'composite.png')

if __name__=='__main__':
    preview();export()
