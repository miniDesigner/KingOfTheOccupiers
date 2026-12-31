#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
占地之王 · 战斗帧动画基准批 v1 · 人工精修与派生打包脚本

AI 来源：ai_raw/unit38_attack_hit_v1.png、tile_flip_mid_v1.png、barracks_hit_v1.png
人工精修：抠品红底 / 去边污染 / 脚底基线锁定 / 2px 缓冲 / 中间帧姿态派生 / 色值校正
规格来源：docs/art/占地之王-战斗表现优化方案.md §3.7 / §3.8（12fps）
"""

import json
import math
import os
from PIL import Image, ImageDraw
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'ai_raw')
FRAMES = os.path.join(HERE, 'frames')
ATLASES = os.path.join(HERE, 'atlases')
MOTHERS = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'assets'))

MAGENTA = np.array([255.0, 0.0, 255.0], dtype=np.float32)


# ---------- 基础工具 ----------

def load_rgba(path):
    return np.array(Image.open(path).convert('RGBA'), dtype=np.float32)


def save_rgba(arr, path):
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA').save(path, optimize=True)


def keyout_magenta_chroma(arr, bg):
    """按品红背景色域抠图并去色污染（人工精修：保留紫红翼膜，去品红残边）。"""
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    m = np.minimum(np.minimum((r - 192.0) / 12.0, (b - 172.0) / 12.0), (72.0 - g) / 12.0)
    a = 1.0 - np.clip(m, 0.0, 1.0)
    a = np.where(a < 0.05, 0.0, a)
    out = np.empty_like(arr)
    safe = np.maximum(a, 0.15)[..., None]
    out[..., :3] = np.clip((arr[..., :3] - (1.0 - a[..., None]) * bg) / safe, 0, 255)
    out[..., 3] = a * 255.0
    return out


def clean_alpha(arr, floor=20.0):
    """原生透明图清边：去低 alpha 噪点与暗边。"""
    out = arr.copy()
    a = out[..., 3]
    a = np.clip((a - floor) / (255.0 - floor), 0.0, 1.0) * 255.0
    a = np.where(a < 10.0, 0.0, a)
    out[..., 3] = a
    # 半透明像素轻微提亮，避免黑边残留；清除品红底残边
    edge = (a > 0) & (a < 245)
    r, g, b = out[..., 0], out[..., 1], out[..., 2]
    fringe = edge & (r > 200) & (b > 180) & (g < 70)
    out[fringe, 3] = 0.0
    edge = (out[..., 3] > 0) & (out[..., 3] < 245)
    out[edge, :3] = np.clip(out[edge, :3] * 1.06 + 4.0, 0, 255)
    return out


def clean_mother_tile(arr):
    """hex_flippable.png 母版角落带 alpha=76 的浅蓝边框，人工精修清除（双峰分布以 200 为界）。"""
    out = arr.copy()
    out[..., 3] = np.where(out[..., 3] < 200, 0.0, 255.0)
    return out


def fit_to_frame(arr, size, baseline_ratio=0.94, width_ratio=0.90, flip_x=False):
    """按抗噪 alpha bbox 等比缩放并锁定脚底基线，四周留 ≥2px 透明缓冲。"""
    a = arr[..., 3]
    rows = np.where((a > 30).sum(axis=1) >= 8)[0]
    cols = np.where((a > 30).sum(axis=0) >= 8)[0]
    if len(rows) == 0 or len(cols) == 0:
        return np.zeros((size, size, 4), dtype=np.float32)
    x0, x1, y0, y1 = int(cols.min()), int(cols.max()), int(rows.min()), int(rows.max())
    sub = arr[y0:y1 + 1, x0:x1 + 1]
    if flip_x:
        sub = sub[:, ::-1]
    sh, sw = sub.shape[:2]
    max_w = size * width_ratio - 4
    max_h = size * baseline_ratio - 4
    scale = min(max_w / sw, max_h / sh)
    nw, nh = max(1, int(round(sw * scale))), max(1, int(round(sh * scale)))
    img = Image.fromarray(np.clip(sub, 0, 255).astype(np.uint8), 'RGBA')
    img = img.resize((nw, nh), Image.Resampling.LANCZOS)
    sub = np.array(img, dtype=np.float32)
    canvas = np.zeros((size, size, 4), dtype=np.float32)
    ox = max(2, int(round((size - nw) / 2)))
    oy = max(2, int(round(size * baseline_ratio - nh)))
    canvas[oy:oy + nh, ox:ox + nw] = sub
    return canvas


def remap_bilinear(arr, mx, my):
    h, w = arr.shape[:2]
    x0 = np.floor(mx).astype(np.int32)
    y0 = np.floor(my).astype(np.int32)
    x1, y1 = x0 + 1, y0 + 1
    wx = (mx - x0)[..., None]
    wy = (my - y0)[..., None]
    x0c, x1c = np.clip(x0, 0, w - 1), np.clip(x1, 0, w - 1)
    y0c, y1c = np.clip(y0, 0, h - 1), np.clip(y1, 0, h - 1)
    out = (arr[y0c, x0c] * (1 - wx) * (1 - wy)
           + arr[y0c, x1c] * wx * (1 - wy)
           + arr[y1c, x0c] * (1 - wx) * wy
           + arr[y1c, x1c] * wx * wy)
    valid = (x0 >= 0) & (y0 >= 0) & (x1 < w) & (y1 < h)
    out[~valid] = 0
    return out


def blend(a, b, t):
    return a * (1 - t) + b * t


def soft_mask(h, w, cx, cy, rx, ry):
    yy, xx = np.mgrid[0:h, 0:w]
    d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
    return np.clip(1.0 - d, 0.0, 1.0) ** 1.5


def part_warp(arr, dx_body=0, dy_body=0, squash=1.0,
              wing_dy=0, tail_dy=0, leg_front_dx=0, leg_back_dx=0, lean=0.0):
    """分区位姿变形（人工精修派生中间帧）：躯干/双翼/尾巴/双腿各自位移，无根位移。"""
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = w / 2.0, h * 0.55
    # 躯干全局压缩 + 轻微倾斜
    bx = cx + (xx - cx) / squash - dy_body * lean
    by = cy + (yy - cy) * squash + dy_body
    # 局部权重（平滑过渡，避免接缝）
    w_wing = np.clip((24.0 - yy) / 16.0, 0, 1) * np.clip((xx - 12) / 10.0, 0, 1)
    w_wing = np.maximum(w_wing, np.clip((24.0 - yy) / 16.0, 0, 1) * np.clip((xx - 40) / 10.0, 0, 1))
    w_tail = soft_mask(h, w, 9, 43, 13, 16)
    w_leg_f = soft_mask(h, w, 38, 54, 13, 12)
    w_leg_b = soft_mask(h, w, 20, 54, 13, 12)
    out_x = bx + leg_front_dx * w_leg_f + leg_back_dx * w_leg_b
    out_y = by + wing_dy * w_wing + tail_dy * w_tail
    return remap_bilinear(arr, out_x, out_y)


def rotate_center(arr, deg):
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')
    r = img.rotate(deg, resample=Image.Resampling.BICUBIC, expand=False)
    return np.array(r, dtype=np.float32)


def save_atlas(arr, path):
    """图集统一 PNG-8 调色板量化（目标 ≤40 KB/张，保留透明通道）。"""
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')
    q = img.quantize(colors=255, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    q.save(path, optimize=True)


def make_atlas(frames, atlas_size, cell):
    sheet = np.zeros((atlas_size, atlas_size, 4), dtype=np.float32)
    cols = atlas_size // cell
    for i, fr in enumerate(frames):
        r, c = divmod(i, cols)
        y, x = r * cell, c * cell
        sheet[y:y + cell, x:x + cell] = fr
    return sheet


def save_meta(name, frames, cell, fps, anchor, events=None, notes=''):
    meta = {
        'name': name,
        'fps': fps,
        'frameCount': len(frames),
        'frameSize': [cell, cell],
        'atlasSize': [cell * 4, cell * 4],
        'layout': '4x4, left-to-right, top-to-bottom',
        'anchor': anchor,
        'events': events or {},
        'source': 'AI 辅助生成关键姿势 + 人工精修派生；详见 基准批-AI辅助生成提示词包.md',
        'notes': notes,
    }
    with open(os.path.join(ATLASES, name + '.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)


# ---------- 1. 抠底与双版本 ----------

def prepare_raw():
    results = {}
    # unit38: 品红纯底 → 以四角中位数为真实底色抠图
    u = load_rgba(os.path.join(RAW, 'unit38_attack_hit_v1.png'))
    border = np.concatenate([u[:12, :, :3].reshape(-1, 3), u[-12:, :, :3].reshape(-1, 3),
                             u[:, :12, :3].reshape(-1, 3), u[:, -12:, :3].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    u_alpha = keyout_magenta_chroma(u, bg)
    results['unit38'] = u_alpha

    # tile / barracks: 原生透明底，清理低 alpha 噪点
    t = clean_alpha(load_rgba(os.path.join(RAW, 'tile_flip_mid_v1.png')))
    b = clean_alpha(load_rgba(os.path.join(RAW, 'barracks_hit_v1.png')))
    results['tile'] = t
    results['barracks'] = b

    for key, arr in results.items():
        save_rgba(arr, os.path.join(RAW, key + '_v1_alpha.png'))
        # 纯色底复核版（#FF00FF 合成，保留可复核双版本）
        base = np.zeros_like(arr)
        base[..., :3] = MAGENTA
        base[..., 3] = 255
        a = arr[..., 3:4] / 255.0
        base[..., :3] = arr[..., :3] * a + MAGENTA * (1 - a)
        save_rgba(base, os.path.join(RAW, key + '_v1_base.png'))
    return results, bg


# ---------- 2. 兵种 unit_38：attack 6f + move 4f（64×64） ----------

def build_unit38(ai):
    mother = load_rgba(os.path.join(MOTHERS, 'units', 'unit_38.png'))
    m = fit_to_frame(mother, 64, baseline_ratio=0.94, width_ratio=0.90)
    k = fit_to_frame(ai, 64, baseline_ratio=0.94, width_ratio=0.90)

    # attack 6f：预备2f（母版姿态重绘）→ 出手1f（AI 锚点，hit_frame=3）→ 收招3f（单源变形，禁止跨姿态 alpha 叠加产生重影）
    k_follow = k.copy()
    # 第 4 帧：能量弹已脱手，双翼展开回位
    orb = (k_follow[..., 1] > 175) & (k_follow[..., 2] > 195) & (k_follow[..., 0] < 170) & (k_follow[..., 3] > 20)
    k_follow[orb] = 0
    attack = [
        part_warp(m, dy_body=1.0, squash=0.96, wing_dy=-2.0, tail_dy=-1.0, lean=0.4),
        part_warp(m, dy_body=2.0, squash=0.92, wing_dy=-3.0, tail_dy=-2.0, lean=0.6),
        k,
        part_warp(k_follow, dy_body=-1.0, squash=1.05, wing_dy=3.0, tail_dy=2.0, lean=-0.3),
        part_warp(m, dy_body=-0.5, squash=1.02, wing_dy=-1.0, tail_dy=0.5, lean=0.2),
        m,
    ]
    # move 4f：悬停步态循环，左右步对称、无根位移、脚底基线固定
    move = [
        part_warp(m, dy_body=0.0, squash=1.00, wing_dy=0.0, tail_dy=0.0, leg_front_dx=0.0, leg_back_dx=0.0),
        part_warp(m, dy_body=-0.8, squash=1.02, wing_dy=-1.5, tail_dy=-1.5, leg_front_dx=2.2, leg_back_dx=-2.0, lean=0.3),
        part_warp(m, dy_body=1.2, squash=0.97, wing_dy=1.5, tail_dy=1.5, leg_front_dx=0.0, leg_back_dx=0.0),
        part_warp(m, dy_body=-0.8, squash=1.02, wing_dy=-1.5, tail_dy=1.5, leg_front_dx=-2.0, leg_back_dx=2.2, lean=-0.3),
    ]
    return attack, move


# ---------- 3. 地块：tile_flip 6f（96×96） ----------

def build_tile(ai):
    mother = clean_mother_tile(load_rgba(os.path.join(MOTHERS, 'tiles', 'hex_flippable.png')))
    m = fit_to_frame(mother, 96, baseline_ratio=0.90, width_ratio=0.80)
    k = fit_to_frame(ai, 96, baseline_ratio=0.90, width_ratio=0.80)

    back = m.copy()
    back[..., :3] *= 0.86  # 背面压暗，不换主色
    f2 = fit_to_frame(rotate_center(m, -4), 96, 0.86, 0.76)
    # 落地缓冲：单源变形，避免跨姿态 alpha 叠加重影
    yy, xx = np.mgrid[0:96, 0:96].astype(np.float32)
    f4 = remap_bilinear(k, 48 + (xx - 48) * 1.03, 86 + (yy - 86) * 0.96)
    f5 = m.copy()
    sweep = ((xx + yy) > 92) & ((xx + yy) < 124) & (f5[..., 3] > 80)
    f5[sweep, :3] = np.clip(f5[sweep, :3] * 0.85 + np.array([38, 30, 8], dtype=np.float32), 0, 255)
    frames = [back, f2, k, f4, f5, m]
    return frames


# ---------- 4. 建筑：barracks hit 3f + destroy 6f（96×96） ----------

def build_barracks(ai):
    mother = load_rgba(os.path.join(MOTHERS, 'buildings', 'barracks_1.png'))
    m = fit_to_frame(mother, 96, baseline_ratio=0.93, width_ratio=0.86)
    k = fit_to_frame(ai, 96, baseline_ratio=0.93, width_ratio=0.86)

    f2 = k.copy()
    # 闪光衰减（保留轮廓不透明，仅收敛明黄高光）
    yellow = (f2[..., 0] > 180) & (f2[..., 1] > 130) & (f2[..., 2] < 130)
    f2[yellow, :3] *= np.array([0.92, 0.90, 0.96], dtype=np.float32)
    hit = [
        k,
        rotate_center(f2, 1.2),
        m.copy(),
    ]
    # 细裂纹（轻型，不用硬黑描边）
    yy, xx = np.mgrid[0:96, 0:96]
    crack = ((np.abs(xx - (58 + 0.25 * (yy - 52))) < 0.9) & (yy > 52) & (yy < 74)) | \
            ((np.abs(xx - (44 - 0.3 * (yy - 50))) < 0.8) & (yy > 50) & (yy < 66))
    crack = crack & (m[..., 3] > 80)
    hit[2][crack, :3] = hit[2][crack, :3] * 0.72
    hit[2][..., :3] = np.clip(hit[2][..., :3] * 1.04 + np.array([3, 2, 0], dtype=np.float32), 0, 255)

    # destroy 6f：硬性分区块体崩裂（无软遮罩重影）+ 余烬消散
    h, w = 96, 96
    Y, X = np.mgrid[0:h, 0:w].astype(np.float32)
    flag_m = (Y < 28) & (X < 46)
    roof_m = (~flag_m) & (Y < 50)
    base_m = (Y >= 76)
    wall_m = (~flag_m) & (~roof_m) & (~base_m)
    masks = {'flag': flag_m, 'roof': roof_m, 'wall': wall_m, 'base': base_m}

    destroy = []
    for i in range(6):
        p = i / 5.0
        out = np.zeros((h, w, 4), dtype=np.float32)
        offsets = {
            'flag': (-7 * p, -12 * p + 6 * p * p),
            'roof': (-4 * p, -8 * p + 11 * p * p),
            'wall': (5 * p, 1 * p + 7 * p * p),
            'base': (0.0, 2 * p),
        }
        for key, msk in masks.items():
            dx, dy = offsets[key]
            warped = remap_bilinear(m, X - dx, Y - dy)
            out[msk] = warped[msk]
        # 裂纹随进度加深
        out[crack, :3] *= (1.0 - 0.35 * p)
        # 余烬/尘点（明黄 + 活力橙，不盖判定区）
        if i >= 2:
            img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA')
            d = ImageDraw.Draw(img)
            rng = np.random.default_rng(20261230 + i)
            for _ in range(3 + i):
                ex = int(rng.integers(22, 74))
                ey = int(rng.integers(18, 84))
                r = int(rng.integers(1, 3))
                col = (255, 210, 63, int(190 * (1 - p * 0.5))) if rng.random() > 0.4 else (255, 140, 66, int(170 * (1 - p * 0.5)))
                d.ellipse((ex - r, ey - r, ex + r, ey + r), fill=col)
            out = np.array(img, dtype=np.float32)
        out[..., 3] *= (1.0 - 0.45 * p)
        destroy.append(out)
    return hit, destroy


# ---------- 5. 输出帧与图集 ----------

def main():
    os.makedirs(FRAMES, exist_ok=True)
    os.makedirs(ATLASES, exist_ok=True)
    raw, bg = prepare_raw()
    print('unit38 实测底色:', np.round(bg, 1))

    u_atk, u_move = build_unit38(raw['unit38'])
    t_flip = build_tile(raw['tile'])
    b_hit, b_destroy = build_barracks(raw['barracks'])

    groups = [
        ('anim_unit38_attack', u_atk, 64, {'fx_frame': 1, 'hit_frame': 3, 'sfx_frame': 3, 'cancel_from': 4}),
        ('anim_unit38_move', u_move, 64, {'loop_start': 1, 'loop_end': 4}),
        ('anim_tile_flip', t_flip, 96, {'face_swap_frame': 3, 'duration_ms': 500}),
        ('anim_barracks_hit', b_hit, 96, {'hit_frame': 1, 'duration_ms': 250}),
        ('anim_barracks_destroy', b_destroy, 96, {'hold_last': True, 'duration_ms': 500}),
    ]
    for name, frames, cell, events in groups:
        for i, fr in enumerate(frames, 1):
            save_rgba(fr, os.path.join(FRAMES, '%s_%02d_v1.png' % (name, i)))
        print('%-24s %d 帧 @ %dx%d' % (name, len(frames), cell, cell))

    atlases = [
        ('unit38_attack_v1', u_atk, 256, 64, {'anchor': 'foot/belly baseline y=60', 'events': groups[0][3]}),
        ('unit38_move_v1', u_move, 256, 64, {'anchor': 'foot/belly baseline y=60', 'events': groups[1][3]}),
        ('tile_core_v1', t_flip, 384, 96, {'anchor': 'hex center + bottom shadow y=86', 'events': groups[2][3]}),
        ('barracks_v1', b_hit + b_destroy, 384, 96, {'anchor': 'stone base y=89', 'events': {'hit': groups[3][3], 'destroy': groups[4][3]}}),
    ]
    for name, frames, size, cell, info in atlases:
        sheet = make_atlas(frames, size, cell)
        save_atlas(sheet, os.path.join(ATLASES, name + '.png'))
        save_meta(name, frames, cell, 12, info['anchor'], info['events'])
        print('图集 %-18s %dx%d  %d 帧' % (name, size, size, len(frames)))

    # 接触表：5 组 × 最大 6 帧，缩略图测试
    thumb = 96
    cols = 6
    rows = len(groups)
    canvas = Image.new('RGB', (cols * thumb, rows * (thumb + 22)), (234, 248, 255))
    draw = ImageDraw.Draw(canvas)
    for r, (name, frames, cell, _) in enumerate(groups):
        draw.text((6, r * (thumb + 22) + 4), '%s (%d f)' % (name, len(frames)), fill=(22, 48, 79))
        for c, fr in enumerate(frames):
            im = Image.fromarray(np.clip(fr, 0, 255).astype(np.uint8), 'RGBA')
            im = im.resize((thumb - 8, thumb - 8), Image.Resampling.LANCZOS)
            tile = Image.new('RGBA', (thumb, thumb), (234, 248, 255, 255))
            tile.alpha_composite(im, (4, 4))
            canvas.paste(tile.convert('RGB'), (c * thumb, r * (thumb + 22) + 22))
    canvas.save(os.path.join(HERE, 'contact_sheet.png'), optimize=True)
    print('接触表已生成:', os.path.join(HERE, 'contact_sheet.png'))


if __name__ == '__main__':
    main()
