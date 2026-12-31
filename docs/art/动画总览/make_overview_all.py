# -*- coding: utf-8 -*-
"""基准批 v3 + v4 全量动画总览：把目前做好的全部动画逐帧排到一张图上。

覆盖：
  · 幼龙 unit_38 八方向 × 攻击 / 振翅 = 16 段（来自 基准批-v3 图集）
  · 剑士 unit_01 八方向 × 攻击 / 移动 = 16 段（来自 基准批-v5 图集）
  · 其余 38 个兵种（v5 转盘程序化）的 8 方向接触表见 make_units_all_overview.py → units_40_8dir_overview.png
  · 地块 tile_core_v2 翻开 / 易主 / 可翻微光 = 3 段（另附运行时 3D 翻转实拍）
  · 建筑基座 bld_*_core_v2 建成 / 受击 / 摧毁 = 3 段（48 个 key 共用同一套，取 barracks_1 示例）
  · 特效 building_fx_v2 箭塔开火 / 产出微光 = 2 段

用法：python docs/art/动画总览/make_overview_all.py
产出：docs/art/动画总览/anim_overview_all.png
"""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
ANIM = os.path.join(ROOT, 'assets', 'units', 'anim')
FLIP_PREVIEW = os.path.join(ROOT, 'docs', 'art', '基准批-v4', 'flip3d_preview.png')
OUT = os.path.join(HERE, 'anim_overview_all.png')

PAD = 28
HEAD_H = 98

# 兵种区（64×64 帧 -> 76 显示）
CELL_U = 76
GAP_U = 6
COL_U = CELL_U + GAP_U
LBL_U = 104
DIV_U = 16
ROW_H_U = 104

# 地块 / 建筑 / 特效区（96×96 帧 -> 96 显示）
CELL_V = 96
GAP_V = 6
COL_V = CELL_V + GAP_V
LBL_V = 262
ROW_H_V = 128

BAR_H = 38
FLIP_W = 828  # 3D 翻转分镜（厚度对比）在总览里的显示宽度

BG = (21, 29, 40)
CARD = (44, 56, 74)
LINE = (58, 72, 92)
TXT = (232, 238, 246)
SUB = (150, 164, 184)
DIM = (108, 122, 144)
ACC = (255, 205, 90)

DIRS = [('N', '北'), ('NE', '东北'), ('E', '东'), ('SE', '东南'),
        ('S', '南'), ('SW', '西南'), ('W', '西'), ('NW', '西北')]

# 兵种区：标题, 图集前缀, 移动段中文名
UNIT_SECTIONS = [
    ('幼龙 unit_38（基准批 v3，8 方向 × 攻击 / 振翅 = 16 段，单帧 64×64）', 'unit38', '振翅 move'),
    ('剑士 unit_01（基准批 v5，8 方向 × 攻击 / 移动 = 16 段，单帧 64×64）', 'unit01', '移动 move'),
]

# 组名, [(行名, 图集 key, 起始帧, 帧数, 备注)]
V4_GROUPS = [
    ('地块 · tile_core_v2（14 帧 @12fps）', [
        ('翻开 flip', 'tile_core_v2', 0, 6, '图集兼容帧；运行时改用 3D 立体翻转'),
        ('易主 capture', 'tile_core_v2', 6, 4, '333ms · 扫光换色'),
        ('可翻微光 idle', 'tile_core_v2', 10, 4, '循环 · 叠 alpha≤0.15'),
    ]),
    ('建筑基座 · bld_*_core_v2（15 帧 @12fps，48 个 key 共用，取 barracks_1 示例）', [
        ('建成 build', 'bld_barracks_1_core_v2', 0, 6, '500ms · 落子：悬空缩降→压扁→回弹'),
        ('受击 hit', 'bld_barracks_1_core_v2', 6, 3, '250ms · 闪白 + 后仰'),
        ('摧毁 destroy', 'bld_barracks_1_core_v2', 9, 6, '500ms · 棋子破碎：12 块飞散 + 爆光'),
    ]),
    ('特效 · building_fx_v2（16 帧 @12fps）', [
        ('箭塔开火 fire', 'building_fx_v2', 0, 8, '666ms · 聚气→全爆→冲击环→烟散'),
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


_fcache = {}


def frames_of(key, cell):
    ck = (key, cell)
    if ck in _fcache:
        return _fcache[ck]
    im = Image.open(os.path.join(ANIM, key + '.png')).convert('RGBA')
    out = []
    n = im.width // cell
    for i in range(n * n):
        r, c = divmod(i, n)
        out.append(im.crop((c * cell, r * cell, (c + 1) * cell, (r + 1) * cell)))
    _fcache[ck] = out
    return out


def wrap_text(dr, text, fnt, maxw):
    """按像素宽度逐字折行（中英混排）。"""
    lines, cur = [], ''
    for ch in text:
        if dr.textlength(cur + ch, font=fnt) <= maxw or not cur:
            cur += ch
        else:
            lines.append(cur)
            cur = ch
    if cur:
        lines.append(cur)
    return lines


def draw_bar(dr, width, y, text, fnt):
    dr.rectangle([PAD, y, width - PAD, y + BAR_H - 8], fill=(34, 44, 60))
    dr.rectangle([PAD, y, PAD + 4, y + BAR_H - 8], fill=ACC)
    dr.text((PAD + 16, y + 7), text, font=fnt, fill=TXT)
    return y + BAR_H


def draw_cell(sheet, dr, fr, x, y, disp, fid, f_fid):
    card = Image.new('RGB', (disp, disp), CARD)
    cell = fr.resize((disp, disp), Image.Resampling.LANCZOS)
    card.paste(cell, (0, 0), cell)
    sheet.paste(card, (x, y))
    dr.rectangle([x, y, x + disp - 1, y + disp - 1], outline=LINE)
    tw = dr.textlength(fid, font=f_fid)
    dr.rectangle([x, y, x + tw + 10, y + 15], fill=(20, 26, 36))
    dr.text((x + 5, y + 1), fid, font=f_fid, fill=(214, 224, 238))


def main():
    width = max(PAD + LBL_U + 6 * COL_U + DIV_U + 6 * COL_U - GAP_U + PAD,
                PAD + LBL_V + 8 * COL_V - GAP_V + PAD)
    flip_h = round(Image.open(FLIP_PREVIEW).height * FLIP_W / Image.open(FLIP_PREVIEW).width)

    # 自顶向下先算总高
    height = HEAD_H + PAD
    for _ in UNIT_SECTIONS:                                              # 兵种区（每个兵种一块）
        height += BAR_H + 30 + len(DIRS) * ROW_H_U + 22
    height += BAR_H + 3 * ROW_H_V + 26 + flip_h + 24                     # 地块区 + 3D 实拍
    height += BAR_H + 3 * ROW_H_V + 22                                   # 建筑区
    height += BAR_H + 2 * ROW_H_V + 20                                   # 特效区
    height += 64                                                         # 页脚

    sheet = Image.new('RGB', (width, height), BG)
    dr = ImageDraw.Draw(sheet)

    f_title = load_font(30, True)
    f_sub = load_font(15)
    f_sec = load_font(18, True)
    f_col = load_font(14, True)
    f_row = load_font(17, True)
    f_row2 = load_font(20, True)
    f_note = load_font(13)
    f_fid = load_font(11)
    f_foot = load_font(14)

    # ---------- 头部 ----------
    dr.text((PAD, 18), '占地之王 · 全部动画帧总览', font=f_title, fill=TXT)
    dr.text((PAD, 58), '40 段动画 / 237 帧 · 逐帧从左到右 · 12fps · 兵种 64×64、地块/建筑/特效 96×96（4×4 图集）· 深色格底为游戏内观感',
            font=f_sub, fill=SUB)

    y = HEAD_H + PAD

    # ---------- 一、二、兵种 ----------
    x_att = PAD + LBL_U
    x_mov = x_att + 6 * COL_U + DIV_U
    w6 = 6 * COL_U - GAP_U
    unit_no = ['一', '二', '三', '四', '五', '六']
    for si, (sec_title, prefix, move_cn) in enumerate(UNIT_SECTIONS):
        y = draw_bar(dr, width, y, f'{unit_no[si]}、兵种 · {sec_title}', f_sec)
        dr.text((x_att, y + 4), '攻击 attack · f0–f5（6 帧 · 500ms）', font=f_col, fill=ACC)
        dr.text((x_mov, y + 4), f'{move_cn} · f6–f11（6 帧循环 · 12fps）', font=f_col, fill=ACC)
        y += 30
        for di, (code, cn) in enumerate(DIRS):
            key = f'{prefix}_{code}_core_v2'
            frs = frames_of(key, 64)
            dr.text((PAD + 6, y + 10), code, font=f_row2, fill=TXT)
            dr.text((PAD + 6, y + 42), cn, font=f_note, fill=SUB)
            for i in range(6):
                draw_cell(sheet, dr, frs[i], x_att + i * COL_U, y, CELL_U, f'f{i}', f_fid)
                draw_cell(sheet, dr, frs[6 + i], x_mov + i * COL_U, y, CELL_U, f'f{6 + i}', f_fid)
            y += ROW_H_U
        y += 22

    # ---------- 三～五、地块 / 建筑 / 特效 ----------
    sec_no = ['三', '四', '五']
    for gi, (gname, rows) in enumerate(V4_GROUPS):
        y = draw_bar(dr, width, y, f'{sec_no[gi]}、{gname}', f_sec)
        for name, key, start, count, note in rows:
            frs = frames_of(key, 96)
            dr.text((PAD + 6, y + 8), name, font=f_row, fill=TXT)
            dr.text((PAD + 6, y + 34), f'f{start}–f{start + count - 1} · {count}f', font=f_note, fill=ACC)
            lines = wrap_text(dr, note, f_note, LBL_V - 16)
            for li, ln in enumerate(lines[:2]):
                dr.text((PAD + 6, y + 56 + li * 18), ln, font=f_note, fill=SUB)
            for i in range(count):
                draw_cell(sheet, dr, frs[start + i], PAD + LBL_V + i * COL_V, y, CELL_V,
                          f'f{start + i}', f_fid)
            y += ROW_H_V

        # 地块区后附运行时 3D 翻转实拍
        if gi == 0:
            y += 8
            dr.text((PAD + 6, y), '运行时 3D 石板翻转（v4.7：顶边抬起朝镜头翻 180°、45 帧/0.75s，代码几何绘制非图集帧）· 分镜见 flip3d_preview.png', font=f_col, fill=ACC)
            prev = Image.open(FLIP_PREVIEW).convert('RGB')
            prev = prev.resize((FLIP_W, flip_h), Image.Resampling.LANCZOS)
            sheet.paste(prev, (PAD + LBL_V, y + 24))
            dr.rectangle([PAD + LBL_V, y + 24, PAD + LBL_V + FLIP_W - 1, y + 24 + flip_h - 1], outline=LINE)
            y += 24 + flip_h + 20
        else:
            y += 20

    # ---------- 页脚 ----------
    dr.text((PAD, height - 56),
            '口径：兵种 attack f0-5 / move f6-11；地块 flip 0-5（兼容保留）/ capture 6-9 / idle 10-13；'
            '建筑 build 0-5 / hit 6-8 / destroy 9-14；特效 fire 0-7 / produce 8-15。',
            font=f_foot, fill=DIM)

    sheet.save(OUT, optimize=True)
    print('saved', OUT, sheet.size)


if __name__ == '__main__':
    main()
