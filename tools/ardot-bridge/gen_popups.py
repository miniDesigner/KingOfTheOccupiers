# -*- coding: utf-8 -*-
"""生成「弹窗移入对应界面」所需的 batch_edit 操作文件。

规则：
- 逻辑画布 430x932，目标 3x DPR = 1290x2796，所有几何 x3。
- 图片素材一律按原始像素 1:1 放置（不缩放）。
- 弹窗态 = 界面底图副本 + 遮罩 + 弹窗内容，作为界面容器的子节点横向并排。
"""
import json, os

BASE = r"E:/GitRep/KingOfTheOccupiers/.playwright-cli/artcap"
OUT = os.path.join(BASE, "_popup_ops")
os.makedirs(OUT, exist_ok=True)

S = 3
FONT_B = {"family": "Noto Sans SC", "style": "Bold"}
FONT_R = {"family": "Noto Sans SC", "style": "Regular"}

# ---- 素材哈希（原始像素 1:1） ----
H_SYN_MELEE = "9ae6cec450004c4fdf5b660f84ec9ac1e586dde8"   # 132x132
H_COIN = "1e6a3597de0d59d8aa042d8d05b72cdc534f156f"        # 90x90
H_GEM = "d0ea68de936e477917a623349eb0fa21a07eb049"         # 90x90
H_DUST = "d292535a9987a3b4c11180a4db420763a28cc2c5"        # 90x90
H_NAV_GACHA = "47d7c7e1b17b544d993fb275ae88bea5d1b7ec7b"   # 132x132
UNIT_ART = {
    "swordsman": "e875c033991d147b846e6b48c8d2eabec2d7286b",
    "archer": "d942a6f11201975a1bc6b40d5fec8cfc8f4cbb33",
    "knight": "026f6b7a375292c60b989b1968cdd9a433e68fbe",
    "berserker": "c29c96ed99fb0138f901bf5a9ec3990d9424fe0c",
    "crossbowman": "4587bab808d4ef1571a592fedf7f8720bf06dd65",
    "paladin": "630c0591d534e1dc89b47fcde079a98bb33da454",
}

# ---- 颜色 ----
GOLD = {"r": 1, "g": 0.82, "b": 0.25}
CLOUD = {"r": 0.918, "g": 0.973, "b": 1}
GREEN = {"r": 0.431, "g": 0.906, "b": 0.659}
RED = {"r": 0.973, "g": 0.443, "b": 0.259}
MELEE = {"r": 0.937, "g": 0.267, "b": 0.267}
ORANGE = {"r": 0.976, "g": 0.541, "b": 0.259}
PURPLE = {"r": 0.659, "g": 0.333, "b": 0.969}
DARK = {"r": 0.039, "g": 0.078, "b": 0.157}
INK = {"r": 0.024, "g": 0.055, "b": 0.118}


def solid(c, op=1.0):
    return {"type": "SOLID", "color": c, "opacity": op, "visible": True, "blendMode": "NORMAL"}


def lin(c1, c2, a1=0.985, a2=0.99):
    return {
        "type": "GRADIENT_LINEAR", "visible": True, "blendMode": "NORMAL", "opacity": 1,
        "gradientTransform": [[0, 1, 0], [-1, 0, 1]],
        "gradientStops": [
            {"color": dict(c1, a=a1), "position": 0},
            {"color": dict(c2, a=a2), "position": 1},
        ],
    }


def radial(c, a0=0.4, a1=0.14):
    return {
        "type": "GRADIENT_RADIAL", "visible": True, "blendMode": "NORMAL", "opacity": 1,
        "gradientTransform": [[1, 0, 0], [0, 1, 0]],
        "gradientStops": [
            {"color": dict(c, a=a0), "position": 0},
            {"color": dict(c, a=a1), "position": 0.6},
            {"color": dict(c, a=0), "position": 1},
        ],
    }


def image(h):
    return {
        "type": "IMAGE", "opacity": 1, "visible": True, "blendMode": "NORMAL", "rotation": 0,
        "scaleMode": "FIT", "imageHash": h, "imageTransform": [[1, 0, 0], [0, 1, 0]], "scalingFactor": 1,
    }


def J(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"))


class Ops:
    def __init__(self):
        self.lines = []
        self.n = 0

    def bind(self):
        self.n += 1
        return "n%d" % self.n

    def _p(self, parent):
        """父节点：节点 ID 需加引号，绑定名不加。"""
        return parent if parent.startswith("n") and parent[1:].isdigit() else '"%s"' % parent

    def I(self, parent, node):
        b = self.bind()
        self.lines.append('%s=I(%s,%s)' % (b, self._p(parent), J(node)))
        return b

    def C(self, src, parent, extra):
        b = self.bind()
        self.lines.append('%s=C("%s",%s,%s)' % (b, src, self._p(parent), J(extra)))
        return b

    def raw(self, line):
        self.lines.append(line)

    def text(self, parent, name, content, x, y, w, h, size, color, bold=True,
             align="LEFT", valign="TOP", op=1.0):
        return self.I(parent, {
            "type": "text", "name": name, "content": content,
            "x": x, "y": y, "width": w, "height": h, "fontSize": size,
            "fontName": FONT_B if bold else FONT_R,
            "fills": [solid(color, op)],
            "textAlignHorizontal": align, "textAlignVertical": valign,
        })

    def rect(self, parent, name, x, y, w, h, fills=None, r=0, strokes=None, sw=1, op=1.0):
        node = {"type": "rectangle", "name": name, "x": x, "y": y, "width": w, "height": h}
        if r:
            node["cornerRadius"] = r
        node["fills"] = fills if fills is not None else [solid({"r": 0, "g": 0, "b": 0}, op)]
        if strokes:
            node["strokes"] = strokes
            node["strokeWeight"] = sw
        return self.I(parent, node)

    def img(self, parent, name, x, y, w, h, hsh):
        return self.I(parent, {
            "type": "rectangle", "name": name, "x": x, "y": y, "width": w, "height": h,
            "fills": [image(hsh)],
        })

    def dump(self, fn):
        p = os.path.join(OUT, fn)
        with open(p, "w", encoding="utf-8") as f:
            f.write("\n".join(self.lines))
        print(fn, len(self.lines), "ops")
        return p


def close_btn(o, parent, x, y, size=78):
    o.rect(parent, "关闭按钮底", x, y, size, size, [solid(DARK, 0.9)], r=size // 2)
    o.text(parent, "关闭符号", "×", x, y, size, size, int(size * 0.69), CLOUD, bold=False,
           align="CENTER", valign="CENTER")


def base_group(o, page, host, name, y):
    """在页面级创建弹窗态容器，并复制界面底图。"""
    g = o.I(page, {"type": "frame", "name": name, "x": 0, "y": y,
                   "width": 1290, "height": 2796, "clipsContent": False})
    o.C(host, g, {"x": 0, "y": 0, "width": 1290, "height": 2796, "name": "界面底图"})
    return g


def mask(o, parent):
    o.rect(parent, "弹窗遮罩", 0, 0, 1290, 2796, [solid({"r": 0, "g": 0, "b": 0}, 0.6)])


# =====================================================================
# 布阵 · 羁绊详情（warriors_will / 近战）
# =====================================================================
def deploy_synergy():
    o = Ops()
    # 先把已移入布阵界面的「兵种详情」弹窗态临时移回页面级，保证底图副本干净
    o.raw('M("14:10","14:2")')
    g = base_group(o, "14:2", "8:349", "弹窗态 · 羁绊详情", 3000)
    mask(o, g)
    px, py, pw, ph = 150, 678, 990, 1440
    o.rect(g, "羁绊面板", px, py, pw, ph,
           [lin({"r": 0.13, "g": 0.2, "b": 0.33}, {"r": 0.05, "g": 0.1, "b": 0.19})],
           r=54, strokes=[solid(MELEE)], sw=3)
    close_btn(o, g, 1032, 708)
    # 主视觉光晕 + 图标（原始像素 132x132）
    o.rect(g, "主视觉光晕", 309, 612, 672, 672, [radial(MELEE, 0.4, 0.14)])
    o.img(g, "羁绊图标", 579, 882, 132, 132, H_SYN_MELEE)
    # 信息条
    o.rect(g, "信息条", 186, 1086, 918, 132, [solid(DARK)], r=30,
           strokes=[solid(MELEE, 0.58)], sw=4)
    o.text(g, "羁绊名称", "勇士意志", 186, 1131, 918, 54, 45, CLOUD, align="CENTER")
    o.text(g, "羁绊等级", "Lv.3/6 · 3 个上阵", 186, 1182, 918, 45, 33, GOLD, align="CENTER")
    # 内容
    o.text(g, "如何激活", "如何激活", 204, 1272, 900, 48, 36, MELEE)
    o.text(g, "激活说明", "上阵「近战」风格兵种，每 1 个提升 1 级（最高 Lv.6）",
           222, 1326, 900, 42, 33, CLOUD, bold=False, op=0.86)
    o.text(g, "当前状态", "当前上阵 3 个 → Lv.3", 222, 1374, 900, 42, 33, GREEN)
    o.text(g, "贡献兵种", "贡献兵种: ⚔剑士 ⚔骑士 ⚔狂战士", 222, 1422, 900, 36, 30,
           CLOUD, bold=False, op=0.6)
    o.text(g, "等级效果", "等级效果", 204, 1488, 900, 48, 36, MELEE)
    effects = ["攻击力 +5%", "攻击力 +10%", "攻击力 +15%", "攻击力 +20%", "攻击力 +25%", "攻击力 +30%"]
    y = 1542
    for i, eff in enumerate(effects):
        lv = i + 1
        if lv == 3:
            col, op = GOLD, 1.0
        elif lv < 3:
            col, op = GREEN, 1.0
        else:
            col, op = CLOUD, 0.46
        o.text(g, "等级%d" % lv, "Lv.%d" % lv, 222, y, 120, 36, 30, col, op=op)
        o.text(g, "效果%d" % lv, eff, 354, y, 700, 36, 30, col, bold=False, op=op)
        y += 45
    o.text(g, "底部提示", "羁绊由上阵兵种自动派生，无需手动选择；等级 = 上阵的该风格兵种数量",
           px, 2076, pw, 36, 27, CLOUD, bold=False, align="CENTER", op=0.5)
    return o.dump("d1_synergy.txt")


# =====================================================================
# 布阵 · 建筑详情（箭塔 Lv.1 → Lv.2）
# =====================================================================
def deploy_building():
    o = Ops()
    g = base_group(o, "14:2", "8:349", "弹窗态 · 建筑详情", 5900)
    mask(o, g)
    px, py, pw, ph = 135, 705, 1020, 1290
    o.rect(g, "建筑面板", px, py, pw, ph,
           [lin({"r": 0.227, "g": 0.196, "b": 0.337}, {"r": 0.086, "g": 0.078, "b": 0.173})],
           r=54, strokes=[solid(ORANGE, 0.92)], sw=3)
    close_btn(o, g, 1047, 735)
    o.rect(g, "主视觉光晕", 327, 639, 636, 636, [radial(GOLD, 0.38, 0.13)])
    o.I(g, {"type": "frame", "name": "建筑图标", "x": 531, "y": 843, "width": 228, "height": 228,
            "svg": "<svg width=\"228\" height=\"228\" viewBox=\"0 0 228 228\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\">"
                   "<path d=\"M38 196V96h20V64h24v32h16V48h32v48h16V64h24v32h20v100H38z\" fill=\"#FFD140\"/>"
                   "<rect x=\"98\" y=\"138\" width=\"32\" height=\"58\" rx=\"16\" fill=\"#0A1428\"/></svg>"})
    o.rect(g, "信息条", 171, 1095, 948, 132, [solid(DARK)], r=30,
           strokes=[solid(ORANGE, 0.58)], sw=4)
    o.text(g, "建筑名称", "箭塔", 171, 1140, 948, 54, 45, CLOUD, align="CENTER")
    o.text(g, "建筑等级", "Lv.1/3", 171, 1191, 948, 45, 33, GOLD, align="CENTER")
    o.text(g, "当前效果标题", "当前效果 (Lv.1)", 189, 1275, 900, 42, 33, GOLD)
    o.text(g, "当前效果1", "生命 30    攻击 4", 213, 1320, 900, 42, 33, CLOUD, bold=False, op=0.86)
    o.text(g, "当前效果2", "射程 2    攻速 1.5s    防御 5", 213, 1365, 900, 42, 33, CLOUD, bold=False, op=0.86)
    o.text(g, "升级标题", "升级至 Lv.2", 189, 1416, 900, 42, 33, GOLD)
    o.text(g, "升级对比1", "生命 30 → 45    攻击 4 → 7", 213, 1461, 900, 42, 33, CLOUD, bold=False, op=0.86)
    o.text(g, "升级对比2", "射程 2 → 2    攻速 1.5 → 1.2s", 213, 1506, 900, 42, 33, CLOUD, bold=False, op=0.86)
    o.img(g, "消耗星尘图标", 213, 1551, 90, 90, H_DUST)
    o.text(g, "消耗星尘", "星尘 120（拥有 200）✓", 315, 1575, 600, 42, 33, GREEN)
    o.img(g, "消耗金币图标", 213, 1641, 90, 90, H_COIN)
    o.text(g, "消耗金币", "金币 450（拥有 500）✓", 315, 1665, 600, 42, 33, GREEN)
    o.rect(g, "升级按钮", 375, 1851, 540, 108, [solid(GOLD)], r=30)
    o.text(g, "升级按钮字", "升 级", 375, 1851, 540, 108, 42, {"r": 0.055, "g": 0.106, "b": 0.196},
           align="CENTER", valign="CENTER")
    return o.dump("d2_building.txt")


# =====================================================================
# 布阵 · 替换目标窗口
# =====================================================================
def deploy_replace():
    o = Ops()
    g = base_group(o, "14:2", "8:349", "弹窗态 · 替换目标窗口", 8800)
    mask(o, g)
    px, py, pw, ph = 105, 717, 1080, 1362
    o.rect(g, "替换面板", px, py, pw, ph,
           [lin({"r": 0.13, "g": 0.2, "b": 0.33}, {"r": 0.06, "g": 0.12, "b": 0.21})],
           r=54, strokes=[solid(GOLD)], sw=3)
    o.text(g, "窗口标题", "选择替换目标", px, 789, pw, 60, 48, CLOUD, align="CENTER")
    o.text(g, "窗口副标题", "将「狂战士」上阵 · 点选要替换的槽位", px, 855, pw, 42, 30,
           {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False, align="CENTER", op=0.88)
    close_btn(o, g, 1065, 735, 90)
    slots = [
        ("swordsman", "剑士 Lv.1", {"r": 0.612, "g": 0.639, "b": 0.686}),
        ("knight", "骑士 Lv.1", {"r": 0.133, "g": 0.773, "b": 0.369}),
        ("berserker", "狂战士 Lv.1", {"r": 0.133, "g": 0.773, "b": 0.369}),
        ("archer", "弓箭手 Lv.1", {"r": 0.612, "g": 0.639, "b": 0.686}),
        ("crossbowman", "弩手 Lv.1", {"r": 0.231, "g": 0.51, "b": 0.965}),
        ("paladin", "圣骑士 Lv.1", {"r": 0.659, "g": 0.333, "b": 0.969}),
    ]
    cell_w, cell_h, gap = 492, 312, 24
    grid_y = 903
    for i, (uid, label, qcol) in enumerate(slots):
        col, row = i % 2, i // 2
        cx = 141 + col * (cell_w + gap)
        cy = grid_y + row * (cell_h + gap)
        o.rect(g, "槽位卡%d" % (i + 1), cx, cy, cell_w, cell_h,
               [lin({"r": 0.18, "g": 0.282, "b": 0.439}, {"r": 0.078, "g": 0.141, "b": 0.243}, 0.96, 0.97)],
               r=30, strokes=[solid(qcol)], sw=3)
        o.rect(g, "槽位序号底%d" % (i + 1), cx + 18, cy + 18, 78, 48, [solid(INK, 0.78)], r=24)
        o.text(g, "槽位序号%d" % (i + 1), "#%d" % (i + 1), cx + 18, cy + 18, 78, 48, 30, GOLD,
               align="CENTER", valign="CENTER")
        o.img(g, "槽位立绘%d" % (i + 1), cx + 159, cy + 18, 174, 216, UNIT_ART[uid])
        o.rect(g, "槽位信息条%d" % (i + 1), cx + 12, cy + 240, cell_w - 24, 60, [solid(INK, 0.88)], r=18)
        o.text(g, "槽位名称%d" % (i + 1), label, cx + 12, cy + 240, cell_w - 24, 60, 30, CLOUD,
               align="CENTER", valign="CENTER")
    o.text(g, "底部提示", "点选槽位完成替换 · 点击空白处取消", px, 2025, pw, 36, 27,
           {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False, align="CENTER", op=0.78)
    return o.dump("d3_replace.txt")


# =====================================================================
# 布阵 · 招募面板
# =====================================================================
def deploy_recruit():
    o = Ops()
    g = base_group(o, "14:2", "8:349", "弹窗态 · 招募面板", 11700)
    mask(o, g)
    px, py, pw, ph = 135, 150, 1020, 1380
    o.rect(g, "招募面板", px, py, pw, ph,
           [lin({"r": 0.078, "g": 0.149, "b": 0.267}, {"r": 0.039, "g": 0.078, "b": 0.165}, 0.98, 0.99)],
           r=54, strokes=[solid({"r": 0.494, "g": 0.667, "b": 0.863}, 0.42)], sw=3)
    o.rect(g, "顶部强调条", 189, 150, 192, 12, [solid(PURPLE)], r=6)
    o.img(g, "招募图标", 189, 174, 132, 132, H_NAV_GACHA)
    o.text(g, "面板标题", "招募兵种", px, 210, pw, 60, 48, CLOUD, align="CENTER")
    o.img(g, "金币图标", 177, 264, 90, 90, H_COIN)
    o.text(g, "金币数值", "500", 279, 288, 180, 42, 30, {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
    o.img(g, "星尘图标", 459, 264, 90, 90, H_DUST)
    o.text(g, "星尘数值", "200", 561, 288, 180, 42, 30, {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
    close_btn(o, g, 1050, 165, 90)
    cards = [
        ("swordsman", "剑士", "近战", None, 0, 0, True, {"r": 0.612, "g": 0.639, "b": 0.686}),
        ("archer", "弓箭手", "远程", None, 0, 0, True, {"r": 0.612, "g": 0.639, "b": 0.686}),
        ("knight", "骑士", "近战/防御", "减伤10%", 150, 500, True, {"r": 0.133, "g": 0.773, "b": 0.369}),
        ("berserker", "狂战士", "近战", "暴击伤害x2", 200, 600, False, {"r": 0.133, "g": 0.773, "b": 0.369}),
        ("crossbowman", "弩手", "远程", "穿透30%防御", 180, 550, True, {"r": 0.231, "g": 0.51, "b": 0.965}),
        ("paladin", "圣骑士", "近战/防御", "战后回血15%", 300, 800, False, {"r": 0.659, "g": 0.333, "b": 0.969}),
    ]
    cw, ch, gap = 480, 348, 24
    start_y = 372
    for i, (uid, name, styles, special, dust, gold, ok, qcol) in enumerate(cards):
        col, row = i % 2, i // 2
        cx = 153 + col * (cw + gap)
        cy = start_y + row * (ch + gap)
        o.rect(g, "兵种卡%d" % (i + 1), cx, cy, cw, ch,
               [lin({"r": 0.18, "g": 0.282, "b": 0.439}, {"r": 0.078, "g": 0.141, "b": 0.243}, 0.96, 0.97)],
               r=30, strokes=[solid(GOLD if ok else {"r": 0.494, "g": 0.667, "b": 0.863}, 1.0 if ok else 0.4)], sw=3)
        o.img(g, "兵种立绘%d" % (i + 1), cx + 18, cy + 18, 174, 216, UNIT_ART[uid])
        o.text(g, "兵种名称%d" % (i + 1), name, cx + 210, cy + 24, 250, 45, 36, CLOUD if ok else {"r": 0.776, "g": 0.863, "b": 0.957})
        o.text(g, "战斗风格%d" % (i + 1), styles, cx + 210, cy + 78, 250, 36, 27,
               {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
        if special:
            o.text(g, "特殊能力%d" % (i + 1), "特: " + special, cx + 210, cy + 120, 250, 33, 24,
                   {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
        o.text(g, "招募状态%d" % (i + 1), "点击招募" if ok else "资源不足", cx + 210, cy + 168, 250, 36, 27,
               GREEN if ok else RED)
        o.img(g, "费用星尘图标%d" % (i + 1), cx + 18, cy + 246, 90, 90, H_DUST)
        o.text(g, "费用星尘%d" % (i + 1), str(dust), cx + 114, cy + 270, 100, 42, 30,
               {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
        o.img(g, "费用金币图标%d" % (i + 1), cx + 216, cy + 246, 90, 90, H_COIN)
        o.text(g, "费用金币%d" % (i + 1), str(gold), cx + 312, cy + 270, 140, 42, 30,
               {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
    return o.dump("d4_recruit.txt")


# =====================================================================
# 大厅 · 7 个弹窗态容器（底图副本）+ Toast
# =====================================================================
def lobby_groups():
    o = Ops()
    names = [
        ("弹窗态 · 公告", 3000),
        ("弹窗态 · 邮箱", 5900),
        ("弹窗态 · 账号", 8800),
        ("弹窗态 · 匹配中", 11700),
        ("弹窗态 · 未成年人拦截", 14600),
        ("弹窗态 · 新手引导", 17500),
        ("弹窗态 · Toast 提示", 20400),
    ]
    groups = []
    for nm, y in names:
        groups.append(base_group(o, "14:1", "8:348", nm, y))
    # Toast 内容（全局轻提示，画在 35% 高度处）
    tg = groups[-1]
    o.rect(tg, "Toast 底", 396, 979, 498, 108,
           [solid({"r": 0.059, "g": 0.09, "b": 0.165}, 0.92)], r=12,
           strokes=[solid({"r": 1, "g": 0.549, "b": 0.259})], sw=4)
    o.text(tg, "Toast 文案", "金币不足，无法升级", 396, 979, 498, 108, 42,
           {"r": 0.996, "g": 0.949, "b": 0.949}, align="CENTER", valign="CENTER")
    return o.dump("l1_groups.txt")


def recruit_cards(parent):
    """招募面板兵种卡（父节点为已创建的弹窗态容器 ID）。"""
    o = Ops()
    cards = [
        ("swordsman", "剑士", "近战", None, 0, 0, True, {"r": 0.612, "g": 0.639, "b": 0.686}),
        ("archer", "弓箭手", "远程", None, 0, 0, True, {"r": 0.612, "g": 0.639, "b": 0.686}),
        ("knight", "骑士", "近战/防御", "减伤10%", 150, 500, True, {"r": 0.133, "g": 0.773, "b": 0.369}),
        ("berserker", "狂战士", "近战", "暴击伤害x2", 200, 600, False, {"r": 0.133, "g": 0.773, "b": 0.369}),
        ("crossbowman", "弩手", "远程", "穿透30%防御", 180, 550, True, {"r": 0.231, "g": 0.51, "b": 0.965}),
        ("paladin", "圣骑士", "近战/防御", "战后回血15%", 300, 800, False, {"r": 0.659, "g": 0.333, "b": 0.969}),
    ]
    cw, ch, gap = 480, 348, 24
    start_y = 372
    for i, (uid, name, styles, special, dust, gold, ok, qcol) in enumerate(cards):
        col, row = i % 2, i // 2
        cx = 153 + col * (cw + gap)
        cy = start_y + row * (ch + gap)
        o.rect(parent, "兵种卡%d" % (i + 1), cx, cy, cw, ch,
               [lin({"r": 0.18, "g": 0.282, "b": 0.439}, {"r": 0.078, "g": 0.141, "b": 0.243}, 0.96, 0.97)],
               r=30, strokes=[solid(GOLD if ok else {"r": 0.494, "g": 0.667, "b": 0.863}, 1.0 if ok else 0.4)], sw=3)
        o.img(parent, "兵种立绘%d" % (i + 1), cx + 18, cy + 18, 174, 216, UNIT_ART[uid])
        o.text(parent, "兵种名称%d" % (i + 1), name, cx + 210, cy + 24, 250, 45, 36,
               CLOUD if ok else {"r": 0.776, "g": 0.863, "b": 0.957})
        o.text(parent, "战斗风格%d" % (i + 1), styles, cx + 210, cy + 78, 250, 36, 27,
               {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
        if special:
            o.text(parent, "特殊能力%d" % (i + 1), "特: " + special, cx + 210, cy + 120, 250, 33, 24,
                   {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
        o.text(parent, "招募状态%d" % (i + 1), "点击招募" if ok else "资源不足", cx + 210, cy + 168, 250, 36, 27,
               GREEN if ok else RED)
        o.img(parent, "费用星尘图标%d" % (i + 1), cx + 18, cy + 246, 90, 90, H_DUST)
        o.text(parent, "费用星尘%d" % (i + 1), str(dust), cx + 114, cy + 270, 100, 42, 30,
               {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
        o.img(parent, "费用金币图标%d" % (i + 1), cx + 216, cy + 246, 90, 90, H_COIN)
        o.text(parent, "费用金币%d" % (i + 1), str(gold), cx + 312, cy + 270, 140, 42, 30,
               {"r": 0.776, "g": 0.863, "b": 0.957}, bold=False)
    return o.dump("d4b_cards.txt")


if __name__ == "__main__":
    import sys
    if len(sys.argv) > 2 and sys.argv[1] == "cards":
        recruit_cards(sys.argv[2])
    else:
        deploy_synergy()
        deploy_building()
        deploy_replace()
        deploy_recruit()
        lobby_groups()
