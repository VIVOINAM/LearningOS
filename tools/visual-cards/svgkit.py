"""图文卡画图工具包。

一张卡图 = 400 宽的 viewBox，高 220–260。颜色不写死，写成 vc-* 类名：
工作台图文卡页把 SVG 内联进来、按深浅主题给这些类上色；文件里自带的 <style>
只给「在 Obsidian 里直接打开这张图」时用（内联时会被去掉）。

颜色角色（同一门课里固定，不要临时换）：
  ink  构件、梁、支座            mut  基线、辅助线、被否定的东西
  ld   已知外加载荷（蓝）        rx   约束反力 / 切口内力（红）
  tv   剪力 T 图（青）           mv   弯矩 M 图（紫）
  hl   要看的那一处：跳变、极值、关键尺寸（橙），一张图一两处
  bad  打叉（红）

每个角色有五种用法：vc-R 描边、vc-R-f 实心填充、vc-R-a 淡填充（面积）、
vc-R-o 描边 + 纸色填充（空心支座）、vc-R-t 文字。vc-math 是斜体衬线（变量）。

用法见 decks/ 下的卡组脚本：每张图一个函数，返回 body 字符串，最后 save()。
"""
import math
from pathlib import Path

W = 400
ROLES = ("ink", "mut", "ld", "rx", "tv", "mv", "hl", "bad")
LIGHT = dict(ink="#1f2937", mut="#9aa1ab", ld="#2563eb", rx="#dc2626", tv="#0f9488", mv="#7c3aed", hl="#ea580c", bad="#dc2626", paper="#ffffff")
DARK = dict(ink="#e5e7eb", mut="#6b7280", ld="#60a5fa", rx="#f87171", tv="#2dd4bf", mv="#a78bfa", hl="#fb923c", bad="#f87171", paper="#222428")


def _css(c):
    rules = []
    for r in ROLES:
        rules += [f".vc-{r}{{stroke:{c[r]};fill:none}}", f".vc-{r}-f{{fill:{c[r]};stroke:none}}",
                  f".vc-{r}-a{{fill:{c[r]};fill-opacity:.15;stroke:none}}", f".vc-{r}-o{{stroke:{c[r]};fill:{c['paper']}}}",
                  f".vc-{r}-t{{fill:{c[r]};stroke:none}}"]
    return "".join(rules)


STYLE = ("text{font-family:system-ui,'Microsoft YaHei UI','PingFang SC',sans-serif}"
         ".vc-math{font-family:'Cambria Math','Times New Roman',serif;font-style:italic}"
         + _css(LIGHT) + "@media (prefers-color-scheme:dark){" + _css(DARK) + "}")


def f(v):
    return f"{v:.1f}".rstrip("0").rstrip(".")


# ---------- 线与箭头 ----------
def line(x1, y1, x2, y2, role="ink", w=2, dash=None, cap=None, opacity=None):
    extra = (f' stroke-dasharray="{dash}"' if dash else "") + (f' stroke-linecap="{cap}"' if cap else "") + (f' opacity="{opacity}"' if opacity else "")
    return f'<line class="vc-{role}" x1="{f(x1)}" y1="{f(y1)}" x2="{f(x2)}" y2="{f(y2)}" stroke-width="{w}"{extra}/>'


def head(x, y, ux, uy, role, size=8):
    """箭头尖在 (x, y)，指向 (ux, uy)。"""
    n = math.hypot(ux, uy)
    ux, uy = ux / n, uy / n
    px, py = -uy, ux
    bx, by = x - ux * size, y - uy * size
    pts = [(x, y), (bx + px * size * .45, by + py * size * .45), (bx - px * size * .45, by - py * size * .45)]
    return f'<polygon class="vc-{role}-f" points="{_pts(pts)}"/>'


def arrow(x1, y1, x2, y2, role="ld", w=2, size=8, dash=None):
    n = math.hypot(x2 - x1, y2 - y1)
    ux, uy = (x2 - x1) / n, (y2 - y1) / n
    return line(x1, y1, x2 - ux * size * .6, y2 - uy * size * .6, role, w, dash) + head(x2, y2, ux, uy, role, size)


def moment_cw(cx, cy, r, role="ld", w=2, a0=200, a1=-20):
    """顺时针力偶：数学角从 a0 减到 a1，箭头在终点。逆时针用 moment_ccw。"""
    return _arc(cx, cy, r, role, w, a0, a1, cw=True)


def moment_ccw(cx, cy, r, role="ld", w=2, a0=-20, a1=200):
    return _arc(cx, cy, r, role, w, a0, a1, cw=False)


def _arc(cx, cy, r, role, w, a0, a1, cw):
    p0 = (cx + r * math.cos(math.radians(a0)), cy - r * math.sin(math.radians(a0)))
    p1 = (cx + r * math.cos(math.radians(a1)), cy - r * math.sin(math.radians(a1)))
    large = 1 if abs(a0 - a1) > 180 else 0
    d = f"M{f(p0[0])},{f(p0[1])} A{r},{r} 0 {large} {1 if cw else 0} {f(p1[0])},{f(p1[1])}"
    t = math.radians(a1)
    ux, uy = (math.sin(t), math.cos(t)) if cw else (-math.sin(t), -math.cos(t))
    return f'<path class="vc-{role}" d="{d}" stroke-width="{w}"/>' + head(p1[0], p1[1], ux, uy, role, 8)


# ---------- 文字 ----------
def text(x, y, s, role="ink", size=14, anchor="middle", weight=None):
    wt = f' font-weight="{weight}"' if weight else ""
    return f'<text class="vc-{role}-t" x="{f(x)}" y="{f(y)}" font-size="{size}" text-anchor="{anchor}"{wt}>{s}</text>'


def var(x, y, s, role="ink", size=15, anchor="middle"):
    """变量、公式片段：斜体衬线。"""
    return f'<text class="vc-{role}-t vc-math" x="{f(x)}" y="{f(y)}" font-size="{size}" text-anchor="{anchor}">{s}</text>'


# ---------- 形状 ----------
def _pts(pts):
    return " ".join(f"{f(a)},{f(b)}" for a, b in pts)


def poly(pts, cls, closed=True, w=2):
    tag = "polygon" if closed else "polyline"
    stroke = f' stroke-width="{w}"' if w else ""
    fill = "" if closed else ' fill="none"'
    return f'<{tag} class="{cls}" points="{_pts(pts)}"{stroke}{fill}/>'


def dot(x, y, role="hl", r=5):
    return f'<circle class="vc-{role}-f" cx="{f(x)}" cy="{f(y)}" r="{r}"/>'


def cross(x, y, role="bad", s=14, w=3):
    return line(x - s, y - s, x + s, y + s, role, w, cap="round") + line(x + s, y - s, x - s, y + s, role, w, cap="round")


def strike(x, y, role="hl", s=16, w=2.6):
    """「这一项为零」的斜杠。"""
    return line(x - s, y + s * 1.06, x + s, y - s * 1.06, role, w, cap="round")


def dim(x0, x1, y, label, role="mut", size=13, w=1.2):
    """水平尺寸线，标签在下方。"""
    return (line(x0, y, x1, y, role, w) + line(x0, y - 6, x0, y + 6, role, w) + line(x1, y - 6, x1, y + 6, role, w)
            + var((x0 + x1) / 2, y + 17, label, role, size))


# ---------- 结构 ----------
def beam(x0, x1, y, role="ink"):
    return f'<rect class="vc-{role}-f" x="{f(x0)}" y="{f(y - 4)}" width="{f(x1 - x0)}" height="8" rx="1.5"/>'


def ground(x0, x1, y, role="ink"):
    s = line(x0, y, x1, y, role, 1.6)
    for x in range(int(x0) + 4, int(x1) + 1, 7):
        s += line(x, y, x - 6, y + 6, role, 1)
    return s


def pin(x, y, role="ink"):
    """固定铰支座，顶点在 (x, y)（梁底）。"""
    return poly([(x, y), (x - 10, y + 16), (x + 10, y + 16)], f"vc-{role}-o", w=1.8) + ground(x - 15, x + 15, y + 16, role)


def roller(x, y, role="ink"):
    s = poly([(x, y), (x - 10, y + 12), (x + 10, y + 12)], f"vc-{role}-o", w=1.8)
    for dx in (-5, 5):
        s += f'<circle class="vc-{role}-o" cx="{f(x + dx)}" cy="{f(y + 15.5)}" r="3.3" stroke-width="1.5"/>'
    return s + ground(x - 15, x + 15, y + 19, role)


def wall(x, y0, y1, side="right", role="ink"):
    """固定端：一道竖线加斜线阴影，阴影朝 side 一侧。"""
    s = line(x, y0, x, y1, role, 2.4)
    sgn = 1 if side == "right" else -1
    for y in range(int(y0) + 2, int(y1) + 1, 7):
        s += line(x, y, x + 7 * sgn, y - 6, role, 1)
    return s


def dist_load(x0, x1, top, bottom, step, role="ld", fill=True):
    """分布载荷：top(x) 是载荷图上缘，箭头向下指到 bottom。"""
    s = ""
    if fill:
        s += poly([(x0, bottom), (x0, top(x0)), (x1, top(x1)), (x1, bottom)], f"vc-{role}-a", w=0)
    s += line(x0, top(x0), x1, top(x1), role, 1.8)
    x = x0
    while x <= x1 + .1:
        if bottom - top(x) > 9:
            s += arrow(x, top(x), x, bottom, role, 1.4, 6)
        x += step
    return s


# ---------- 内力图 ----------
def baseline(x0, x1, y):
    return line(x0, y, x1, y, "mut", 1.2)


def plot(fn, x0, x1, base, role, n=60):
    """fn(t)，t∈[0,1]，返回相对基线的屏幕偏移（向下为正）。画曲线加淡填充。"""
    pts = [(x0 + (x1 - x0) * i / n, base + fn(i / n)) for i in range(n + 1)]
    return poly([(x0, base)] + pts + [(x1, base)], f"vc-{role}-a", w=0) + poly(pts, f"vc-{role}", closed=False, w=2.2)


# ---------- 输出 ----------
def save(path, body, h=240, title="", desc=""):
    """写一张卡图。title 写这张图画的是什么，desc 写图里的约定（坐标、正号）。"""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    meta = (f"<title>{title}</title>" if title else "") + (f"<desc>{desc}</desc>" if desc else "")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {h}" width="{W}" height="{h}">'
           f"{meta}<style>{STYLE}</style>{body}</svg>\n")
    path.write_text(svg, encoding="utf-8", newline="\n")
    return path
