from PIL import Image,ImageDraw
s=24
im=Image.new('RGBA',(44*s,44*s));d=ImageDraw.Draw(im)
d.rounded_rectangle((s,s,43*s,43*s),12*s,fill='#c4f4b2',outline='#193337',width=s)
points=[(8,14),(15,31),(22,17),(28,31),(36,9)]
d.line([(x*s,y*s) for x,y in points],fill='#193337',width=4*s,joint='curve')
for x,y in points:d.ellipse(((x-2)*s,(y-2)*s,(x+2)*s,(y+2)*s),fill='#193337')
p='outputs/WealthInvestment/WealthInvestment.ico';im.save(p,format='ICO',sizes=[(x,x) for x in (16,20,24,32,40,48,64,96,128,256)])
print(sorted(Image.open(p).ico.sizes()))
