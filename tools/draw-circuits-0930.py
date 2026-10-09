from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Circle, Rectangle

plt.rcParams.update({'svg.fonttype': 'path', 'font.family': 'DejaVu Sans', 'font.size': 11})
OUT = Path(__file__).resolve().parents[2] / '03 知识库/我的课程/2026-27/课堂笔记/086552 电工学/assets/2026-09-30'
OUT.mkdir(parents=True, exist_ok=True)
INK, BLUE, RED = '#263238', '#087f8c', '#bd3545'

def wire(ax, x, y):
    ax.plot(x, y, color=INK, lw=1.6)

def resistor(ax, x, y, label, horizontal=False):
    if horizontal:
        wire(ax, [x-0.65, x-0.36], [y, y]); wire(ax, [x+0.36, x+0.65], [y, y])
        ax.add_patch(Rectangle((x-0.36, y-0.12), 0.72, 0.24, fill=False, ec=BLUE, lw=1.7))
        ax.text(x, y+0.23, label, ha='center', color=BLUE)
    else:
        wire(ax, [x, x], [y-0.65, y-0.36]); wire(ax, [x, x], [y+0.36, y+0.65])
        ax.add_patch(Rectangle((x-0.12, y-0.36), 0.24, 0.72, fill=False, ec=BLUE, lw=1.7))
        offset, align = (0.23, 'left') if x == 6 else (-0.23, 'right')
        ax.text(x+offset, y, label, ha=align, va='center', color=BLUE, fontsize=10)

def source(ax, x, y, label, current=False, off=False):
    if off:
        if current:
            wire(ax, [x,x], [y-0.65,y-0.18]); wire(ax,[x,x],[y+0.18,y+0.65])
            ax.plot([x,x],[y-0.18,y+0.18],'o',mfc='white',mec=INK,ms=4)
        else:
            wire(ax,[x,x],[y-0.65,y+0.65])
    else:
        wire(ax,[x,x],[y-0.65,y-0.3]); wire(ax,[x,x],[y+0.3,y+0.65])
        ax.add_patch(Circle((x,y),0.3,fill=False,ec=RED,lw=1.6))
        if current:
            ax.annotate('',(x,y+0.22),(x,y-0.22),arrowprops={'arrowstyle':'->','color':RED,'lw':1.6})
        else:
            ax.text(x,y+0.1,'+',ha='center',va='center',color=RED)
            ax.text(x,y-0.14,'−',ha='center',va='center',color=RED)
    ax.text(x-0.22,y+0.4,label,ha='right',color=RED,fontsize=10)

def circuit(ax, voltage=True, current=True, load=True):
    wire(ax,[0,0,0.85],[1.95,2.6,2.6]); resistor(ax,1.5,2.6,r'$R_1=2\,\Omega$',True)
    wire(ax,[2.15,6],[2.6,2.6]); wire(ax,[0,6],[0,0]); wire(ax,[0,0],[0,0.65])
    source(ax,0,1.3,'12 V' if voltage else '0 V',off=not voltage)
    for x in [3,4.5]:
        wire(ax,[x,x],[0,0.65]); wire(ax,[x,x],[1.95,2.6])
    resistor(ax,3,1.3,r'$R_2=6\,\Omega$')
    source(ax,4.5,1.3,'2 A' if current else '0 A',current=True,off=not current)
    if load:
        wire(ax,[6,6],[0,0.65]); wire(ax,[6,6],[1.95,2.6]); resistor(ax,6,1.3,r'$R_L=3\,\Omega$')
    ax.plot([3,4.5,6,6],[2.6,2.6,2.6,0],'o',color=INK,ms=3)
    ax.text(6.14,2.7,'a (+)',color=INK); ax.text(6.14,-0.1,'b (0 V)',color=INK)
    ax.text(0.08,2.76,'c',color=INK)
    ax.set(xlim=(-0.9,7.5),ylim=(-0.35,3.3)); ax.set_aspect('equal'); ax.axis('off')

def save(fig, name):
    fig.savefig(OUT/name,format='svg',bbox_inches='tight',pad_inches=0.025)
    plt.close(fig)

fig,ax=plt.subplots(figsize=(180/25.4,72/25.4)); circuit(ax)
save(fig,'01-node-circuit.svg')
fig,axes=plt.subplots(1,2,figsize=(180/25.4,38/25.4))
for ax,v,i,title in [(axes[0],True,False,'(a) Voltage source only'),(axes[1],False,True,'(b) Current source only')]:
    circuit(ax,v,i); ax.set_title(title,fontsize=10,pad=1)
fig.subplots_adjust(wspace=0.08)
save(fig,'02-superposition.svg')
fig,axes=plt.subplots(1,2,figsize=(180/25.4,48/25.4))
circuit(axes[0],load=False); axes[0].set_title('(a) Open port: RL removed',fontsize=10)
ax=axes[1]
wire(ax,[0,0,0.85],[1.95,2.6,2.6]); resistor(ax,1.5,2.6,r'$R_{th}=1.5\,\Omega$',True)
wire(ax,[2.15,3],[2.6,2.6]); wire(ax,[0,3],[0,0]); wire(ax,[0,0],[0,0.65])
source(ax,0,1.3,'12 V'); resistor(ax,3,1.3,r'$R_L$')
wire(ax,[3,3],[0,0.65]); wire(ax,[3,3],[1.95,2.6])
ax.text(3.15,2.7,'a (+)'); ax.text(3.15,-0.1,'b')
ax.set(xlim=(-1.1,4.6),ylim=(-0.35,3.3)); ax.set_aspect('equal'); ax.axis('off')
ax.set_title('(b) Thevenin equivalent',fontsize=10)
fig.subplots_adjust(wspace=0.14)
save(fig,'03-thevenin.svg')
