#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
占地之王 · 基准批 v5 · 兵种 8 方向帧动画目检 GIF / 总览动图

读取 assets/units/anim/unit<NN>_<DIR>_core_v2.png（4×4 图集，12 帧），导出：
  preview_8dir_move_unit<NN>.gif    8 方向 × move 6 帧循环（12fps，3× 放大，4×2 排列）
  preview_8dir_attack_unit<NN>.gif  8 方向 × attack 6 帧循环
  anim_overview_unit<NN>.gif        16 段同时播放的总览（行=方向，列=attack / move）

用法：
  python docs/art/基准批-v5/make_preview_gif_v5.py        # 默认 unit_01
  python docs/art/基准批-v5/make_preview_gif_v5.py 1
"""

import os
import sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
ANIM_DIR = os.path.join(ROOT, 'assets', 'units', 'anim')
sys.path.insert(0, os.path.join(ROOT, 'tools'))

from anim_overview_gif import make_overview_gif  # noqa: E402

DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
CELL = 64
GRID = 4
ZOOM = 3
FPS = 12
BG = (26, 32, 44, 255)


def load_frames(prefix, d):
    im = Image.open(os.path.join(ANIM_DIR, f'{prefix}_{d}_core_v2.png')).convert('RGBA')
    frames = []
    for i in range(12):
        r, c = divmod(i, GRID)
        cell = im.crop((c * CELL, r * CELL, (c + 1) * CELL, (r + 1) * CELL))
        frames.append(cell)
    return frames


def build_gif(prefix, start, count, out_name):
    per_dir = {d: load_frames(prefix, d) for d in DIRS}
    cw = CELL * ZOOM
    cols, rows = 4, 2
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


def build_overview(prefix, unit_label):
    clips = []
    for d in DIRS:
        atlas_key = f'{prefix}_{d}_core_v2'  # 图集文件名（不含 .png）
        clips.append(dict(label=f'{d} · 攻击 attack', sub='f0–f5 · 6f · 500ms', key=atlas_key,
                          start=0, count=6, ms=83, loop=False))
        clips.append(dict(label=f'{d} · 移动 move', sub='f6–f11 · 6f 循环 · 12fps', key=atlas_key,
                          start=6, count=6, ms=83, loop=True))
    make_overview_gif(
        os.path.join(HERE, f'anim_overview_{prefix}.gif'),
        clips, ANIM_DIR,
        cell=64, cols=2, tile=150,
        title=f'占地之王 · 基准批 v5 {unit_label} 8 方向逐帧动画（16 段同时播放 · 12fps）',
        subtitle='每格 6 帧独立绘制，单帧 64×64 / 4×4 图集；左列攻击、右列移动（顶左上来光，8 方向独立出图不镜像）',
    )


def main():
    unit_id = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 1
    prefix = f'unit{unit_id:02d}'
    label = {1: 'unit_01 剑士 swordsman'}.get(unit_id, prefix)
    build_gif(prefix, 6, 6, f'preview_8dir_move_{prefix}.gif')
    build_gif(prefix, 0, 6, f'preview_8dir_attack_{prefix}.gif')
    build_overview(prefix, label)


if __name__ == '__main__':
    main()
