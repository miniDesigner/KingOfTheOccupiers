#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
占地之王 · 战斗帧动画 基准批 v3 · 幼龙 unit_38 · 8 方向逐帧动画（真关键姿势）

输入：docs/art/基准批-v3/ai_raw/unit38_<DIR>_{move,attack}_sheet_v3*.png
      （AI 生成 3×2=6 格精灵图，纯绿幕 #00FF00 底色；每方向 6 帧振翅 + 6 帧攻击）
处理：绿幕色度抠底（保留粉紫翼膜）→ 投影切分 6 格 → 方向内统一缩放（不随帧脉动）
      → 基线 y=60 对齐 → 4×4 图集（12 帧，64×64/帧，256 图集）
输出：
  assets/units/anim/unit38_<DIR>_core_v2.png   （覆盖原资源键，尺寸不变）
  docs/art/基准批-v3/atlases/unit38_<DIR>_core_v2.{png,json}
  docs/art/基准批-v3/contact_sheet_v3.png      （8 方向 × 12 帧目检）
"""

import json
import os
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
BASELINE = 60       # 脚底/腹部最低基线（元数据 anchor[1] / groundContactY）
BUFFER = 2

# 8 方向各自独立出图（NW/W/SW 不再由 NE/E/SE 镜像派生，避免高光变成顶右上）
DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

SRC = {
    'N':  ('unit38_N_move_sheet_v3b.png',  'unit38_N_attack_sheet_v3.png'),
    'NE': ('unit38_NE_move_sheet_v3.png',  'unit38_NE_attack_sheet_v3.png'),
    'E':  ('unit38_E_move_sheet_v3c.png',  'unit38_E_attack_sheet_v3c.png'),
    'SE': ('unit38_SE_move_sheet_v3.png',  'unit38_SE_attack_sheet_v3.png'),
    'S':  ('unit38_S_move_sheet_v3b.png',  'unit38_S_attack_sheet_v3b.png'),
    'SW': ('unit38_SW_move_sheet_v3.png',  'unit38_SW_attack_sheet_v3.png'),
    'W':  ('unit38_W_move_sheet_v3.png',   'unit38_W_attack_sheet_v3.png'),
    'NW': ('unit38_NW_move_sheet_v3.png',  'unit38_NW_attack_sheet_v3.png'),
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


def build_direction(d):
    move_file, attack_file = SRC[d]
    move_rgba = keyout_green(np.array(Image.open(os.path.join(RAW, move_file)).convert('RGBA'), dtype=np.float32))
    attack_rgba = keyout_green(np.array(Image.open(os.path.join(RAW, attack_file)).convert('RGBA'), dtype=np.float32))
    move_frames = split_frames(move_rgba)
    attack_frames = split_frames(attack_rgba)
    assert len(move_frames) == 6, f'{d} move frames={len(move_frames)}'
    assert len(attack_frames) == 6, f'{d} attack frames={len(attack_frames)}'
    allf = attack_frames + move_frames
    scale = compute_scale(allf)
    packed = scale_and_pack(allf, scale)
    # 4×4 图集，12 帧行优先
    sheet = np.zeros((ATLAS, ATLAS, 4), dtype=np.float32)
    for i, fr in enumerate(packed):
        r, c = divmod(i, GRID)
        sheet[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL] = fr
    return sheet, packed, scale


def main():
    os.makedirs(OUT_ATLAS, exist_ok=True)
    os.makedirs(ASSET_ANIM, exist_ok=True)
    previews = {}
    for d in DIRS:
        sheet, packed, scale = build_direction(d)
        previews[d] = packed
        img = Image.fromarray(np.clip(sheet, 0, 255).astype(np.uint8), 'RGBA')
        # 运行时图集：调色板量化控制体积（与既有管线一致）
        q = img.quantize(colors=255, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        name = f'unit38_{d}_core_v2'
        q.save(os.path.join(ASSET_ANIM, name + '.png'), optimize=True)
        q.save(os.path.join(OUT_ATLAS, name + '.png'), optimize=True)
        meta = {
            'name': name,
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
            'source': 'AI 辅助生成逐帧关键姿势（3×2 精灵图）→ 绿幕抠底/切帧/统一缩放/基线对齐；详见 基准批-v3/README.md',
            'notes': 'attack 01-06 + move 07-12；每帧为独立绘制的姿势（非同一立绘的程序变形）；顶左上来光；脚底基线 y=60',
        }
        with open(os.path.join(OUT_ATLAS, name + '.json'), 'w', encoding='utf-8') as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        print(f'{d}: scale={scale:.4f} bytes={os.path.getsize(os.path.join(ASSET_ANIM, name + ".png"))}')

    # 目检接触表：8 方向 × 12 帧（全部为独立图集，无运行时镜像）
    all_dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
    pad = 2
    cw = CELL * 2
    sheet = Image.new('RGB', (12 * cw, len(all_dirs) * (cw + 18)), (244, 247, 251))
    dr = ImageDraw.Draw(sheet)
    for ri, d in enumerate(all_dirs):
        frs = previews[d]
        for ci in range(12):
            fr = frs[ci]
            img = Image.fromarray(np.clip(fr, 0, 255).astype(np.uint8), 'RGBA')
            bg = Image.new('RGBA', img.size, (26, 32, 44, 255))
            bg.alpha_composite(img)
            sheet.paste(bg.convert('RGB').resize((cw - pad, cw - pad), Image.Resampling.NEAREST),
                        (ci * cw, ri * (cw + 18)))
        dr.text((6, ri * (cw + 18) + cw + 2), f'unit38 {d} (independent atlas, 12f)', fill=(35, 45, 65))
    sheet.save(os.path.join(HERE, 'contact_sheet_v3.png'), optimize=True)
    print('contact sheet saved')


if __name__ == '__main__':
    main()
