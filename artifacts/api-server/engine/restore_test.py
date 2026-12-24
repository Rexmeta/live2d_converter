"""Offline roundtrip with known isolated renders as the image-provider fixture."""
import base64,io,json,os,subprocess,tempfile,zipfile
from pathlib import Path
import numpy as np
from PIL import Image,ImageOps
from master_test import config,validate
from studio import studio,draw,encode,preview,unpack,W,H,NAMES
from restore import main


def run():
    stack,_=draw(config);reference=preview(stack);boxes={};visible={};slots=[];cells={}
    for name,layer in stack:
        i=NAMES.index(name);slots.append(i);l,t,r,b=layer.getbbox()
        boxes[str(i)]=[t*1000/H,l*1000/W,b*1000/H,r*1000/W]
        cell=layer.crop((l,t,r,b));page=Image.new('RGB',(768,768),'#00ff00');img=ImageOps.contain(cell,(614,614));page.paste(img,((768-img.width)//2,(768-img.height)//2),img);cells[i]=encode(page)
    visible['0']=[350,380,340,620,436,610,515,510,441,390]
    visible['1']=[346,354,342,434,382,440,408,390,375,341]
    plan=dict(boxes=boxes,slots=slots,visible=visible,key='#00FF00')
    data=main(dict(mode='prepare',plan=plan,reference=encode(reference)))
    assert '0' in data['protected'] or 0 in data['protected']
    items={}
    for i in slots:
        args=dict(plan=plan,slot=i,box=data['boxes'][i],protected=data['protected'].get(i))
        assert unpack(main(dict(mode='guide',**args))['guide']).size==(768,768)
        result=main(dict(mode='merge',raw=cells[i],**args));items[str(i)]=result['item']
        if i==0:assert result['retained']>500
    try:main(dict(mode='merge',raw=encode(Image.new('RGB',(128,128),'white')),**args))
    except ValueError:pass
    else:raise AssertionError('full opaque page accepted')
    montage=main(dict(mode='preview',items=items,plan=plan));assert len(montage['items'])==len(slots)
    with tempfile.TemporaryDirectory() as work:
        cwd=os.getcwd();os.chdir(work)
        try:
            output=studio(dict(mode='build',items=montage['items'],base=data['points'],points=data['points'],plan=dict(plan,sourceAligned=True),name='restore',description=''),{})
            validate(output)
        finally:os.chdir(cwd)
    print('Restore roundtrip passed:',len(slots),'independent cells')

if __name__=='__main__':run()
