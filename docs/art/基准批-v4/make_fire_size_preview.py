# -*- coding: utf-8 -*-
"""箭塔开火尺寸对比预览（v4.1 旧 2.3×HEX_SIZE=120px vs v4.2 新 1.5×HEX_SIZE=78px）。

离线复刻 RenderSystem 的叠加：箭塔贴图 72px + 开火帧 lighter（加色）叠加在塔尖 y-0.98*HEX_SIZE。
用法：python docs/art/基准批-v4/make_fire_size_preview.py
产出：docs/art/基准批-v4/fire_size_preview.png
"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
TOWER = os.path.join(ROOT, 'assets', 'buildings', 'tower.png')
FX = os.path.join(ROOT, 'assets', 'units', 'anim', 'building_fx_v2.png')
OUT = os.path.join(HERE, 'fire_size_preview.png')

HEX = 52
FLAT = 0.707
CELL = 150
PAD = 24
HEAD = 76
BG = (21, 29, 40)
TILE = (74, 98, 116)
TILE_LINE = (150, 180, 200)

FS_OLD = HEX * 2.3
FS_NEW = HEX * 1.5
FRAMES = [2, 3, 4]


def font(sz, bold=False):
    for p in (('C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc'),
              'C:/Windows/Fonts/msyh.ttc'):
        try:
            return ImageFont.truetype(p, sz)
        except Exception:
            continue
    return ImageFont.load_default()


def add_over(base, layer, x, y):
    """把 layer(RGBA) 以 alpha 预乘后加色叠加到 base 的 (x,y)。"""
    lw, lh = layer.size
    box = base.crop((x, y, x + lw, y + lh)).convert('RGB')
    rgb = layer.convert('RGB')
    a = layer.split()[3].point(lambda v: int(v))
    src = Image.composite(rgb, Image.new('RGB', (lw, lh), (0, 0, 0)), a)
    out = ImageChops.add(box, src)
    base.paste(out, (x, y))


def panel(fs, frame_idx, frs, tower):
    im = Image.new('RGB', (CELL, CELL), BG)
    dr = ImageDraw.Draw(im)
    cx, cy = CELL // 2, CELL // 2 + 16
    pts = []
    for i in range(6):
        ang = (60 * i - 90) * 3.14159265 / 180
        pts.append((cx + HEX * __import__('math').cos(ang), cy + HEX * __import__('math').sin(ang) * FLAT))
    dr.polygon(pts, fill=TILE, outline=TILE_LINE)

    s = 72
    im.paste(tower.resize((s, s), Image.Resampling.LANCZOS), (cx - s // 2, int(cy - s * 0.25 - s / 2)), tower.resize((s, s), Image.Resampling.LANCZOS))
    f = frs[frame_idx].resize((int(fs), int(fs)), Image.Resampling.LANCZOS)
    fx, fy = cx - f.width // 2, int(cy - HEX * 0.98 - f.height // 2)
    add_over(im, f, fx, fy)
    return im


def main():
    tower = Image.open(TOWER).convert('RGBA')
    fx = Image.open(FX).convert('RGBA')
    frs = []
    for i in range(16):
        r, c = divmod(i, 4)
        frs.append(fx.crop((c * 96, r * 96, (c + 1) * 96, (r + 1) * 96)))

    W = PAD * 2 + CELL * 3 + 16 * 2
    H = HEAD + 2 * (CELL + 34) + PAD
    sheet = Image.new('RGB', (W, H), BG)
    dr = ImageDraw.Draw(sheet)
    f_t = font(22, True)
    f_s = font(14)
    dr.text((PAD, 14), '箭塔开火尺寸对比 · v4.2', font=f_t, fill=(232, 238, 246))
    dr.text((PAD, 46), f'上：v4.1 旧 2.3×={FS_OLD:.0f}px（溢到邻格）　下：v4.2 新 1.5×={FS_NEW:.0f}px（≈塔身宽）', font=f_s, fill=(150, 164, 184))

    y = HEAD
    for row, (label, fs) in enumerate([('旧 v4.1 · 120px', FS_OLD), ('新 v4.2 · 78px', FS_NEW)]):
        dr.text((PAD, y), label, font=f_s, fill=(255, 205, 90))
        y += 22
        for i, fi in enumerate(FRAMES):
            p = panel(fs, fi, frs, tower)
            sheet.paste(p, (PAD + i * (CELL + 16), y))
            dr.rectangle([PAD + i * (CELL + 16), y, PAD + i * (CELL + 16) + CELL - 1, y + CELL - 1], outline=(58, 72, 92))
            dr.text((PAD + i * (CELL + 16) + 6, y + 4), f'f{fi}', font=font(12), fill=(214, 224, 238))
        y += CELL + 12

    sheet.save(OUT, optimize=True)
    print('saved', OUT, sheet.size)


if __name__ == '__main__':
    main()
