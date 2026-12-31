# -*- coding: utf-8 -*-
"""基准批 v4：把 v4 所有动画的逐帧画面排列到一张总览图上（静态分镜条）。

用法：python docs/art/基准批-v4/make_overview_v4.py
产出：docs/art/基准批-v4/anim_overview_v4.png
"""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
ANIM = os.path.join(ROOT, 'assets', 'units', 'anim')
OUT = os.path.join(HERE, 'anim_overview_v4.png')

CELL = 96           # 图集单帧
DISP = 104          # 总览图里单格的显示边
GAP = 8
COLW = DISP + GAP
LBLW = 300
PAD = 24
BAR = 36            # 组标题条高
FOOT = 22           # 格下帧号行高
ROW_H = DISP + FOOT + 12
GROUP_GAP = 16
HEAD_H = 92

BG = (24, 31, 43)
CARD = (44, 56, 74)
LINE = (58, 72, 92)
TXT = (232, 238, 246)
SUB = (150, 164, 184)
DIM = (108, 122, 144)
ACC = (255, 205, 90)

# 组名, [(行名, 图集 key, 起始帧, 帧数, 备注)]
GROUPS = [
    ('地块 · tile_core_v2（14 帧 @12fps；翻格运行时走 3D 几何翻转）', [
        ('翻开 flip（图集兼容帧）', 'tile_core_v2', 0, 6, 'v4.1 起运行时改用 3D 立体翻转'),
        ('易主 capture', 'tile_core_v2', 6, 4, '333ms · 扫光换色'),
        ('可翻微光 idle', 'tile_core_v2', 10, 4, '循环 · 叠 alpha≤0.15'),
    ]),
    ('建筑基座 · bld_barracks_1_core_v2（15 帧 @12fps）', [
        ('建成 build', 'bld_barracks_1_core_v2', 0, 6, '500ms · 落子：悬空缩降→压扁→回弹'),
        ('受击 hit', 'bld_barracks_1_core_v2', 6, 3, '250ms · 闪白+后仰'),
        ('摧毁 destroy', 'bld_barracks_1_core_v2', 9, 6, '500ms · 棋子破碎：12 块分离旋转+爆光'),
    ]),
    ('特效 · building_fx_v2（16 帧 @12fps）', [
        ('箭塔开火 fire', 'building_fx_v2', 0, 8, '666ms · 聚气→全爆→冲击环→烟散 · clamp'),
        ('产出微光 produce', 'building_fx_v2', 8, 8, '金矿产出波：每产 1 金币播一次 · 666ms'),
    ]),
]


def load_font(size, bold=False):
    for p in (('C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc'),
              'C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/Deng.ttf'):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            continue
    return ImageFont.load_default()


_cache = {}


def frames_of(key):
    if key in _cache:
        return _cache[key]
    im = Image.open(os.path.join(ANIM, key + '.png')).convert('RGBA')
    out = []
    for i in range(16):
        r, c = divmod(i, 4)
        out.append(im.crop((c * CELL, r * CELL, (c + 1) * CELL, (r + 1) * CELL)))
    _cache[key] = out
    return out


def main():
    cols = max(n for _, rows in GROUPS for _, _, _, n, _ in rows)
    width = PAD + LBLW + cols * COLW - GAP + PAD
    height = HEAD_H + PAD + sum(BAR + len(rows) * ROW_H for _, rows in GROUPS) + GROUP_GAP * (len(GROUPS) - 1) + PAD

    sheet = Image.new('RGB', (width, height), BG)
    dr = ImageDraw.Draw(sheet)
    f_title = load_font(30, True)
    f_sub = load_font(15)
    f_grp = load_font(17, True)
    f_row = load_font(18, True)
    f_note = load_font(13)
    f_fid = load_font(12)

    # 头部
    dr.text((PAD, 20), '占地之王 · 基准批 v4 动画帧总览', font=f_title, fill=TXT)
    dr.text((PAD, 60), '每行一个动画片段，从左到右为帧序；12fps，单帧 96×96（4×4 图集）；深色格底为游戏内实际观感',
            font=f_sub, fill=SUB)

    y = HEAD_H + PAD
    for gi, (gname, rows) in enumerate(GROUPS):
        # 组标题条
        dr.rectangle([PAD, y, width - PAD, y + BAR - 6], fill=(34, 44, 60))
        dr.rectangle([PAD, y, PAD + 4, y + BAR - 6], fill=ACC)
        dr.text((PAD + 16, y + 6), gname, font=f_grp, fill=TXT)
        y += BAR

        for name, key, start, count, note in rows:
            frs = frames_of(key)
            # 左栏：行名 + 帧区间 + 备注
            dr.text((PAD + 8, y + 6), name, font=f_row, fill=TXT)
            dr.text((PAD + 8, y + 34), f'f{start}–f{start + count - 1} · {count}f', font=f_note, fill=ACC)
            dr.text((PAD + 8, y + 54), note, font=f_note, fill=SUB)

            for i in range(count):
                fr = frs[start + i]
                x = PAD + LBLW + i * COLW
                card = Image.new('RGB', (DISP, DISP), CARD)
                cell = fr.resize((DISP, DISP), Image.Resampling.LANCZOS)
                card.paste(cell, (0, 0), cell)
                sheet.paste(card, (x, y))
                dr.rectangle([x, y, x + DISP - 1, y + DISP - 1], outline=LINE)
                fid = f'f{start + i}'
                tw = dr.textlength(fid, font=f_fid)
                dr.rectangle([x, y, x + tw + 10, y + 16], fill=(20, 26, 36))
                dr.text((x + 5, y + 1), fid, font=f_fid, fill=(214, 224, 238))
            y += ROW_H
        y += GROUP_GAP

    sheet.save(OUT, optimize=True)
    print('saved', OUT, sheet.size)


if __name__ == '__main__':
    main()
