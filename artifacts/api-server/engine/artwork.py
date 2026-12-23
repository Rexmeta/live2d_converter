"""Generate complete cel drawings. No reference pixels or portrait masks as inputs."""
import base64, io, json, subprocess, re
from pathlib import Path
from PIL import Image
from independent import NAMES, ORDER

W,H=1024,1200

def mix(c,other,amt):
    return '#'+''.join(f'{round(int(c[i:i+2],16)*(1-amt)+int(other[i:i+2],16)*amt):02x}' for i in (1,3,5))

def dark(c,a=.42):return mix(c,'#160f2b',a)
def light(c,a=.35):return mix(c,'#fff9f3',a)
def grad(n,*colors,radial=False):
    kind='radialGradient' if radial else 'linearGradient'
    att='cx="50%" cy="58%" r="61%"' if radial else 'x2="0" y2="1"'
    return f'<{kind} id="{n}" {att}>'+''.join(f'<stop offset="{i/(len(colors)-1)}" stop-color="{c}"/>' for i,c in enumerate(colors))+f'</{kind}>'
def path(d,fill='none',line='none',width=3,opacity=1):
    return f'<path d="{d}" fill="{fill}" stroke="{line}" stroke-width="{width}" opacity="{opacity}"/>'
def ell(x,y,rx,ry,c,line='none',width=2,opacity=1):return f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{c}" stroke="{line}" stroke-width="{width}" opacity="{opacity}"/>'
def group(t,s):return f'<g transform="{t}">{s}</g>'
def flip(s):return group('translate(1024 0) scale(-1 1)',s)
def both(s):return s+flip(s)
def local(x,y,s,content):return group(f'translate({x} {y}) scale({s})',content)

def draw(d):
    for key in ['skin','hair','iris','secondIris','cloth','trim','accent']:
        if not re.fullmatch('#[0-9a-fA-F]{6}',d[key]):raise ValueError('팔레트가 올바르지 않습니다. 설계를 다시 요청하세요.')
    skin,hair,cloth,trim,accent=[d[k] for k in ['skin','hair','cloth','trim','accent']]
    ink=dark(hair,.79);outline=dark(skin,.53);edge=dark(cloth,.68)
    parts={};defs=grad('skin',light(skin,.23),skin,mix(skin,'#bc5b65',.29),radial=True)
    defs+=grad('neck',mix(skin,'#944456',.47),skin,light(skin,.16))
    defs+=grad('hair',dark(hair,.33),light(hair,.14),hair,dark(hair,.42),light(hair,.12))
    defs+=grad('deep',dark(hair,.72),dark(hair,.5),hair,light(hair,.24))
    defs+=grad('cloth',light(cloth,.12),cloth,dark(cloth,.35))+grad('trim',light(trim,.23),trim,dark(trim,.25))
    defs+=grad('gem',light(accent,.73),accent,dark(accent,.34))+grad('metal','#fff5cf','#f5cc85','#a36748','#ffecb4')
    defs+=grad('inner','#514860','#242337','#141227')
    defs+='<radialGradient id="flush"><stop stop-color="#fa7795" stop-opacity=".42"/><stop offset="1" stop-color="#ff7793" stop-opacity="0"/></radialGradient>'
    faceScale={'oval':1,'round':1.075,'tapered':.946}[d['face']]
    eyes=d['eyeSize']/100;space=d['spacing'];slope=d['tilt'];y=446
    chin=690;mouth=d['mouthSize']/100
    points=[(512-space)/W,y/H,(512+space)/W,y/H,512/W,586/H,.5,chin/H,76*eyes/W,44*mouth/W,244*faceScale/W]
    # Full jaw, skull and back-of-neck overlap remain intact beneath moving hair.
    jaw= ('M512 123 C345 123 257 225 267 429 C274 565 321 634 468 683 Q512 701 556 683 C703 634 750 565 757 429 C767 225 679 123 512 123Z' if d['face']=='round' else 'M512 123 C345 123 250 225 267 429 C283 561 302 580 445 665 Q512 713 579 665 C722 580 741 561 757 429 C774 225 679 123 512 123Z')
    parts[0]=group(f'translate(512 0) scale({faceScale} 1) translate(-512 0)',path(jaw,'url(#skin)',outline,3.4)+path('M462 667 Q510 688 562 667 Q512 696 462 667',light(skin),opacity=.56))
    neck=path('M431 592 Q453 737 394 757 L302 803 L512 954 L722 803 L630 757 Q571 737 593 592Z','url(#neck)',outline,4)
    neck+=path('M439 637 L586 635 L579 713 Q514 753 439 698Z',dark(skin,.35),opacity=.42)
    shirt=path('M393 751 Q512 885 631 751 Q814 808 836 882 L879 1198 H145 L188 882 Q210 808 393 751Z','url(#inner)',ink,4)
    shirt+=both(path('M387 759 Q431 831 512 831 M271 857 Q297 950 288 1196','none',light(cloth,.45),3,.5))
    parts[4]=neck+shirt
    for j in (0,1):
        mirror=flip if j else lambda v:v
        x=512-space
        parts[19+j]=mirror(local(512-235*faceScale,478,1,path('M17 -28 C-54 -104 -71 39 -12 61 Q21 75 26 28Z','url(#skin)',outline,4)+path('M-29 -10 Q-15 -33 4 15 Q-23 5 -14 35','none',outline,4,.62)))
        parts[22+j]=mirror(local(x-25,517,1,ell(0,0,79,36,'url(#flush)')+''.join(path(f'M{k} -7 l-7 12','none','#d5697c',2,.5) for k in range(-18,19,12))))
        color=d['secondIris' if j else 'iris'];defs+=grad(f'iris{j}',dark(color,.87),dark(color,.56),color,light(color,.55))
        def eye(content):return mirror(local(x,y,eyes,group(f'rotate({slope})',content)))
        white=path('M-70 -9 Q-54 -60 1 -57 Q57 -54 69 -2 Q49 50 -2 49 Q-56 49 -70 -9','#fffaf8',ink,3)
        white+=path('M-68 -6 Q-35 -48 59 -14 Q26 -90 -58 -34Z','#c3bcd4',opacity=.65)
        white+=path('M-77 -14 Q-85 -19 -90 -34 L-68 -26 L-79 -46 L-56 -37 C-27 -82 54 -68 70 -3 C36 -63 -46 -57 -67 2Z',ink)
        white+=path('M-49 33 Q-28 51 -7 50 M-58 -50 Q-29 -79 10 -73','none',outline,2.4)
        parts[1 if not j else 13]=eye(white)
        iris=ell(0,-3,42,48,f'url(#iris{j})',dark(color,.79),4)+ell(0,-9,20,30,dark(color,.85))
        iris+=path('M-33 12 Q0 51 33 12 Q14 59 -15 40Z',light(color,.42),opacity=.72)
        iris+=''.join(group(f'rotate({n})',path('M0 31 L1 40','none',light(color,.78),1.6,.66)) for n in range(-46,47,12))
        parts[14+j]=eye(iris)
        parts[24+j]=local(512+(-1 if not j else 1)*space,y,eyes,ell(-18,-24,13,10,'white')+ell(20,15,5,5,'white')+ell(-27,-7,3,3,'white'))
        parts[16+j]=eye(path('M-74 -9 Q-11 36 67 -7 Q4 48 -59 11 L-78 13 L-65 5Z',ink))
        arch=d['browArch'];parts[11+j]=mirror(local(x,344,eyes,path(f'M-63 4 Q-18 {-arch} 60 2 Q63 11 53 10 Q-8 {11-arch} -63 4Z',dark(hair))))
    parts[18]=path('M510 507 q-13 14 -2 18 l9 -1',mix(skin,'#ad5050',.48))+ell(516,503,4,2,light(skin,.65))
    parts[2]=local(512,586,mouth,path('M-49 -13 Q0 -27 49 -13 C39 40 -39 40 -49 -13Z','#592638'))
    parts[26]=local(512,586,mouth,path('M-30 12 Q0 -4 30 12 Q0 35 -30 12Z','#f39297')+ell(-5,11,9,2,'#ffc4b6'))
    parts[27]=local(512,586,mouth,path('M-49 -13 Q0 -27 49 -13 C39 40 -39 40 -49 -13Z','none','#892f47',4)+path('M-34 -14 Q0 -21 34 -14 Q0 -5 -34 -14','#fff4e8'))
    if d['glasses']:
        parts[21]=both(ell(512-space,y,101,83,'none',ink,7)+path(f'M{512-space-85} 406 Q{512-space-104} 448 {512-space-88} 470','none','white',3,.74))+path(f'M{613-space} 442 Q512 429 {411+space} 442','none',ink,6)
    from costume import dress,locks
    parts[3]=dress(d,edge,ink)
    parts.update(locks(d,ink))
    pages={i:f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" stroke-linejoin="round" stroke-linecap="round"><defs>{defs}</defs>{v}</svg>' for i,v in parts.items()}
    run=subprocess.run(['node',Path(__file__).with_name('raster.mjs')],input=json.dumps(pages).encode(),stdout=subprocess.PIPE,check=True,timeout=32)
    layers={}
    for row in run.stdout.splitlines():
        i,raw=row.split(b':',1);layers[int(i)]=Image.open(io.BytesIO(base64.b64decode(raw))).convert('RGBA')
    return [(NAMES[i],layers[i]) for i in ORDER if i in layers],points
