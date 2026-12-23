from PIL import Image
import io,base64
from psd_tools import PSDImage
def thumbnail(image):
    img=image.copy(); img.thumbnail((420,420),Image.Resampling.LANCZOS)
    flat=Image.new('RGB',img.size,'#484258');flat.paste(img,mask=img.getchannel('A'))
    buf=io.BytesIO();flat.save(buf,'JPEG',quality=88)
    return base64.b64encode(buf.getvalue()).decode()


def render(stack,size):
    w,h=size
    face=dict(stack)['Face'];body=dict(stack).get('Clothes')
    psd=PSDImage.new('RGBA',(w,h));parts=Image.new('RGBA',(w,h));composite=Image.new('RGBA',(w,h))
    for name,img in stack:
        box=img.getbbox()
        if not box: raise ValueError('기준점이 캐릭터 밖에 있습니다. 위치 초기화 후 조정하세요.')
        psd.create_pixel_layer(img.crop(box),name=name,left=box[0],top=box[1])
        if "Eye Close" not in name:composite.alpha_composite(img)
        if name not in ('Face','Clothes','Front Hair'):parts.alpha_composite(img)
    if 'Body' in dict(stack):
        from independent import NAMES
        def group(ids):
            frame=Image.new('RGBA',size)
            for name,img in stack:
                if NAMES.index(name) in ids:frame.alpha_composite(img)
            return frame.crop(frame.getbbox()) if frame.getbbox() else None
        views={'몸체':dict(stack)['Body'],'의상':body,'얼굴 바탕':face,'앞머리':group([5]),'옆머리':group([6,7]),'뒷머리':group([8,9]),'머리 장식':group([10]),'눈썹':group([11,12]),'눈과 입':group([1,2,13,14,15,24,25,26,27]),'코와 귀':group([18,19,20]),'안경':group([21]),'조립 확인':composite}
        return psd,{k:v for k,v in views.items() if v is not None}
    return psd,{'몸체':body,'얼굴 바탕':face,**({'머리 윤곽':stack[-1][1]} if stack[-1][0]=='Front Hair' else {}),'눈과 입':parts.crop(parts.getbbox()),'조립 확인':composite}
