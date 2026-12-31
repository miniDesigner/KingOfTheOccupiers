# -*- coding: utf-8 -*-
"""基准批 v4：把本批全部动画拼成「一张图」总览动图（同时播放、循环）。

用法：python docs/art/基准批-v4/make_overview_gif_v4.py
产出：docs/art/基准批-v4/anim_overview_v4.gif
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'tools'))

from anim_overview_gif import make_overview_gif  # noqa: E402

ANIM = os.path.join(ROOT, 'assets', 'units', 'anim')
OUT = os.path.join(HERE, 'anim_overview_v4.gif')

# label, 副标题(留空自动生成), 图集 key, 起始帧, 帧数, 单帧时长 ms, 是否循环
CLIPS = [
    dict(label='金矿 · 落子 build', key='bld_mine_core_v2', start=0, count=6, ms=83, loop=False),
    dict(label='地块 · 易主 capture', key='tile_core_v2', start=6, count=4, ms=83, loop=False),
    dict(label='地块 · 可翻微光 idle', key='tile_core_v2', start=10, count=4, ms=110, loop=True),
    dict(label='兵营 · 落子 build', key='bld_barracks_1_core_v2', start=0, count=6, ms=83, loop=False),
    dict(label='兵营 · 受击 hit', key='bld_barracks_1_core_v2', start=6, count=3, ms=70, loop=False),
    dict(label='兵营 · 摧毁 destroy', key='bld_barracks_1_core_v2', start=9, count=6, ms=83, loop=False),
    dict(label='箭塔 · 开火 fire', key='building_fx_v2', start=0, count=8, ms=83, loop=False),
    dict(label='金矿产出波 · produce', key='building_fx_v2', start=8, count=8, ms=83, loop=False),
    dict(label='大本营 · 落子 build', key='bld_hq_ally_core_v2', start=0, count=6, ms=83, loop=False),
]


def main():
    make_overview_gif(
        OUT, CLIPS, ANIM,
        cell=96, cols=3, tile=168,
        title='占地之王 · 基准批 v4 动画总览（9 段同时播放 · 12fps · 单帧 96² 4×4 图集）',
        subtitle='地块 tile_core_v2 14f ｜ 建筑基座 bld_<key>_core_v2 15f ×48 ｜ 特效 building_fx_v2 16f ｜ 翻格 3D 翻转见 flip3d_preview.png',
    )


if __name__ == '__main__':
    main()
