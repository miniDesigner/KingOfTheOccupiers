#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
占地之王 · 基准批 v3 · 8 方向帧动画目检 GIF

读取 assets/units/anim/unit38_<DIR>_core_v2.png（4×4 图集，12 帧），
分别导出：
  preview_8dir_move.gif   （8 方向 × move 6 帧循环，12fps，3× 放大）
  preview_8dir_attack.gif （8 方向 × attack 6 帧循环，12fps，3× 放大）

用法：python docs/art/基准批-v3/make_preview_gif.py
"""

import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
ANIM_DIR = os.path.join(ROOT, 'assets', 'units', 'anim')

DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
CELL = 64
GRID = 4
ZOOM = 3
FPS = 12
BG = (26, 32, 44, 255)


def load_frames(d):
    im = Image.open(os.path.join(ANIM_DIR, f'unit38_{d}_core_v2.png')).convert('RGBA')
    frames = []
    for i in range(12):
        r, c = divmod(i, GRID)
        cell = im.crop((c * CELL, r * CELL, (c + 1) * CELL, (r + 1) * CELL))
        frames.append(cell)
    return frames


def build_gif(move_name, start, count, out_name):
    per_dir = {d: load_frames(d) for d in DIRS}
    cw = CELL * ZOOM
    cols, rows = 4, 2
    sheet = Image.new('RGBA', (cols * cw, rows * cw), BG)
    for i, d in enumerate(DIRS):
        r, c = divmod(i, cols)
        bg = Image.new('RGBA', (cw, cw), BG)
        f = per_dir[d][start].resize((cw, cw), Image.NEAREST)
        bg.alpha_composite(f)
        sheet.paste(bg, (c * cw, r * cw))
    out = []
    for k in range(count):
        canvas = Image.new('RGBA', (cols * cw, rows * cw), BG)
        for i, d in enumerate(DIRS):
            r, c = divmod(i, cols)
            bg = Image.new('RGBA', (cw, cw), BG)
            f = per_dir[d][start + k].resize((cw, cw), Image.NEAREST)
            bg.alpha_composite(f)
            canvas.paste(bg, (c * cw, r * cw))
        out.append(canvas.convert('P', palette=Image.Palette.ADAPTIVE))
    path = os.path.join(HERE, out_name)
    out[0].save(path, save_all=True, append_images=out[1:],
                duration=int(1000 / FPS), loop=0, optimize=True)
    print(f'{out_name}: {len(out)} frames, {cols}x{rows} dirs -> {os.path.getsize(path)} bytes')


if __name__ == '__main__':
    build_gif('move', 6, 6, 'preview_8dir_move.gif')
    build_gif('attack', 0, 6, 'preview_8dir_attack.gif')
