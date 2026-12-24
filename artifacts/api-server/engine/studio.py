"""Compile one approved character with editable motion coordinates."""
import json,sys
from pixel import reconstruct
from interactive import package


def studio(data):
    if len(data['points'])!=11:
        raise ValueError('캐릭터의 동작 기준점을 먼저 확인하세요.')
    surface,points,_=reconstruct(data['image'],data['points'])
    return dict(message='',points=points,**package(surface,points,data['name'],data))


if __name__=='__main__':
    try:result=studio(json.load(sys.stdin))
    except ValueError as e:result=dict(error=422,message=str(e))
    print(json.dumps(result))
