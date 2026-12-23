"""Check each Gemini response before requesting dependent sheets."""
import base64,io,json,sys
from PIL import Image,ImageDraw
import rig

Image.MAX_IMAGE_PIXELS=16000000

def encode(im,fmt='PNG'):
    buf=io.BytesIO();im.save(buf,fmt,quality=82)
    return base64.b64encode(buf.getvalue()).decode()

def layout():
    # Position and scale guide only, never used as a model texture.
    im=Image.new('RGB',(1024,1024),'lime');draw=ImageDraw.Draw(im)
    for x in (320,704):
        draw.arc((x-90,104,x+90,180),190,350,'black',12)
        draw.ellipse((x-86,300,x+86,450),'white','black',8)
        draw.ellipse((x-55,302,x+55,448),'gray','black',6)
        draw.arc((x-90,565,x+90,660),10,170,'black',12)
    draw.line((180,880,280,880),'black',9)
    draw.ellipse((480,842,544,918),'gray','black',6)
    draw.chord((712,812,876,924),0,180,'gray','black',6)
    return encode(im)

if __name__=='__main__':
    data=json.load(sys.stdin);name=data['name'];out={}
    if name=='layout':out['png']=layout()
    else:
        try:
            raw=base64.b64decode(data['image'])
            im=Image.open(io.BytesIO(raw));im.thumbnail((1536,1536))
            flat=Image.new('RGB',im.size,'lime');flat.paste(im,(0,0),im.convert('RGBA').getchannel('A'))
            png=encode(flat);flat.thumbnail((420,420));out['preview']=encode(flat,'JPEG')
            keyed=rig.key(base64.b64decode(png))
            if name=='portrait':pass
            elif name=='base':rig.head_metrics(keyed)
            elif name=='parts':rig.grid(keyed)
            else:
                base=rig.key(base64.b64decode(data['base']))
                rig.split_hair(base,keyed,rig.head_metrics(base))
            out['png']=png
        except rig.SheetError as e:out['message']=str(e)
        except (OSError,Image.DecompressionBombError,ValueError):out['message']='Gemini 응답을 이미지로 해석할 수 없습니다.'
    print(json.dumps(out))
