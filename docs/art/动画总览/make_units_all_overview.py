# -*- coding: utf-8 -*-
"""40 兵种 8 方向帧动画总览（静态接触表版）。

背景：unit_02~37/39/40 由「4×2 八朝向转盘图 + 程序化 6 帧补间」管线生成（基准批 v5 扩展），
单帧 64×64 / 4×4 图集 / 12 帧（attack 0-5 + move 6-11）。全部 40 兵种若按 8 方向 × 12 帧逐帧平铺
会超过 2 万 px 高，因此这里每个兵种取「8 方向 × 2 关键帧」：
  列 = 方向 N NE E SE S SW W NW；每组 2 列 = 移动 move f6（触地） / 攻击 attack f3（命中·过冲）
逐帧 16 段的完整动图见 基准批-v5/anim_overview_unit01.gif 与各兵种 contact_sheet_unit<NN>.png。

用法：python docs/art/动画总览/make_units_all_overview.py
产出：docs/art/动画总览/units_40_8dir_overview.png
"""
import json
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
ANIM = os.path.join(ROOT, 'assets', 'units', 'anim')
OUT = os.path.join(HERE, 'units_40_8dir_overview.png')

PAD = 24
HEAD_H = 92
CELL = 52
GAP = 2
COL = CELL + GAP
LBL_W = 168
ROW_H = CELL + 6
BAR_H = 30

BG = (21, 29, 40)
CARD = (44, 56, 74)
LINE = (58, 72, 92)
TXT = (232, 238, 246)
SUB = (150, 164, 184)
DIM = (108, 122, 144)
ACC = (255, 205, 90)
MOVE_BG = (30, 40, 56)
ATK_BG = (58, 36, 34)

DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
# 关键帧：move 触地帧（f6）+ attack 命中过冲帧（f3）
PICKS = [('move', 6, '动', MOVE_BG), ('atk', 3, '攻', ATK_BG)]


def load_font(size, bold=False):
    for p in (('C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc'),
              'C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/Deng.ttf'):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            continue
    return ImageFont.load_default()


def unit_names():
    d = json.load(open(os.path.join(ROOT, 'config', 'deployables.json'), encoding='utf-8'))
    units = d['units']
    return [(i + 1, v['name']) for i, v in enumerate(units.values())]


def main():
    names = unit_names()
    f_title = load_font(26, True)
    f_sub = load_font(13)
    f_lbl = load_font(14, True)
    f_id = load_font(11)
    f_hd = load_font(11, True)

    W = PAD * 2 + LBL_W + len(DIRS) * len(PICKS) * COL
    H = HEAD_H + len(names) * ROW_H + PAD
    img = Image.new('RGB', (W, H), BG)
    dr = ImageDraw.Draw(img)

    dr.text((PAD, 20), '占地之王 · 40 兵种 8 方向帧动画总览（v3 逐帧 + v5 逐帧 / 转盘程序化）', font=f_title, fill=TXT)
    dr.text((PAD, 56), '每兵种 8 方向 × 2 关键帧（动 = move f6 触地；攻 = attack f3 命中过冲）· 单帧 64×64 / 4×4 图集 / 12fps · 顶左上来光，8 方向独立图集不镜像',
            font=f_sub, fill=SUB)

    x0 = PAD + LBL_W
    y0 = HEAD_H
    # 方向表头
    for di, d in enumerate(DIRS):
        hx = x0 + di * len(PICKS) * COL
        dr.rectangle((hx + 1, y0 + 2, hx + len(PICKS) * COL - 2, y0 + BAR_H - 4), fill=CARD)
        dr.text((hx + len(PICKS) * COL // 2 - 4, y0 + 9), d, font=f_hd, fill=ACC)
    y0 += BAR_H

    for ri, (uid, nm) in enumerate(names):
        y = y0 + ri * ROW_H
        if ri % 2 == 0:
            dr.rectangle((PAD, y - 1, W - PAD, y + ROW_H - 4), fill=(26, 35, 48))
        dr.text((PAD + 4, y + 4), f'unit_{uid:02d}', font=f_id, fill=DIM)
        dr.text((PAD + 4, y + 18), nm, font=f_lbl, fill=TXT)
        src = 'v3' if uid == 38 else ('v5 逐帧' if uid == 1 else 'v5 转盘')
        dr.text((PAD + 4, y + 36), src, font=f_id, fill=SUB)
        for di, d in enumerate(DIRS):
            p = os.path.join(ANIM, f'unit{uid:02d}_{d}_core_v2.png')
            if not os.path.exists(p):
                continue
            atlas = Image.open(p).convert('RGBA')
            for pi, (_st, fi, mark, bg) in enumerate(PICKS):
                cx = x0 + di * len(PICKS) * COL + pi * COL
                dr.rectangle((cx, y, cx + CELL - 1, y + CELL - 1), fill=bg)
                r, c = divmod(fi, 4)
                cell = atlas.crop((c * 64, r * 64, (c + 1) * 64, (r + 1) * 64))
                img.paste(cell, (cx, y), cell)

    # 图例
    ly = 60
    lx = W - PAD - 210
    dr.rectangle((lx, ly + 1, lx + 16, ly + 17), fill=MOVE_BG, outline=LINE)
    dr.text((lx + 22, ly + 2), '动 = move f6（触地）', font=f_sub, fill=SUB)
    dr.rectangle((lx + 116, ly + 1, lx + 132, ly + 17), fill=ATK_BG, outline=LINE)
    dr.text((lx + 138, ly + 2), '攻 = attack f3', font=f_sub, fill=SUB)

    img.save(OUT)
    print(f'{os.path.basename(OUT)}: {W}x{H} -> {os.path.getsize(OUT)} bytes')


if __name__ == '__main__':
    main()
