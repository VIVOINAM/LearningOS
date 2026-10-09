"""静力学与结构力学 · 10-08 内力图：六张卡图。

正号沿用课堂笔记：T′ = −q、M′ = T；T 图正上负下，弯矩画在受拉侧（正弯矩在梁轴下方）。
运行：python "tools/visual-cards/decks/057274-2026-10-08.py"（工作目录 08 插件开发）。
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve()
sys.path.insert(0, str(HERE.parents[1]))
from svgkit import *  # noqa: E402,F403

VAULT = HERE.parents[4]
OUT = VAULT / "03 知识库/图文卡/057274 静力学与结构力学/_assets/2026-10-08"


def ladder():
    cols, rows, hw = [140, 235, 330], {"q": 50, "T": 125, "M": 200}, 36
    s = ""
    # 同一种形状（同一个次数）沿斜线排开：往右一列、往上一行。
    for (c0, r0), (c1, r1) in [((0, "T"), (1, "q")), ((0, "M"), (2, "q")), ((1, "M"), (2, "T"))]:
        s += line(cols[c0], rows[r0], cols[c1], rows[r1], "hl", 7, cap="round", opacity=.14)
    for name, role in (("q", "ld"), ("T", "tv"), ("M", "mv")):
        s += var(48, rows[name] + 6, name, role, 20)
        for c in cols:
            s += baseline(c - hw, c + hw, rows[name])
    for y0, y1 in ((rows["q"] + 18, rows["T"] - 18), (rows["T"] + 18, rows["M"] - 18)):
        s += arrow(48, y0, 48, y1, "mut", 1.4, 6) + var(64, (y0 + y1) / 2 + 5, "∫", "mut", 16)
    a, b = cols[0] - hw, cols[0] + hw          # 无横向载荷（例题 1 的左半跨）
    s += plot(lambda t: 14, a, b, rows["T"], "tv") + plot(lambda t: -22 * t, a, b, rows["M"], "mv")
    a, b = cols[1] - hw, cols[1] + hw          # 均布（例题 2）
    s += plot(lambda t: -16, a, b, rows["q"], "ld") + plot(lambda t: -16 + 32 * t, a, b, rows["T"], "tv")
    s += plot(lambda t: 88 * t * (1 - t), a, b, rows["M"], "mv")
    a, b = cols[2] - hw, cols[2] + hw          # 三角形，从自由端起算（例题 3）
    s += plot(lambda t: -20 * t, a, b, rows["q"], "ld") + plot(lambda t: 20 * t * t, a, b, rows["T"], "tv")
    s += plot(lambda t: -22 * t ** 3, a, b, rows["M"], "mv")
    for r, ds in {"q": ["", "0", "1"], "T": ["0", "1", "2"], "M": ["1", "2", "3"]}.items():
        for c, d in zip(cols, ds):
            s += text(c + hw + 5, rows[r] - 14, d, "mut", 12, "start", 600)
    return s


def couple():
    s = beam(60, 340, 50) + pin(60, 54) + roller(340, 54)
    s += moment_cw(200, 50, 18) + var(200, 22, "Fb", "ld", 15)
    s += line(200, 76, 200, 232, "mut", 1, "3 4")
    s += var(30, 133, "T", "tv", 18) + baseline(60, 340, 120) + plot(lambda t: 18, 60, 340, 120, "tv")
    s += var(30, 200, "M", "mv", 18) + baseline(60, 340, 195)
    s += poly([(60, 195), (200, 165), (200, 195)], "vc-mv-a", w=0) + poly([(60, 195), (200, 165)], "vc-mv", False, 2.2)
    s += poly([(200, 195), (200, 225), (340, 195)], "vc-mv-a", w=0) + poly([(200, 225), (340, 195)], "vc-mv", False, 2.2)
    s += line(200, 165, 200, 225, "hl", 3) + var(192, 214, "Fb", "hl", 15, "end")
    return s


def uniform():
    s = dist_load(60, 340, lambda x: 22, 45, 28) + beam(60, 340, 50) + pin(60, 54) + roller(340, 54)
    s += var(352, 30, "q", "ld", 16, "start")
    s += var(30, 133, "T", "tv", 18) + baseline(60, 340, 125) + plot(lambda t: -22 + 44 * t, 60, 340, 125, "tv")
    s += var(30, 200, "M", "mv", 18) + baseline(60, 340, 180) + plot(lambda t: 160 * t * (1 - t), 60, 340, 180, "mv")
    s += line(200, 125, 200, 220, "hl", 1.6, "4 4") + dot(200, 125) + dot(200, 220)
    s += var(212, 236, "Fb/8", "hl", 14, "start") + var(212, 118, "0", "hl", 14, "start")
    return s


def cut():
    xs = 180   # 切口 S；整梁合力 F 在 b/2 = 200，落在切口右边
    s = dist_load(60, xs, lambda x: 26, 50, 20)
    s += line(xs, 26, 340, 26, "mut", 1.4)
    for x in range(xs + 20, 341, 20):
        s += arrow(x, 26, x, 50, "mut", 1.2, 6)
    s += beam(60, xs, 56) + beam(xs, 340, 56, "mut") + pin(60, 60) + roller(340, 60, "mut")
    s += line(xs, 12, xs, 98, "hl", 2, "5 4") + var(xs + 8, 96, "S", "hl", 14, "start")
    s += beam(60, xs, 200) + line(xs, 186, xs, 214, "hl", 2)
    s += arrow(120, 128, 120, 194, "ld", 3.2, 11) + var(130, 150, "qx", "ld", 17, "start")
    s += arrow(200, 128, 200, 194, "mut", 2, 9, "5 4") + var(220, 138, "F", "mut", 17, "start")
    s += cross(200, 164)
    s += line(120, 224, xs, 224, "hl", 1.4) + line(120, 218, 120, 230, "hl", 1.4) + line(xs, 218, xs, 230, "hl", 1.4)
    s += var(150, 241, "x/2", "hl", 13)
    return s


def triangle():
    L, R = 60, 320
    top = lambda x: 104 - 66 * (x - L) / (R - L)
    s = poly([(L, 104), (R, 104), (R, 38)], "vc-ld-a", w=0) + dist_load(L, R, top, 104, 20, fill=False)
    s += beam(L, R, 110) + wall(R + 2, 86, 136)
    xc = L + 2 * (R - L) / 3
    s += dot(xc, 104 - 66 / 3) + line(xc, 88, xc, 140, "hl", 1.4, "4 4")
    s += beam(L, R, 196) + wall(R + 2, 172, 220)
    s += arrow(xc, 142, xc, 190, "ld", 3.2, 11) + var(xc - 10, 164, "F/2", "ld", 16, "end")
    s += line(L, 226, xc, 226, "mut", 1.2) + line(xc, 226, R, 226, "hl", 3)
    for x in (L, xc, R):
        s += line(x, 220, x, 232, "mut", 1.2)
    s += var((L + xc) / 2, 243, "2b/3", "mut", 13) + var((xc + R) / 2, 243, "b/3", "hl", 15)
    s += var(48, 114, "A", "mut", 13) + var(354, 114, "B", "mut", 13)
    return s


def ends():
    s = ""
    names = ["自由端", "铰 · 滚支", "固定端"]
    zero = [(True, True), (False, True), (False, False)]   # (T 为零, M 为零)
    for i, cx in enumerate([70, 200, 330]):
        s += beam(cx - 50, cx, 58)
        if i == 1:
            s += pin(cx, 62)
        if i == 2:
            s += wall(cx + 2, 34, 84)
        tz, mz = zero[i]
        tc, mc = ("mut" if tz else "rx"), ("mut" if mz else "rx")
        s += arrow(cx - 20, 168, cx - 20, 122, tc, 2.4, 9) + var(cx - 38, 150, "T", tc, 15, "end")
        s += moment_cw(cx + 22, 146, 15, mc, 2.4, 210, -30) + var(cx + 22, 182, "M", mc, 15)
        if tz:
            s += strike(cx - 20, 145)
        if mz:
            s += strike(cx + 22, 145)
        s += text(cx, 216, names[i], "ink", 14)
    return s


CONV = "正号同 10-08 课堂笔记：T 图正上负下，弯矩画在受拉侧（正弯矩在梁轴下方）。"
FIGS = [
    ("01-次数阶梯", ladder, 240, "三种载荷下 q、T、M 的形状与次数"),
    ("02-集中力偶", couple, 240, "跨中顺时针力偶：剪力恒定，弯矩在 C 跳变 Fb"),
    ("03-弯矩极值", uniform, 245, "满跨均布：剪力过零处弯矩最大 Fb/8"),
    ("04-截段载荷", cut, 248, "截段只算截段上的载荷 qx，不是整梁合力 F"),
    ("05-三角形载荷", triangle, 250, "三角形载荷合力 F/2，过形心，距大端 b/3"),
    ("06-端点条件", ends, 240, "自由端、铰滚支、固定端处 T、M 是否为零"),
]

if __name__ == "__main__":
    for name, fn, h, title in FIGS:
        print(save(OUT / f"{name}.svg", fn(), h, title, CONV).relative_to(VAULT))
