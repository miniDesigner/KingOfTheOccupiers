# -*- coding: utf-8 -*-
"""金矿产出波微光预览（v4.2）：金矿每产 1 金币播一次 produce 8 帧（666ms），平时不亮。

离线复刻 RenderSystem._drawBuildingAnims 的 produce 分支：
  ps = 1.8*HEX_SIZE = 93.6px，落点 y+14，lighter 叠加，alpha = 0.95 * 包络（80ms 淡入 / 180ms 淡出）。
节奏按 Lv1 金矿 goldRate=0.4/s（2.5s 一波）演示：30 帧 @83ms ≈ 2.5s，第 0~7 帧为产出波。
用法：python docs/art/基准批-v4/make_produce_preview.py
产出：docs/art/基准批-v4/produce_wave_preview.gif
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
MINE = os.path.join(ROOT, 'assets', 'buildings', 'mine.png')
FX = os.path.join(ROOT, 'assets', 'units', 'anim', 'building_fx_v2.png')
OUT = os.path.join(HERE, 'produce_wave_preview.gif')

HEX = 52
FLAT = 0.707
PS = HEX * 1.8
DUR = 666
STEP = 83
FRAMES_TOTAL = 30
W, H = 270, 206
TOPH = 46
BG = (21, 29, 40)
TILE = (74, 98, 116)
TILE_LINE = (150, 180, 200)


def font(sz, bold=False):
    for p in (('C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc'),
              'C:/Windows/Fonts/msyh.ttc'):
        try:
            return ImageFont.truetype(p, sz)
        except Exception:
            continue
    return ImageFont.load_default()


def add_over(base, layer, x, y, alpha):
    lw, lh = layer.size
    box = base.crop((x, y, x + lw, y + lh)).convert('RGB')
    rgb = layer.convert('RGB')
    a = layer.split()[3].point(lambda v: int(min(255, v * alpha)))
    src = Image.composite(rgb, Image.new('RGB', (lw, lh), (0, 0, 0)), a)
    base.paste(ImageChops.add(box, src), (x, y))


def main():
    mine = Image.open(MINE).convert('RGBA')
    fx = Image.open(FX).convert('RGBA')
    pfrs = [fx.crop(((i % 4) * 96, (i // 4) * 96, (i % 4 + 1) * 96, (i // 4 + 1) * 96)) for i in range(16)]
    f_top = font(13, True)
    f_sub = font(11)

    frames, durs = [], []
    for fi in range(FRAMES_TOTAL):
        im = Image.new('RGB', (W, H), BG)
        dr = ImageDraw.Draw(im)
        dr.text((10, 6), '金矿产出波 · 每产 1 金币播一次', font=f_top, fill=(232, 238, 246))
        dr.text((10, TOPH - 18), '666ms 播完即散；其余时间不亮（每 2.5s 一波）', font=f_sub, fill=(150, 164, 184))
        cx, cy = W // 2, TOPH + 72
        pts = [(cx + HEX * math.cos(math.radians(60 * i - 90)),
                cy + HEX * math.sin(math.radians(60 * i - 90)) * FLAT) for i in range(6)]
        dr.polygon(pts, fill=TILE, outline=TILE_LINE)
        s = 72
        mine_s = mine.resize((s, s), Image.Resampling.LANCZOS)
        im.paste(mine_s, (cx - s // 2, int(cy - s * 0.25 - s / 2)), mine_s)

        e = fi * STEP
        if e < DUR:
            env = min(1, e / 80) * max(0, min(1, (DUR - e) / 180))
            idx = 8 + min(7, e // 84)
            f = pfrs[idx].resize((int(PS), int(PS)), Image.Resampling.LANCZOS)
            add_over(im, f, cx - f.width // 2, int(cy + 14 - f.height // 2), 0.95 * env)
        frames.append(im)
        durs.append(STEP)

    pal = frames[0].convert('RGB').quantize(colors=128, method=Image.Quantize.MEDIANCUT)
    pframes = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]
    pframes[0].save(OUT, save_all=True, append_images=pframes[1:], duration=durs, loop=0,
                    optimize=True, disposal=1)
    print('saved', OUT, pframes[0].size, os.path.getsize(OUT) // 1024, 'KB')


if __name__ == '__main__':
    main()
