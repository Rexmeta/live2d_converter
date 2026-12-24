from PIL import Image
import io,base64

def thumbnail(image):
    img=image.copy(); img.thumbnail((420,420),Image.Resampling.LANCZOS)
    flat=Image.new('RGB',img.size,'#484258');flat.paste(img,mask=img.getchannel('A'))
    buf=io.BytesIO();flat.save(buf,'JPEG',quality=88)
    return base64.b64encode(buf.getvalue()).decode()

def encode(image):
    buf = io.BytesIO()
    image.save(buf, 'PNG')
    return base64.b64encode(buf.getvalue()).decode()
