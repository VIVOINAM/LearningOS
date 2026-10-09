from pathlib import Path
import re, math
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Circle, Rectangle, Polygon, Arc

ROOT=Path('D:/ALEARNING')
VAULT=ROOT/'L-OS专属'
ELEC=VAULT/'03 知识库/我的课程/2026-27/课堂笔记/086552 电工学/assets/2026-09-30'
STAT=VAULT/'03 知识库/我的课程/2026-27/课堂笔记/057274 静力学与结构力学/_assets'
PRE=ROOT/'tmp/svg-redraw-0930'
plt.rcParams.update({'svg.fonttype':'path','font.family':'DejaVu Sans','font.size':9,
                     'mathtext.fontset':'dejavusans','savefig.facecolor':'white'})
INK='#263746'; BLUE='#16798b'; RED='#be3848'; GREY='#85929b'; PALE='#d7e8ed'
def canvas():
    f=plt.figure(figsize=(180/25.4,76/25.4))
    a=f.add_axes([.025,.035,.95,.93]);a.set(xlim=(-.3,12.3),ylim=(-.2,5.0))
    a.set_aspect('equal');a.axis('off');return f,a
def line(a,p,q,c=INK,lw=1.3,ls='-',z=2):
    a.plot([p[0],q[0]],[p[1],q[1]],color=c,lw=lw,ls=ls,zorder=z)
def text(a,p,s,ha='center',va='center',c=INK,size=9,rot=0):
    a.text(*p,s,ha=ha,va=va,color=c,fontsize=size,rotation=rot,zorder=12,
           bbox=dict(facecolor='white',edgecolor='none',pad=.6,alpha=.85))
def arrow(a,p,q,c=RED,lw=1.6,style='-|>',scale=10):
    a.annotate('',xy=q,xytext=p,arrowprops=dict(arrowstyle=style,color=c,lw=lw,
               mutation_scale=scale,shrinkA=0,shrinkB=0),zorder=10)
def dot(a,p,open=False):
    a.add_patch(Circle(p,.042,facecolor='white' if open else INK,edgecolor=INK,zorder=10))
def dim(a,p,q,label,off=(0,0),labeloff=(0,.16)):
    p=np.array(p);q=np.array(q);v=np.array(off);u=p+v;w=q+v
    line(a,p,u,GREY,.6);line(a,q,w,GREY,.6)
    arrow(a,u,w,GREY,.65,'<->',6)
    text(a,(u+w)/2+labeloff,label,c=INK,size=8)
def res(a,p,q,label,side=1):
    p=np.array(p,float);q=np.array(q,float);v=q-p;L=np.linalg.norm(v);e=v/L;n=np.array([-e[1],e[0]])
    mid=(p+q)/2;h=.34;t=.12
    line(a,p,mid-e*h);line(a,mid+e*h,q)
    pts=[mid-e*h-n*t,mid+e*h-n*t,mid+e*h+n*t,mid-e*h+n*t]
    a.add_patch(Polygon(pts,closed=True,facecolor='white',edgecolor=BLUE,lw=1.4,zorder=3))
    if abs(e[0])>.5:text(a,mid+n*.43*side,label,c=BLUE)
    else:text(a,mid+np.array([.24*side,0]),label,ha='left' if side>0 else 'right',c=BLUE)
def source(a,x,y0,y1,label,current=False):
    m=(y0+y1)/2;r=.29;line(a,(x,y0),(x,m-r));line(a,(x,m+r),(x,y1))
    a.add_patch(Circle((x,m),r,facecolor='white',edgecolor=RED,lw=1.4,zorder=4))
    if current:arrow(a,(x,m-.19),(x,m+.19),RED,1.2,scale=8)
    else:
        text(a,(x,m+.105),'+',c=RED,size=9);text(a,(x,m-.12),'−',c=RED,size=9)
    text(a,(x-.48,m),label,ha='right',c=RED)
def voltage(a,x,y0,y1,label):
    text(a,(x,y1),'+',c=RED);text(a,(x,y0),'−',c=RED)
    text(a,(x+.25,(y0+y1)/2),label,ha='left',c=RED)
def save(f,dest):
    f.savefig(dest,format='svg',bbox_inches='tight',pad_inches=.025)
    s=dest.read_text(encoding='utf8')
    m=re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"',s);w,h=map(float,m.groups())
    s=re.sub(r'width="[^"]+" height="[^"]+"',f'width="180mm" height="{180*h/w:.3f}mm"',s,count=1)
    dest.write_text(s,encoding='utf8')
    f.savefig(PRE/(dest.stem+'.png'),dpi=180,bbox_inches='tight',pad_inches=.025)
    plt.close(f)
    assert '<text' not in s and '<image' not in s
    assert h/w<=.45,(dest,h/w)

# IEC rectangular resistors; source arrows/polarity and junction dots are explicit.
f,a=canvas()
source(a,2,0.7,3.8,r'$i_s=10\,\mathrm{A}$',True)
line(a,(2,3.8),(5,3.8));line(a,(2,.7),(10,.7))
res(a,(5,.7),(5,3.8),r'$R_1=9\,\Omega$',side=-1)
res(a,(5,3.8),(10,3.8),r'$R_4=4\,\Omega$')
res(a,(10,3.8),(10,2.25),r'$R_2=3\,\Omega$')
res(a,(10,2.25),(10,.7),r'$R_3=2\,\Omega$')
for p in [(5,3.8),(5,.7)]:dot(a,p)
voltage(a,11.4,.8,2.15,r'$v_x$')
text(a,(6,4.65),'L06 / A   Current division and voltage division',size=10)
save(f,ELEC/'L06-A.svg')

f,a=canvas()
source(a,2,.7,3.8,r'$v_s$')
res(a,(2,3.8),(6.5,3.8),r'$R_1$')
source(a,6.5,.7,3.8,r'$i_s$',True)
line(a,(6.5,3.8),(10,3.8));line(a,(2,.7),(10,.7))
res(a,(10,3.8),(10,.7),r'$R_2$')
for p in [(6.5,3.8),(6.5,.7)]:dot(a,p)
arrow(a,(2.5,4.2),(3.45,4.2),BLUE,1.2);text(a,(2.97,4.48),r'$i_x$',c=BLUE)
voltage(a,11.2,.85,3.65,r'$v_x$')
text(a,(7.2,4.65),'L06 / B   Superposition',size=10)
save(f,ELEC/'L06-B.svg')

f,a=canvas()
source(a,1.8,.7,3.75,r'$v_s=25\,\mathrm{V}$')
res(a,(1.8,3.75),(5.2,3.75),r'$R_1=5\,\Omega$')
res(a,(5.2,.7),(5.2,3.75),r'$R_2=20\,\Omega$',side=-1)
source(a,7.8,.7,3.75,r'$i_s=3\,\mathrm{A}$',True)
line(a,(5.2,3.75),(7.8,3.75));res(a,(7.8,3.75),(11.2,3.75),r'$R_3=4\,\Omega$')
line(a,(1.8,.7),(11.2,.7))
for p in [(5.2,3.75),(5.2,.7),(7.8,3.75),(7.8,.7)]:dot(a,p)
for p,n in [((11.2,3.75),'a'),((11.2,.7),'b')]:dot(a,p,True);text(a,(p[0]+.25,p[1]),n,ha='left')
text(a,(6.15,3.98),'c')
text(a,(6.5,4.65),'L06 / C   Open output port a–b',size=10)
save(f,ELEC/'L06-C.svg')

# Problem 3.1: the physical pedal and hinge, not just the position vector.
f,a=canvas()
A=np.array([1.8,3.3]);C=np.array([10.0,.315]);B=A+(C-A)*.68
e=(C-A)/np.linalg.norm(C-A);n=np.array([-e[1],e[0]])
line(a,(.9,.05),(11,.05),GREY,3)
a.add_patch(Rectangle((B[0]-.55,.08),1.1,.22,facecolor='#d8c49a',edgecolor=GREY,lw=.8))
a.add_patch(Polygon([(B[0]-.25,.3),(B[0]+.25,.3),(B[0]+.16,B[1]),(B[0]-.16,B[1])],facecolor='#b7cbd3',edgecolor=BLUE,lw=.9))
a.add_patch(Polygon([A+n*.14,C+n*.14,C-n*.14,A-n*.14],facecolor=PALE,edgecolor=BLUE,lw=1.2,zorder=5))
for t in np.linspace(.09,.92,8):
    p=A+t*(C-A)+n*.15;a.add_patch(Circle(p,.055,facecolor='#bed8df',edgecolor=BLUE,lw=.6,zorder=6))
a.add_patch(Circle(B,.09,facecolor='white',edgecolor=INK,zorder=8))
text(a,A+(-.3,.12),'A');text(a,B+(.2,.37),'B');text(a,C+(.2,.1),'C')
Fstart=A+np.array([2.1,.295]);arrow(a,Fstart,A);text(a,Fstart+(-.25,.25),'16 N',c=RED)
line(a,A,A+(2,0),GREY,.7,'--')
a.add_patch(Arc(A,2.1,2.1,theta1=-20,theta2=8,color=RED,lw=1))
text(a,A+(1.35,-.14),r'$\alpha=28^\circ$',c=RED,size=8)
a.add_patch(Arc(A,3.55,3.55,theta1=-20,theta2=0,color=GREY,lw=.8))
text(a,A+(1.95,-.45),r'$20^\circ$',size=8)
dim(a,A,B,'170 mm',tuple(n*.98),tuple(n*.18))
dim(a,B,C,'80 mm',tuple(n*.98),tuple(n*.18))
text(a,(7.2,4.5),'3.1   Pedal ABC — pin at B',size=10)
save(f,STAT/'2026-09-30-原题-踏板.svg')

# Problem 3.3: wall-mounted bent bracket with original x/y/z geometry.
f,a=canvas()
# affine projection: x right/down; y up; z left/down
O=np.array([4.5,2.0])
ex=np.array([.058,-.011]);ey=np.array([0,.032]);ez=np.array([-.038,-.024])
P=lambda x,y,z:O+x*ex+y*ey+z*ez
A=P(0,-50,0);B=P(0,0,0);D=P(0,25,0);C=P(60,25,0)
wall=[P(0,-62,-18),P(0,-62,36),P(0,72,36),P(0,72,-18)]
a.add_patch(Polygon(wall,facecolor='#e9e2d1',edgecolor='#c3b89a',lw=.8,zorder=0))
for zz in [8,18,28]:
    line(a,P(0,-62,zz),P(0,72,zz),'#d3c8af',.6,z=1)
line(a,A,D,BLUE,12);line(a,D,C,BLUE,12)
line(a,A,D,PALE,10);line(a,D,C,PALE,10)
for p in [A,B,C]:a.add_patch(Circle(p,.09,facecolor='white',edgecolor=BLUE,zorder=7))
for p,n,off in [(A,'A',(.24,-.05)),(B,'B',(.24,.03)),(C,'C',(-.18,-.35))]:text(a,p+off,n)
for end,label,off in [(P(95,0,0),'x',(.2,0)),(P(0,82,0),'y',(.1,.1)),(P(0,0,67),'z',(-.15,-.15))]:
    arrow(a,O,end,GREY,.8,scale=7);text(a,end+off,label,size=8)
# force points towards -y,+z: draw tail at C-F
fv=(-math.cos(math.pi/6)*ey+math.sin(math.pi/6)*ez)*40
tail=C-fv;arrow(a,tail,C);text(a,tail+(.6,.15),'200 N',c=RED)
line(a,C,C+ey*52,GREY,.7,'--');line(a,C,C-ez*36,GREY,.7,'--')
text(a,C+(.2,.8),r'$30^\circ$',size=8);text(a,C+(1.08,.35),r'$60^\circ$',size=8)
dim(a,D,C,'60 mm',(0,.5),(0,.19))
dim(a,A,B,'50 mm',(-1.9,0),(-.45,0))
dim(a,B,D,'25 mm',(-1.9,0),(-.45,0))
text(a,(9.5,4.7),'3.3   Bracket ABC',size=10)
text(a,(9.6,.45),'Dimensions in mm',size=8,c=GREY)
save(f,STAT/'2026-09-30-原题-支架.svg')

# Perspective trees and anchors with the actual ground dimensions.
f,a=canvas()
O=np.array([5.8,1.2]);ex=np.array([.70,-.20]);ez=np.array([-.48,-.28]);ey=np.array([0,.43])
P=lambda x,y,z:O+x*ex+y*ey+z*ez
B=P(0,7,0);A=P(-.75,0,6);C=P(4.25,0,1)
a.add_patch(Polygon([P(-1.2,0,-.6),P(5,0,-.6),P(5,0,7),P(-1.2,0,7)],facecolor='#f0eee6',edgecolor='none',zorder=0))
trunk=[O+(-.45,-.02),O+(-.19,.5),B+(-.13,.42),B+(.13,.42),O+(.2,.45),O+(.48,-.05)]
a.add_patch(Polygon(trunk,facecolor='#b6a071',edgecolor='#897549',lw=1,zorder=3))
for dx in [-.065,.05]:line(a,O+(dx,.25),B+(dx,.27),'#887347',.7,z=4)
for p in [A,C]:
    line(a,B,p,BLUE,1.7,z=5);line(a,p+(-.14,-.05),p+(.14,.05),GREY,3,z=6)
for p,n,off in [(O,'O',(.3,.08)),(B,'B',(-.28,.05)),(A,'A',(-.3,.02)),(C,'C',(.27,-.04))]:dot(a,p);text(a,p+off,n)
for endpoint,label in [(P(6,0,0),'x'),(P(0,0,8),'z'),(P(0,8.2,0),'y')]:
    arrow(a,O,endpoint,GREY,.8,scale=7)
    text(a,endpoint+((-.4,-.10) if label=='z' else (.12,.08)),label,size=8)
dim(a,O,B,'7 m',(1.8,.15),(.3,0))
dim(a,P(0,0,0),P(4.25,0,0),'4.25 m',(0,.25),(0,.2))
dim(a,P(4.25,0,0),C,'1 m',(.6,-.1),(.3,0))
dim(a,P(0,0,0),P(0,0,6),'6 m',(-.9,.15),(-.15,.2))
dim(a,P(0,0,6),A,'0.75 m',(-.1,-.35),(0,-.2))
text(a,(10.6,3.65),'3.4   Tree and two cables',size=9)
text(a,(9.65,2.95),r'$T_{AB}=555\ \mathrm{N}$',c=BLUE)
text(a,(9.65,2.45),r'$T_{BC}=660\ \mathrm{N}$',c=BLUE)
text(a,(9.65,1.7),'Forces on tree: B to A,\nB to C',size=8)
a.set_ylim(-1.55,5.1);a.set_xlim(-1.3,14.6)
save(f,STAT/'2026-09-30-原题-树木.svg')

# Problem 3.5: retain the net, all three guy wires and original ground offsets.
f,a=canvas()
O=np.array([4.1,1.5]);ex=np.array([.86,-.20]);ez=np.array([-.55,-.48]);ey=np.array([0,1.12])
P=lambda x,y,z:O+x*ex+y*ey+z*ez
A=P(0,2.4,0);B=P(-1.95,0,.6);C=P(0,0,1.8);D=P(1.2,0,.3)
far=np.array([6.1,.4])
a.add_patch(Polygon([P(-2.5,0,-.8),P(1.8,0,-.8)+far,P(2,0,2.5)+far,P(-2.5,0,2.5)],facecolor='#f4f1e8',edgecolor='none',zorder=0))
line(a,O,A,BLUE,3);line(a,O+far,A+far,BLUE,3)
netlow=A+np.array([0,-1.2])
a.add_patch(Polygon([A,A+far,netlow+far,netlow],facecolor='#eef2f3',edgecolor=GREY,lw=.7,zorder=1))
for t in np.linspace(0,1,25):line(a,A+t*far,netlow+t*far,GREY,.4,z=2)
for t in np.linspace(0,1,7):line(a,A+(netlow-A)*t,A+far+(netlow-A)*t,GREY,.4,z=2)
line(a,A,A+far,'#ce8e26',1.6,z=3)
for p in [B,C,D]:
    line(a,A,p,BLUE,1.4,z=5);line(a,p+(-.08,0),p+(.08,0),GREY,3,z=6);dot(a,p)
for p,n,off in [(O,'O',(.15,.02)),(A,'A',(-.23,.05)),(B,'B',(-.22,0)),(C,'C',(.18,-.22)),(D,'D',(.18,-.12))]:text(a,p+off,n)
for end,n in [(P(2.3,0,0),'x'),(P(0,0,2.65),'z'),(P(0,2.9,0),'y')]:
    arrow(a,O,end,GREY,.7,scale=6);text(a,end+(.1,.05),n,size=8)
dim(a,O,A,'2.4 m',(-2.4,.08),(-.35,0))
dim(a,P(-1.95,0,0),P(0,0,0),'1.95 m',(0,-.42),(0,-.16))
dim(a,P(-1.95,0,0),B,'0.6 m',(-.4,.1),(-.32,.05))
dim(a,O,P(1.2,0,0),'1.2 m',(.5,-.5),(.15,-.18))
dim(a,P(1.2,0,0),D,'0.3 m',(.8,-.05),(.34,0))
dim(a,O,C,'1.8 m',(-.45,-.4),(-.9,.15))
text(a,(7.8,2.6),'3.5   Volleyball net',size=10)
text(a,(7.8,2.05),r'Find $\angle CAD$',size=10,c=BLUE)
text(a,(8.2,1.3),'All three ground anchors\nB, C and D retained',size=8)
a.set_xlim(-.5,13);a.set_ylim(-.4,5.4)
save(f,STAT/'2026-09-30-原题-球网.svg')
print('7 SVGs written; outlined text, no embedded bitmap, width 180 mm.')
