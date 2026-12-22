import sys
from PIL import Image,ImageDraw
from psd_tools import PSDImage
psd=PSDImage.new('RGBA',(512,512))
for n,r,c in [('Torso',(115,310,397,620),'teal'),('Back Hair',(72,35,440,400),'purple'),('Face',(92,60,420,362),'bisque'),('Left Eye White',(160,178,202,230),'black'),('Right Eye White',(310,178,352,230),'black'),('Mouth',(226,276,286,298),'red')]:
 im=Image.new('RGBA',(512,512));d=ImageDraw.Draw(im);d.ellipse(r,c);psd.create_pixel_layer(im,name=n)
psd.composite().save(sys.argv[1] if len(sys.argv)>1 else '/tmp/second.png')
