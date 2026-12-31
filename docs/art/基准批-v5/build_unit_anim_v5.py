#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
占地之王 · 战斗帧动画 基准批 v5 · 其余兵种 8 方向逐帧动画（本批首个：unit_01 剑士）

管线与基准批 v3（unit_38 幼龙）完全一致，脚本泛化为「任意兵种 × 8 方向」：
  输入：docs/art/基准批-v5/ai_raw/unit<NN>_<DIR>_{move,attack}_sheet_v5*.png
        （AI 生成 3×2=6 格精灵图，纯绿幕 #00FF00 底色；每方向 6 帧移动 + 6 帧攻击）
  处理：绿幕色度抠底 → 投影切分 6 格 → 方向内统一缩放（不随帧脉动）
        → 基线 y=60 对齐 → 4×4 图集（12 帧，64×64/帧，256 图集）
  输出：
    assets/units/anim/unit<NN>_<DIR>_core_v2.png   （运行时图集）
    docs/art/基准批-v5/atlases/unit<NN>_<DIR>_core_v2.{png,json}
    docs/art/基准批-v5/contact_sheet_unit<NN>.png  （8 方向 × 12 帧目检）
    docs/art/基准批-v5/unit<NN>_frames.json        （每方向打包后的 12 帧 bbox/scale，供预览脚本拼 GIF）

用法：
  python docs/art/基准批-v5/build_unit_anim_v5.py            # 处理 UNITS 里全部已配置兵种
  python docs/art/基准批-v5/build_unit_anim_v5.py 1          # 只处理 unit_01
"""

import json
import os
import sys
from PIL import Image, ImageDraw
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'ai_raw')
OUT_ATLAS = os.path.join(HERE, 'atlases')
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
ASSET_ANIM = os.path.join(ROOT, 'assets', 'units', 'anim')

CELL = 64
GRID = 4
ATLAS = CELL * GRID  # 256
FPS = 12
BASELINE = 60       # 脚底最低基线（元数据 anchor[1] / groundContactY）
BUFFER = 2

DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

# 兵种配置：unitId -> { name, 中文名, SRC: {dir: (move 文件, attack 文件)} }
# 每批 5 个兵种沿用 config/deployables.json 的 units 顺序编号（1 剑士 / 2 弓手 / 3 枪兵 / 4 斥候 / 5 民兵 …）
UNITS = {
    1: {
        'name': 'swordsman',
        'label': '剑士',
        'SRC': {
            'N':  ('unit01_N_move_sheet_v5.png',    'unit01_N_attack_sheet_v5b.png'),
            'NE': ('unit01_NE_move_sheet_v5d.png',  'unit01_NE_attack_sheet_v5.png'),
            'E':  ('unit01_E_move_sheet_v5.png',    'unit01_E_attack_sheet_v5.png'),
            'SE': ('unit01_SE_move_sheet_v5c.png',  'unit01_SE_attack_sheet_v5.png'),
            'S':  ('unit01_S_move_sheet_v5.png',    'unit01_S_attack_sheet_v5.png'),
            'SW': ('unit01_SW_move_sheet_v5.png',   'unit01_SW_attack_sheet_v5.png'),
            'W':  ('unit01_W_move_sheet_v5.png',    'unit01_W_attack_sheet_v5.png'),
            'NW': ('unit01_NW_move_sheet_v5.png',   'unit01_NW_attack_sheet_v5.png'),
        },
    },
}


# ---------- 绿幕抠底（色度：g 明显高于 max(r,b) 即背景） ----------

def keyout_green(arr):
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    score = g - np.maximum(r, b)
    # score>=60 纯背景；<=10 纯前景；中间为抗锯齿过渡
    a = np.clip((60.0 - score) / (60.0 - 10.0), 0.0, 1.0)
    out = arr.copy()
    out[..., 3] = a * 255.0
    # 去绿溢：半透明边缘把 G 压回 max(R,B)，避免绿边
    edge = (a > 0.02) & (a < 0.98)
    out[..., 1] = np.where(edge, np.minimum(g, np.maximum(r, b)), g)
    # 清理孤立噪点（alpha 极低）
    out[..., 3] = np.where(out[..., 3] < 12.0, 0.0, out[..., 3])
    return out


# ---------- 投影切帧（3 列 × 2 行） ----------

def bands(flags, min_gap=8):
    out, start, gap = [], None, 0
    for i, v in enumerate(flags):
        if v:
            if start is None:
                start = i
            gap = 0
        else:
            if start is not None:
                gap += 1
                if gap >= min_gap:
                    out.append((start, i - gap + 1))
                    start, gap = None, 0
    if start is not None:
        out.append((start, len(flags) - 1))
    return out


def split_frames(rgba):
    mask = rgba[..., 3] > 60
    rb = bands(mask.any(axis=1))
    rb = [b for b in rb if b[1] - b[0] > 60]
    frames = []
    for (y0, y1) in rb:
        sub = mask[y0:y1 + 1]
        cb = bands(sub.any(axis=0))
        cb = [c for c in cb if c[1] - c[0] > 60]
        for (x0, x1) in cb:
            cell = np.zeros_like(rgba)
            cell[y0:y1 + 1, x0:x1 + 1] = rgba[y0:y1 + 1, x0:x1 + 1]
            frames.append(cell)
    return frames


def bbox_of(rgba, thr=60):
    m = rgba[..., 3] > thr
    ys, xs = np.where(m)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())


def crop_bbox(rgba):
    bb = bbox_of(rgba)
    x0, x1, y0, y1 = bb
    return rgba[y0:y1 + 1, x0:x1 + 1], bb


def scale_and_pack(frames, scale, cell=CELL, baseline=BASELINE):
    """按统一 scale 缩放后写入 cell，水平按 bbox 中心、底部贴基线。"""
    out = []
    for fr in frames:
        sub, _ = crop_bbox(fr)
        sh, sw = sub.shape[:2]
        nw, nh = max(1, int(round(sw * scale))), max(1, int(round(sh * scale)))
        img = Image.fromarray(np.clip(sub, 0, 255).astype(np.uint8), 'RGBA')
        img = img.resize((nw, nh), Image.Resampling.LANCZOS)
        sub2 = np.array(img, dtype=np.float32)
        canvas = np.zeros((cell, cell, 4), dtype=np.float32)
        ox = int(round((cell - nw) / 2))
        oy = baseline - nh
        ox = max(BUFFER, min(cell - BUFFER - nw, ox))
        oy = max(BUFFER, min(cell - BUFFER - nh, oy))
        canvas[oy:oy + nh, ox:ox + nw] = sub2
        out.append(canvas)
    return out


def compute_scale(frames, fill=0.94):
    max_w = max(bbox_of(f)[1] - bbox_of(f)[0] + 1 for f in frames)
    max_h = max(bbox_of(f)[3] - bbox_of(f)[2] + 1 for f in frames)
    return (CELL * fill) / max(max_w, max_h)


def build_direction(unit_id, d, move_file, attack_file):
    move_rgba = keyout_green(np.array(Image.open(os.path.join(RAW, move_file)).convert('RGBA'), dtype=np.float32))
    attack_rgba = keyout_green(np.array(Image.open(os.path.join(RAW, attack_file)).convert('RGBA'), dtype=np.float32))
    move_frames = split_frames(move_rgba)
    attack_frames = split_frames(attack_rgba)
    assert len(move_frames) == 6, f'unit{unit_id:02d} {d} move frames={len(move_frames)} (src={move_file})'
    assert len(attack_frames) == 6, f'unit{unit_id:02d} {d} attack frames={len(attack_frames)} (src={attack_file})'
    allf = attack_frames + move_frames
    scale = compute_scale(allf)
    packed = scale_and_pack(allf, scale)
    # 4×4 图集，12 帧行优先
    sheet = np.zeros((ATLAS, ATLAS, 4), dtype=np.float32)
    for i, fr in enumerate(packed):
        r, c = divmod(i, GRID)
        sheet[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL] = fr
    return sheet, packed, scale, (move_file, attack_file)


def build_unit(unit_id):
    cfg = UNITS[unit_id]
    prefix = f'unit{unit_id:02d}'
    os.makedirs(OUT_ATLAS, exist_ok=True)
    os.makedirs(ASSET_ANIM, exist_ok=True)
    previews = {}
    frames_meta = {}
    for d in DIRS:
        move_file, attack_file = cfg['SRC'][d]
        sheet, packed, scale, srcs = build_direction(unit_id, d, move_file, attack_file)
        previews[d] = packed
        img = Image.fromarray(np.clip(sheet, 0, 255).astype(np.uint8), 'RGBA')
        # 运行时图集：调色板量化控制体积（与既有管线一致）
        q = img.quantize(colors=255, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        name = f'{prefix}_{d}_core_v2'
        q.save(os.path.join(ASSET_ANIM, name + '.png'), optimize=True)
        q.save(os.path.join(OUT_ATLAS, name + '.png'), optimize=True)
        meta = {
            'name': name,
            'unitId': unit_id,
            'unit': cfg['name'],
            'fps': FPS,
            'frameCount': 12,
            'frameSize': [CELL, CELL],
            'atlasSize': [ATLAS, ATLAS],
            'layout': '4x4, left-to-right, top-to-bottom',
            'anchor': [32, BASELINE],
            'events': {'fx_frame': 2, 'hit_frame': 3, 'cancel_from': 4, 'move_loop': [6, 12]},
            'dir': d,
            'groundContactY': BASELINE,
            'defaultZ': 14.0,
            'depthBias': 1.0,
            'mirrorFrom': None,
            'perspective': '45deg top-down 3/4',
            'attackFrames': 6,
            'moveFrames': 6,
            'moveStart': 6,
            'source': 'AI 辅助生成逐帧关键姿势（3×2 精灵图）→ 绿幕抠底/切帧/统一缩放/基线对齐；详见 基准批-v5/README.md',
            'notes': 'attack 01-06 + move 07-12；每帧为独立绘制的姿势（非同一立绘的程序变形）；顶左上来光；脚底基线 y=60',
        }
        with open(os.path.join(OUT_ATLAS, name + '.json'), 'w', encoding='utf-8') as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        frames_meta[d] = {
            'move': srcs[0],
            'attack': srcs[1],
            'scale': round(float(scale), 6),
            'bytes': os.path.getsize(os.path.join(ASSET_ANIM, name + '.png')),
        }
        print(f'{prefix} {d}: scale={scale:.4f} bytes={frames_meta[d]["bytes"]}')

    with open(os.path.join(HERE, f'{prefix}_frames.json'), 'w', encoding='utf-8') as f:
        json.dump({'unitId': unit_id, 'unit': cfg['name'], 'label': cfg['label'], 'dirs': frames_meta},
                  f, ensure_ascii=False, indent=2)

    # 目检接触表：8 方向 × 12 帧（全部为独立图集，无运行时镜像）
    pad = 2
    cw = CELL * 2
    sheet = Image.new('RGB', (12 * cw, len(DIRS) * (cw + 18)), (244, 247, 251))
    dr = ImageDraw.Draw(sheet)
    for ri, d in enumerate(DIRS):
        frs = previews[d]
        for ci in range(12):
            fr = frs[ci]
            img = Image.fromarray(np.clip(fr, 0, 255).astype(np.uint8), 'RGBA')
            bg = Image.new('RGBA', img.size, (26, 32, 44, 255))
            bg.alpha_composite(img)
            sheet.paste(bg.convert('RGB').resize((cw - pad, cw - pad), Image.Resampling.NEAREST),
                        (ci * cw, ri * (cw + 18)))
        dr.text((6, ri * (cw + 18) + cw + 2),
                f'{prefix} {cfg["name"]} {d} (independent atlas, 12f)', fill=(35, 45, 65))
    out_cs = os.path.join(HERE, f'contact_sheet_{prefix}.png')
    sheet.save(out_cs, optimize=True)
    print(f'contact sheet saved: {out_cs}')


def main():
    ids = [int(a) for a in sys.argv[1:] if a.isdigit()] or sorted(UNITS.keys())
    for uid in ids:
        assert uid in UNITS, f'unit{uid:02d} 尚未配置 SRC'
        build_unit(uid)


if __name__ == '__main__':
    main()
