"""Reference normalization and legacy landmark analysis only."""
import base64, io, json, subprocess, sys
from pathlib import Path

from PIL import Image

ROOT=Path(__file__).resolve().parents[3]/'.cache/puppet'
Image.MAX_IMAGE_PIXELS=16000000

from portrait import normalize, detect


def b64(data): return base64.b64encode(data).decode()

proof={}
try:
    data=json.load(sys.stdin)
    img=Image.open(io.BytesIO(base64.b64decode(data['image'],validate=True)),formats=['PNG','JPEG','WEBP','GIF','BMP','TIFF','AVIF'])
    if min(img.size)<64 or img.width*img.height>16000000: raise ValueError('한 변 64px 이상, 1600만 화소 이하 이미지를 선택하세요.')
    mode=data.get('mode')
    img=normalize(img)
    if mode=='prepare':
        flat=Image.new('RGBA',img.size,'#f2f2f2');flat.alpha_composite(img)
        buf=io.BytesIO();flat.convert('RGB').save(buf,'PNG')
        result=dict(reference=b64(buf.getvalue()))
    else:
        message='배경이 불투명합니다. 배경도 함께 움직일 수 있습니다.' if img.getextrema()[3][0]>100 else ''
        reasons=['해상도가 낮음'] if min(img.size)<200 else []
        points,review=detect(img,ROOT,reasons)
        buf=io.BytesIO();img.save(buf,'PNG')
        if review: message=', '.join(reasons)+'. 눈·입·턱을 직접 맞춘 뒤 생성하세요.'
        result=dict(message=message,model='',zip='',points=points,review=review,width=img.width,height=img.height,preview=b64(buf.getvalue()))
    result["proof"]=proof
    print(json.dumps(result))
except (Image.UnidentifiedImageError,Image.DecompressionBombError):
    print(json.dumps(dict(proof=proof,error=422,message='파일 형식이나 크기를 확인하세요. PNG, JPG, WebP, GIF, BMP, TIFF 또는 AVIF를 사용하세요.')))
except ValueError as e:
    print(json.dumps(dict(proof=proof,error=422,message=str(e) if '세요' in str(e) else '이미지나 기준점이 유효하지 않습니다.')))
except subprocess.TimeoutExpired:
    print(json.dumps(dict(proof=proof,error=504,message='모델 생성 시간이 초과되었습니다. 더 작은 이미지로 시도하세요.')))
except subprocess.CalledProcessError as e:
    print(json.dumps(dict(proof=proof,error=422,message='눈과 입의 움직임 검사에 실패했습니다. 다시 시도하세요.' if e.cmd[0]=='node' else '파츠 변환에 실패했습니다. 다시 시도하세요.')))
