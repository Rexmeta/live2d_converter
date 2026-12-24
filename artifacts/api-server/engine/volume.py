"""Closed, textured front/back shell estimated from a single silhouette."""
import io,base64
import cv2 as cv
import numpy as np
from PIL import Image

def build_volume(image,anchors):
    width,height=image.size
    # Use a regular lattice so the live texture coordinates remain stable as
    # eyes and mouth change. Only occupied cells produce geometry.
    nx,ny=112,132
    alpha=np.asarray(image.getchannel('A'))
    mask=cv.resize(alpha,(nx,ny),interpolation=cv.INTER_AREA)>95
    mask=cv.morphologyEx(mask.astype('uint8'),cv.MORPH_CLOSE,np.ones((3,3),'uint8'))
    mask[[0,-1],:]=0;mask[:,[0,-1]]=0
    # Remove diagonal contacts (two disjoint surfaces sharing a point).
    for _ in range(3):
        a,b,c,d=mask[:-1,:-1],mask[:-1,1:],mask[1:,:-1],mask[1:,1:]
        diag=(a==d)&(b==c)&(a!=b);a[diag]=1;b[diag]=1
    occupied=np.zeros((ny+1,nx+1),np.uint8)
    for dy,dx in [(0,0),(0,1),(1,0),(1,1)]:occupied[dy:dy+ny,dx:dx+nx]+=mask
    if occupied.sum()<64:raise ValueError('입체로 만들 윤곽이 부족합니다. 인물을 더 크게 준비하세요.')
    distance=cv.distanceTransform(np.uint8(occupied==4),cv.DIST_L2,5)*width/nx
    gap=anchors[2]-anchors[0];eye=(anchors[1]+anchors[3])*.5
    yy,xx=np.mgrid[:ny+1,:nx+1];dx=(xx*width/nx-anchors[6])/gap;dy=(yy*height/ny-eye)/gap
    radius=gap*(.74+.13*np.exp(-dy*dy))
    # Rounded cross-sections at the hair, trunk and each visible limb.
    thickness=np.sqrt(np.maximum(0,radius**2-np.maximum(0,radius-distance)**2))
    thickness=cv.GaussianBlur(thickness,(3,3),.72)*(occupied==4)
    nose=gap*.18*np.exp(-12*dx**2-8*(dy-.31)**2)*(occupied==4)
    thickness=np.maximum(thickness,1.5)
    front=thickness*.88+nose;back=-thickness*.86
    vertices=[];uv=[];faces=[];ids={}
    for y,x in zip(*np.nonzero(occupied)):
        ids[y,x]=len(vertices);u=x/nx;v=y/ny
        vertices.append([round(u*width,3),round(v*height,3),round(float(front[y,x]),3),round(float(back[y,x]),3)])
        uv.extend([(u*.5,1-v),(.5+u*.5,1-v)])
    for y,x in zip(*np.nonzero(mask)):
        a,b,c,d=(ids[y+i,x+j] for i,j in ((0,0),(0,1),(1,1),(1,0)))
        faces.extend([[a,d,c],[a,c,b]])
    # Give every perimeter edge a thin side wall, even on one-cell-wide hair.
    boundary=set()
    for a,b,c in faces:
        for start,end in ((a,b),(b,c),(c,a)):
            if (end,start) in boundary:boundary.remove((end,start))
            else:boundary.add((start,end))
    # Relax the stepped outline without moving internal facial vertices.
    neighbors={}
    for a,b in boundary:
        neighbors.setdefault(a,[]).append(b);neighbors.setdefault(b,[]).append(a)
    for _ in range(3):
        old=np.array(vertices)
        for i,adjacent in neighbors.items():
            if len(adjacent)!=2:continue
            xy=old[i,:2]*.55+old[adjacent,:2].mean(axis=0)*.45
            vertices[i][:2]=np.round(xy,3).tolist()
            u,v=xy/[width,height];uv[2*i]=(u*.5,1-v);uv[2*i+1]=(.5+u*.5,1-v)
    walls=[]
    for a,b in sorted(boundary):
        walls.extend([[2*b,2*a,2*a+1],[2*b,2*a+1,2*b+1]])
    # Approximate the unseen side using the silhouette's peripheral colors;
    # never mirror facial features onto the back of the head.
    rgb=np.array(image.convert('RGB'));rear=np.zeros_like(rgb)
    for y in range(height):
        line=np.flatnonzero(alpha[y]>125)
        if line.size:
            n=max(1,len(line)//6);tone=np.median(rgb[y,np.r_[line[:n],line[-n:]]],axis=0)
            rear[y,:]=tone
    rear=cv.GaussianBlur(rear,(1,31),7)
    buf=io.BytesIO();Image.fromarray(rear).save(buf,'PNG');rear64=base64.b64encode(buf.getvalue()).decode()
    atlas=Image.new('RGB',(width*2,height));atlas.paste(Image.fromarray(cv.inpaint(rgb,np.uint8(alpha<96),3,cv.INPAINT_TELEA)),(0,0));atlas.paste(Image.fromarray(rear),(width,0))
    buf=io.BytesIO();atlas.save(buf,'PNG')
    obj=['mtllib character.mtl','o IruAvatar','usemtl avatar'];mapping={};count=0
    for i,(x,y,z,b) in enumerate(vertices):
        for side,value in enumerate((z,b)):
            if side==0 or z!=b:
                count+=1;obj.append(f'v {(x-width/2)/height:.6f} {(height-y)/height:.6f} {value/height:.6f}')
            mapping[i*2+side]=count
    for u,v in uv:obj.append(f'vt {u:.7f} {v:.7f}')
    for triangle in faces:
        for side,indices in enumerate((triangle,triangle[::-1])):
            ids2=[i*2+side for i in indices];obj.append('f '+' '.join(f'{mapping[i]}/{i+1}' for i in ids2))
    for tri in walls:obj.append('f '+' '.join(f'{mapping[i]}/{i//2*2+2}' for i in tri))
    files={'3D/character.obj':('\n'.join(obj)+'\n').encode(),'3D/character.mtl':b'newmtl avatar\nKd 1 1 1\nmap_Kd texture.png\n','3D/texture.png':buf.getvalue()}
    return dict(vertices=vertices,faces=faces,walls=walls,rear=rear64),files
