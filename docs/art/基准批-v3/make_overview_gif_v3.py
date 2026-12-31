# -*- coding: utf-8 -*-
"""基准批 v3：把幼龙 8 方向 × 攻击/振翅 共 16 段动画拼成一张总览动图。

用法：python docs/art/基准批-v3/make_overview_gif_v3.py
产出：docs/art/基准批-v3/anim_overview_v3.gif（复用 tools/anim_overview_gif.py）
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'tools'))

from anim_overview_gif import make_overview_gif  # noqa: E402

ANIM = os.path.join(ROOT, 'assets', 'units', 'anim')
OUT = os.path.join(HERE, 'anim_overview_v3.gif')

DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

# 行=方向，列=攻击 / 振翅（图集帧序：0-5 攻击，6-11 振翅）
CLIPS = []
for d in DIRS:
    key = f'unit38_{d}_core_v2'
    CLIPS.append(dict(label=f'{d} · 攻击 attack', sub='f0–f5 · 6f · 500ms', key=key,
                      start=0, count=6, ms=83, loop=False))
    CLIPS.append(dict(label=f'{d} · 振翅 move', sub='f6–f11 · 6f 循环 · 12fps', key=key,
                      start=6, count=6, ms=83, loop=True))


def main():
    make_overview_gif(
        OUT, CLIPS, ANIM,
        cell=64, cols=2, tile=150,
        title='占地之王 · 基准批 v3 幼龙 8 方向逐帧动画（16 段同时播放 · 12fps）',
        subtitle='每格 6 帧独立绘制，单帧 64×64 / 4×4 图集；左列攻击、右列振翅',
    )


if __name__ == '__main__':
    main()
