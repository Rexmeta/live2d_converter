"""Layer-local wardrobe and hair contour generators."""
from artwork import path,ell,group,flip,both,local,dark,light


def dress(d,edge,ink):
    kind=d['outfit'];cloth=d['cloth'];accent=d['accent']
    body=path('M394 737 Q512 856 630 737 C701 773 847 776 883 875 Q907 970 945 1200 H79 Q117 970 141 875 C177 776 323 773 394 737Z','url(#cloth)',edge,5)
    body+=both(path('M177 845 Q202 854 226 993 L238 1199 H79 L96 1117 Q152 1151 217 1132 Q147 1121 108 1074 L121 998 L180 1026 L127 971Z',dark(cloth),opacity=.52)+path('M238 1199 Q245 978 195 877 M148 1083 L208 1113 M313 1197 L281 1086 L282 1169','none',edge,4,.64)+path('M168 847 Q260 793 350 799 Q241 808 167 890Z',light(cloth,.6),opacity=.6))
    if kind=='hoodie':
        body+=both(path('M510 912 C436 796 299 789 407 672 C238 611 99 795 287 840 Q367 864 510 912Z','url(#cloth)',edge,5)+path('M405 673 Q315 705 347 788 Q256 678 405 673',dark(cloth,.57))+path('M231 730 Q221 811 372 840 M260 720 Q286 704 335 698','none',light(cloth),5))+both(ell(397,872,14,13,ink)+path('M397 871 q-37 70 -29 187','none','url(#trim)',9)+path('M368 1042 l0 30','none','#efcb8d',10))
        body+=path('M325 1198 L384 1118 H640 L699 1198','none',edge,5)
    elif kind=='sailor':
        body+=both(path('M512 948 L275 778 L383 711 L512 847Z','url(#trim)',edge,4)+path('M303 778 L512 924 M323 775 L512 906','none',light(cloth,.7),5)+path('M512 941 Q353 818 379 957 Q370 1052 512 966 L452 1124 L505 1095Z','url(#gem)',edge,4))+ell(512,950,30,24,'url(#gem)',edge,3)
    elif kind=='jacket':
        body+=path('M377 756 Q512 888 647 756 L512 1124Z','url(#inner)')+both(path('M403 714 L278 797 L341 828 L289 849 L512 1131Z','url(#trim)',edge,5)+path('M339 892 L500 1103 M346 790 L389 840','none','#ffe2a7',4)+ell(350,1021,13,13,'url(#metal)',edge,3))
    else:
        body+=path('M382 716 Q512 753 642 716 L650 793 Q512 909 374 793Z','url(#trim)',edge,5)+both(path('M373 788 Q389 839 512 889 M382 729 Q420 748 512 751','none','#ffdfae',6))+path('M512 869 V1199','none',edge,7)
        body+=''.join(ell(512,y,10,10,'url(#metal)',edge,2) for y in range(939,1200,69))
    # Embroidery is authored by the design model in a bounded local coordinate system.
    x=338 if kind!='jacket' else 292
    for shape in d['embroidery'][:12]:
        pts=shape['points'];color=[accent,d['trim'],light(cloth,.78),edge][shape['thread']%4]
        if len(pts)>=6 and len(pts)%2==0:
            poly='M'+' '.join(str(int(n)) for n in pts[:40])+'Z'
            body+=local(x,941,.86,path(poly,color,edge,1))
    return body


def locks(d,ink):
    if d['length']=='bald':return {}
    hair=d['hair'];line=dark(hair,.68);shine=light(hair,.65);out={}
    length={'crop':555,'bob':704,'long':1110,'twin':1092}[d['length']]
    wave=d['wave'];twin=d['length']=='twin'
    for j in (0,1):
        mirror=flip if j else lambda x:x
        x=(72 if twin else 138)+wave//2;end=length-28*j
        back=path(f'M540 116 C254 49 173 245 182 471 C187 {end-134} {x-36} {end-68} {x-35} {end-10} Q{x+9} {end-47} {x+42} {end-133} Q{x+20} {end-30} {x+106} {end+30} Q{x+54} {end-56} {x+109} {end-122} Q{x+138} {end+48} 407 {end-6} Q473 {end-40} 540 {end-94}Z','url(#deep)',line,5)
        back+=path(f'M222 350 C197 520 {x+102} {end-96} {x+13} {end-72} Q{x+77} {end-138} 212 327Z',hair,opacity=.53)
        if twin:
            back+=path(f'M237 304 Q57 225 70 556 C80 801 188 857 39 1053 Q195 979 156 793 Q234 1041 76 1134 Q285 1047 224 753 Q153 386 281 358Z','url(#hair)',line,5)+path('M205 302 Q58 320 91 626 Q88 387 205 302Z',shine,opacity=.56)
        out[8+j]=mirror(back)
        tip= min(942,length-33)+j*22
        strand=path(f'M302 185 C145 283 251 535 {188-wave} {tip-55} Q225 {tip-54} 253 {tip-169} Q231 {tip-70} 316 {tip} C247 {tip-148} 344 489 302 185Z','url(#hair)',line,4)
        strand+=path(f'M264 283 C205 364 311 509 244 {tip-86} Q298 549 264 283Z',shine,opacity=.45)
        strand+=path(f'M257 365 Q278 468 280 {tip-132} M226 325 Q209 439 234 509','none',line,2,.63)
        out[6+j]=mirror(strand)
    # Continuous crown, with tapered tips ending above the eye aperture.
    bang=d['fringe'];shift=d['parting']
    ends={'swept':'Q689 354 552 238 Q590 316 648 344 Q526 326 454 221 Q483 323 543 368 Q427 330 409 247 Q348 347 254 370',
          'straight':'L717 340 L667 344 L660 297 L644 347 L564 348 L542 292 L539 349 L468 347 L452 322 L444 344 L339 349 L328 311 L318 352 L254 370',
          'open':'Q635 332 512 175 Q444 319 254 370',
          'spiky':'L696 295 L677 353 L597 255 L619 339 L504 273 L474 377 L409 270 L316 355 L308 303 L254 370'}[bang]
    crown=path('M254 370 C163 259 278 99 415 89 Q482 68 549 87 C726 59 838 266 770 379 '+ends+'Z','url(#hair)',line,5)
    crown+=path(f'M218 319 C208 77 414 78 {512+shift} 98 Q366 100 281 212 Q344 158 399 154 Q254 220 218 319Z',dark(hair,.35),opacity=.68)
    crown+=path(f'M{515+shift} 102 Q691 88 769 303 Q693 183 559 147 L610 148Z',dark(hair,.44),opacity=.58)
    crown+=path('M299 174 Q435 82 551 104 Q394 96 299 174 M562 111 Q728 113 762 253 Q701 142 562 111',shine,opacity=.68)
    for j in (0,1):
        mirror=flip if j else lambda x:x
        crown+=mirror(path('M273 233 Q308 197 370 191 L354 206 L386 198 L346 229 L354 213 L283 250 L299 229Z',shine,opacity=.65)+ell(316,244,9,5,shine,opacity=.6)+path('M264 274 Q276 220 344 175 M329 183 Q402 129 467 120 M246 307 Q263 269 295 250','none',line,2,.52))
    if bang!='open':crown+=path(f'M{463+shift} 130 Q360 173 393 291 Q390 182 {463+shift} 130 M{482+shift} 123 Q516 216 596 274 Q511 183 {482+shift} 123',dark(hair),opacity=.62)
    if d['tuft']:crown+=path('M492 102 C363 -12 640 12 621 68 Q572 21 482 49 Q441 60 521 98','url(#hair)',line,3)
    out[5]=crown
    if d['ornament']!='none':
        star=path('M0 -39 L11 -11 L39 0 L11 10 L0 39 L-11 10 L-39 0 L-11 -11Z','url(#metal)',ink,3)+ell(0,0,8,8,'url(#gem)')
        if d['ornament']=='ribbon':
            deco=path('M0 0 Q-111 -98 -86 6 Q-87 76 0 19 L-40 112 L-7 91 L14 111 L12 16 Q116 72 91 -20 Q98 -97 0 0Z','url(#gem)',ink,4)+path('M-67 -14 L-7 8 L64 -20 M-23 66 L5 20','none',light(d['accent']),5)+star
        elif d['ornament']=='flower':deco=''.join(group(f'rotate({k*60})',ell(0,-29,20,30,'url(#gem)',ink,2)) for k in range(6))+ell(0,0,19,19,'url(#metal)',ink,3)
        else:deco=star+local(-45,43,.58,star)
        out[10]=group('translate(750 252) rotate(26)',deco)
    return out
