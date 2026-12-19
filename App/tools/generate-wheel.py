"""Generate a mathematical HSV wheel PNG using the Python standard library."""
from pathlib import Path
import colorsys, math, struct, zlib
size=512
rows=bytearray()
for y in range(size):
    rows.append(0)
    for x in range(size):
        dx=(x+.5-size/2)/(size/2-2)
        dy=(y+.5-size/2)/(size/2-2)
        s=math.hypot(dx,dy)
        h=(math.atan2(dy,dx)/(2*math.pi))%1
        rgb=colorsys.hsv_to_rgb(h,min(1,s),1)
        alpha=round(max(0,min(1,(1-s)*(size/2)))*255)
        rows.extend([*(round(v*255) for v in rgb),alpha])
def chunk(kind,data):
    return struct.pack('!I',len(data))+kind+data+struct.pack('!I',zlib.crc32(kind+data)&0xffffffff)
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!2I5B',size,size,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(rows))+chunk(b'IEND',b'')
output=Path(__file__).resolve().parents[1]/'static'/'hsv-wheel.png'
output.write_bytes(png)
print('Generated HSV wheel:',len(png),'bytes')
