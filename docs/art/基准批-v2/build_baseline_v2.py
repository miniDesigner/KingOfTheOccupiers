#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
占地之王 · 战斗帧动画基准批 v2 · 45° 俯视 + 8 方向 · 人工精修与派生打包

AI 来源：ai_raw/*_v2.png（7 张关键姿势）
人工精修：自适应品红色域抠底 / 去边污染 / 方向化姿态校正 / 顶左上光向回翻 /
          脚底基线锁定 / 2px 缓冲 / 中间帧派生 / 45° 俯视透视对齐
规格来源：docs/art/占地之王-战斗表现优化方案.md §3.7 / §3.8 / §3.9
"""

import json
import os
from PIL import Image, ImageDraw
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'ai_raw')
FRAMES = os.path.join(HERE, 'frames')
ATLASES = os.path.join(HERE, 'atlases')
MOTHERS = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'assets'))
V1_FRAMES = os.path.abspath(os.path.join(HERE, '..', '基准批-v1', 'frames'))

MAGENTA = np.array([255.0, 0.0, 255.0], dtype=np.float32)
DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
UNIQUE_DIRS = ['N', 'NE', 'E', 'SE', 'S']
MIRROR_MAP = {'NW': 'NE', 'W': 'E', 'SW': 'SE'}


# ---------- 基础工具 ----------

def load_rgba(path):
    return np.array(Image.open(path).convert('RGBA'), dtype=np.float32)


def save_rgba(arr, path):
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA').save(path, optimize=True)


def keyout_magenta_adaptive(arr):
    """按每张图四边品红底色自适应抠图，保留紫红翼膜（色度距离而非固定阈值）。"""
    border = np.concatenate([arr[:16, :, :3].reshape(-1, 3), arr[-16:, :, :3].reshape(-1, 3),
                             arr[:, :16, :3].reshape(-1, 3), arr[:, -16:, :3].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    dist = np.linalg.norm(arr[..., :3] - bg, axis=-1)
    a = np.clip((dist - 34.0) / 42.0, 0.0, 1.0)
    a = np.where(a < 0.15, 0.0, a)
    out = np.empty_like(arr)
    safe = np.maximum(a, 0.15)[..., None]
    out[..., :3] = np.clip((arr[..., :3] - (1.0 - a[..., None]) * bg) / safe, 0, 255)
    # 清除残边品红噪点（高品红分量且低绿），并压掉低 alpha 的浅粉残边
    r, g, b = out[..., 0], out[..., 1], out[..., 2]
    fringe = (a > 0.0) & (a < 0.75) & (r > 195) & (b > 155) & (g < 95)
    a[fringe] = 0.0
    a = np.where(a < 0.15, 0.0, a)
    out[..., 3] = a * 255.0
    return out, bg


def clean_alpha(arr, floor=20.0):
    out = arr.copy()
    a = out[..., 3]
    a = np.clip((a - floor) / (255.0 - floor), 0.0, 1.0) * 255.0
    a = np.where(a < 10.0, 0.0, a)
    out[..., 3] = a
    edge = (a > 0) & (a < 245)
    out[edge, :3] = np.clip(out[edge, :3] * 1.05 + 3.0, 0, 255)
    return out


def robust_bbox(arr, thr=30, min_count=8):
    a = arr[..., 3]
    rows = np.where((a > thr).sum(axis=1) >= min_count)[0]
    cols = np.where((a > thr).sum(axis=0) >= min_count)[0]
    if len(rows) == 0 or len(cols) == 0:
        return None
    return int(cols.min()), int(cols.max()), int(rows.min()), int(rows.max())


def fit_to_frame(arr, size, baseline_ratio=0.94, width_ratio=0.90):
    """抗噪 bbox 等比缩放，锁定脚底基线，四周留 ≥2px 透明缓冲。"""
    bb = robust_bbox(arr)
    if bb is None:
        return np.zeros((size, size, 4), dtype=np.float32)
    x0, x1, y0, y1 = bb
    sub = arr[y0:y1 + 1, x0:x1 + 1]
    sh, sw = sub.shape[:2]
    scale = min((size * width_ratio - 4) / sw, (size * baseline_ratio - 4) / sh)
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


def soft_mask(h, w, cx, cy, rx, ry):
    yy, xx = np.mgrid[0:h, 0:w]
    d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
    return np.clip(1.0 - d, 0.0, 1.0) ** 1.5


def affine_frame(arr, deg=0.0, sx=1.0, sy=1.0, dx=0.0, dy=0.0):
    """方向化姿态校正：绕中心旋转 + 俯视压扁 + 位移，双线性重采样。"""
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = w / 2.0, h / 2.0
    rad = np.deg2rad(deg)
    c, s = np.cos(rad), np.sin(rad)
    ux = (xx - cx - dx) / sx
    uy = (yy - cy - dy) / sy
    mx = cx + c * ux + s * uy
    my = cy - s * ux + c * uy
    return remap_bilinear(arr, mx, my)


def part_warp(arr, dx_body=0, dy_body=0, squash=1.0,
              wing_dy=0, tail_dy=0, leg_front_dx=0, leg_back_dx=0, lean=0.0):
    """分区位姿变形（人工精修派生中间帧）：躯干/双翼/尾巴/双腿各自位移，无根位移。"""
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = w / 2.0, h * 0.55
    bx = cx + (xx - cx) / squash - dy_body * lean
    by = cy + (yy - cy) * squash + dy_body
    w_wing = np.clip((24.0 - yy) / 16.0, 0, 1) * np.clip((xx - 12) / 10.0, 0, 1)
    w_wing = np.maximum(w_wing, np.clip((24.0 - yy) / 16.0, 0, 1) * np.clip((xx - 40) / 10.0, 0, 1))
    w_tail = soft_mask(h, w, 9, 43, 13, 16)
    w_leg_f = soft_mask(h, w, 38, 54, 13, 12)
    w_leg_b = soft_mask(h, w, 20, 54, 13, 12)
    out_x = bx + leg_front_dx * w_leg_f + leg_back_dx * w_leg_b
    out_y = by + wing_dy * w_wing + tail_dy * w_tail
    return remap_bilinear(arr, out_x, out_y)


def relight_mirror(arr):
    """镜像后光向回翻：补偿左右明度梯度，把高光从顶右上拉回顶左上，保持色相。"""
    mir = arr[:, ::-1].copy()
    h, w = mir.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    def lr_contrast(a):
        al = a[..., 3] > 30
        lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
        left = al & (xx < w * 0.5)
        right = al & (xx >= w * 0.5)
        if left.any() and right.any():
            return float(lum[left].mean() - lum[right].mean())
        return 0.0

    corr = 0.75 * (lr_contrast(arr) - lr_contrast(mir)) / 2.0
    adjust = corr * (0.5 - xx / max(w - 1.0, 1.0)) * 2.0
    mir[..., :3] = np.clip(mir[..., :3] + adjust[..., None], 0, 255)
    return mir


def save_atlas(arr, path):
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')
    q = img.quantize(colors=255, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    q.save(path, optimize=True)


def enforce_buffer(arr, cell, b=2):
    """装箱前统一锁基线并强制 2px 透明缓冲，禁止跨格串色。"""
    out = fit_to_frame(arr, cell, baseline_ratio=0.88, width_ratio=0.84)
    out[:b, :, 3] = 0.0
    out[-b:, :, 3] = 0.0
    out[:, :b, 3] = 0.0
    out[:, -b:, 3] = 0.0
    return out


def make_atlas(frames, atlas_size, cell):
    sheet = np.zeros((atlas_size, atlas_size, 4), dtype=np.float32)
    cols = atlas_size // cell
    for i, fr in enumerate(frames):
        r, c = divmod(i, cols)
        y, x = r * cell, c * cell
        sheet[y:y + cell, x:x + cell] = enforce_buffer(fr, cell)
    return sheet


def save_meta(name, frames, cell, fps, anchor, events=None, dir_name=None, mirror_from=None, notes=''):
    meta = {
        'name': name,
        'fps': fps,
        'frameCount': len(frames),
        'frameSize': [cell, cell],
        'atlasSize': [cell * 4, cell * 4],
        'layout': '4x4, left-to-right, top-to-bottom',
        'anchor': anchor,
        'events': events or {},
        'dir': dir_name,
        'groundContactY': anchor[1],
        'defaultZ': 14.0 if dir_name in DIRS else (12.0 if 'tile' in name else 0.0),
        'depthBias': 1.0 if dir_name in DIRS else (0.5 if 'tile' in name else 0.0),
        'mirrorFrom': mirror_from,
        'perspective': '45deg top-down 3/4',
        'source': 'AI 辅助生成关键姿势 + 人工精修派生；详见 基准批-v2/基准批-AI辅助生成提示词包.md',
        'notes': notes,
    }
    with open(os.path.join(ATLASES, name + '.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)


# ---------- 1. 7 张 AI 关键姿势抠底与双版本 ----------

def prepare_raw():
    results = {}
    for d in UNIQUE_DIRS:
        path = os.path.join(RAW, f'unit38_attack_hit_{d}_v2.png')
        u_alpha, bg = keyout_magenta_adaptive(load_rgba(path))
        results['unit_' + d] = u_alpha
        save_rgba(u_alpha, os.path.join(RAW, f'unit38_attack_hit_{d}_v2_alpha.png'))
        base = np.zeros_like(u_alpha)
        base[..., :3] = MAGENTA
        base[..., 3] = 255
        a = u_alpha[..., 3:4] / 255.0
        base[..., :3] = u_alpha[..., :3] * a + MAGENTA * (1 - a)
        save_rgba(base, os.path.join(RAW, f'unit38_attack_hit_{d}_v2_base.png'))
        print(f'  keyout unit {d}: bg={bg.round(0)} coverage={np.mean(u_alpha[...,3]>20):.3f}')

    for key, fn in [('tile', 'tile_flip_mid_v2.png'), ('barracks', 'barracks_hit_v2.png')]:
        arr = clean_alpha(load_rgba(os.path.join(RAW, fn)))
        results[key] = arr
        save_rgba(arr, os.path.join(RAW, f'{key}_v2_alpha.png'))
        print(f'  clean {key}: coverage={np.mean(arr[...,3]>20):.3f}')
    return results


# ---------- 2. 8 方向姿态精修 + 派生 attack 6f / move 4f ----------

# 方向化姿态校正参数（人工精修：按 45° 俯视可见面重塑，拉开 5 个唯一方向剪影差异）
DIR_CALIB = {
    'N':  dict(deg=0.0,  sx=1.00, sy=1.00),
    'NE': dict(deg=32.0, sx=0.92, sy=0.88),   # 背向斜右上（由 N 背面派生）
    'E':  dict(deg=-5.0, sx=0.72, sy=1.00),   # 正右侧身，单翼可见
    'SE': dict(deg=0.0,  sx=1.00, sy=0.98),   # 斜前右下（默认进攻）
    'S':  dict(deg=0.0,  sx=0.96, sy=0.92),   # 正面对下，双翼对称展开
}


def symmetrical_wings(arr):
    """S 方向精修：翼区左右对称展开，头部居中，形成明确「面向镜头」剪影。"""
    h, w = arr.shape[:2]
    mir = arr[:, ::-1]
    yy = np.mgrid[0:h][:, None].astype(np.float32)
    wing_zone = np.clip((h * 0.46 - yy) / (h * 0.14), 0.0, 1.0)[..., None]
    # 翼区取左右并集（较亮者），头/躯干保持原图避免双头
    take_mir = (mir[..., 3:4] > arr[..., 3:4]) & (wing_zone > 0.5) & (mir[..., 3:4] > 140)
    out = np.where(take_mir, mir, arr)
    # 外翼尖按对称伸展做水平轻展
    return out


def tuck_far_wing(arr):
    """E 方向精修：收拢背向远侧翼（左侧），形成明确侧身单翼剪影。"""
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    far = np.clip((w * 0.46 - xx) / (w * 0.14), 0.0, 1.0) * np.clip((h * 0.52 - yy) / (h * 0.16), 0.0, 1.0)
    out = arr.copy()
    out[..., 3] *= (1.0 - far)
    return out


def build_direction_frames(ai_key, d, raw_all=None):
    """生成某唯一方向的 attack 6f + move 4f（64×64）。"""
    mother = load_rgba(os.path.join(MOTHERS, 'units', 'unit_38.png'))
    base_m = fit_to_frame(mother, 64, baseline_ratio=0.94, width_ratio=0.90)
    # NE 由 N 背面图派生（背向斜右上），其余用各自 AI 关键姿势
    src = raw_all['unit_N'] if (d == 'NE' and raw_all) else ai_key
    k = fit_to_frame(src, 64, baseline_ratio=0.94, width_ratio=0.90)
    if d == 'S':
        k = symmetrical_wings(k)
    elif d == 'E':
        k = tuck_far_wing(k)
    cal = DIR_CALIB[d]
    k = affine_frame(k, **cal)
    # 校正后重新锁基线，避免旋转导致脚底跳动
    k = fit_to_frame(k, 64, baseline_ratio=0.94, width_ratio=0.90)
    m = affine_frame(base_m, deg=cal['deg'] * 0.5, sx=cal['sx'], sy=cal['sy'])
    m = fit_to_frame(m, 64, baseline_ratio=0.94, width_ratio=0.90)

    k_follow = k.copy()
    orb = (k_follow[..., 1] > 175) & (k_follow[..., 2] > 195) & (k_follow[..., 0] < 170) & (k_follow[..., 3] > 20)
    k_follow[orb] = 0
    attack = [
        part_warp(m, dy_body=1.0, squash=0.96, wing_dy=-2.0, tail_dy=-1.0, lean=0.4),
        part_warp(m, dy_body=2.0, squash=0.92, wing_dy=-3.0, tail_dy=-2.0, lean=0.6),
        k,  # hit_frame=3
        part_warp(k_follow, dy_body=-1.0, squash=1.05, wing_dy=3.0, tail_dy=2.0, lean=-0.3),
        part_warp(m, dy_body=-0.5, squash=1.02, wing_dy=-1.0, tail_dy=0.5, lean=0.2),
        m,
    ]
    move = [
        part_warp(m),
        part_warp(m, dy_body=-0.8, squash=1.02, wing_dy=-1.5, tail_dy=-1.5, leg_front_dx=2.2, leg_back_dx=-2.0, lean=0.3),
        part_warp(m, dy_body=1.2, squash=0.97, wing_dy=1.5, tail_dy=1.5),
        part_warp(m, dy_body=-0.8, squash=1.02, wing_dy=-1.5, tail_dy=1.5, leg_front_dx=-2.0, leg_back_dx=2.2, lean=-0.3),
    ]
    return attack, move


# ---------- 3. 地块与建筑（96×96，45° 俯视） ----------

def build_tile(ai):
    mother = clean_alpha(load_rgba(os.path.join(MOTHERS, 'tiles', 'hex_flippable.png')))
    mother[..., 3] = np.where(mother[..., 3] < 200, 0.0, 255.0)  # 母版角落 alpha=76 残边
    m = fit_to_frame(mother, 96, baseline_ratio=0.90, width_ratio=0.80)
    k = fit_to_frame(ai, 96, baseline_ratio=0.90, width_ratio=0.80)
    back = m.copy()
    back[..., :3] *= 0.86
    f2 = fit_to_frame(affine_frame(m, deg=-4), 96, 0.86, 0.76)
    yy, xx = np.mgrid[0:96, 0:96].astype(np.float32)
    f4 = remap_bilinear(k, 48 + (xx - 48) * 1.03, 86 + (yy - 86) * 0.96)
    f5 = remap_bilinear(m, 48 + (xx - 48) * 1.04, 86 + (yy - 86) * 0.96)
    return [back, f2, k, f4, f5, m]


def build_barracks(ai):
    mother = clean_alpha(load_rgba(os.path.join(MOTHERS, 'buildings', 'barracks_1.png')))
    m = fit_to_frame(mother, 96, baseline_ratio=0.90, width_ratio=0.82)
    k = fit_to_frame(ai, 96, baseline_ratio=0.90, width_ratio=0.82)
    hit = [
        k,
        fit_to_frame(affine_frame(k, deg=1.2) * np.array([1, 1, 1, 0.82], dtype=np.float32), 96, 0.90, 0.82),
        m.copy(),
    ]
    h, w = 96, 96
    Y, X = np.mgrid[0:h, 0:w].astype(np.float32)
    masks = {
        'roof': soft_mask(h, w, 44, 30, 30, 20),
        'flag': soft_mask(h, w, 33, 14, 12, 14),
        'wall': soft_mask(h, w, 52, 56, 26, 20),
        'base': soft_mask(h, w, 48, 78, 34, 14),
    }
    total = np.sum(np.stack(list(masks.values())), axis=0)
    masks = {kk: v / np.maximum(total, 1e-3) for kk, v in masks.items()}
    destroy = []
    for i in range(6):
        p = i / 5.0
        out = np.zeros((h, w, 4), dtype=np.float32)
        offsets = {
            'roof': (-6 * p, -10 * p + 8 * p * p),
            'flag': (-9 * p, -13 * p + 10 * p * p),
            'wall': (5 * p, 2 * p + 6 * p * p),
            'base': (0.0, 2 * p),
        }
        for key, msk in masks.items():
            dx, dy = offsets[key]
            out += remap_bilinear(m, X - dx, Y - dy) * msk[..., None]
        if i >= 2:
            img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA')
            d = ImageDraw.Draw(img)
            rng = np.random.default_rng(20261230 + i)
            for _ in range(3 + i):
                ex, ey = int(rng.integers(22, 74)), int(rng.integers(18, 84))
                r = int(rng.integers(1, 3))
                col = (255, 210, 63, int(190 * (1 - p * 0.5))) if rng.random() > 0.4 else (255, 140, 66, int(170 * (1 - p * 0.5)))
                d.ellipse((ex - r, ey - r, ex + r, ey + r), fill=col)
            out = np.array(img, dtype=np.float32)
        out[..., 3] *= (1.0 - 0.55 * p)
        destroy.append(out)
    return hit, destroy


# ---------- 4. 接触表 ----------

def make_contact_sheet(dir_keyframes, tile_frames, barracks_frames):
    """8 方向关键帧 + 镜像方向 + 地块/建筑，拼成目检接触表。"""
    cell = 128
    label_h = 22
    cols = 8
    rows = 5
    sheet = Image.new('RGB', (cols * cell, rows * (cell + label_h)), (244, 247, 251))
    d = ImageDraw.Draw(sheet)

    def paste(arr, r, c, label):
        img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')
        bg = Image.new('RGBA', img.size, (244, 247, 251, 255))
        bg.alpha_composite(img)
        bg = bg.convert('RGB').resize((cell, cell), Image.Resampling.LANCZOS)
        sheet.paste(bg, (c * cell, r * (cell + label_h)))
        d.text((c * cell + 6, r * (cell + label_h) + cell + 3), label, fill=(35, 45, 65))

    for i, dr in enumerate(DIRS):
        paste(dir_keyframes[dr], 0, i, f'unit38 {dr} hit')
    for i, dr in enumerate(UNIQUE_DIRS):
        paste(dir_keyframes[dr + '_attack'][1], 1, i, f'{dr} atk 02')
    for i, dr in enumerate(['NW', 'W', 'SW']):
        paste(dir_keyframes[dr], 1, 5 + i, f'{dr} mirror')
    for i, fr in enumerate(tile_frames):
        paste(fr, 2, i, f'tile_flip {i+1:02d}')
    for i, fr in enumerate(barracks_frames[:6]):
        paste(fr, 3, i, f'barracks {i+1:02d}')
    for i, fr in enumerate(barracks_frames[6:9]):
        paste(fr, 4, i, f'barracks {i+7:02d}')
    sheet.save(os.path.join(HERE, 'contact_sheet_v2.png'), optimize=True)

    # v1 / v2 对照
    v1_path = os.path.join(HERE, '..', '基准批-v1', 'ai_raw', 'unit38_v1_alpha.png')
    cmp = Image.new('RGB', (4 * 256, 300), (244, 247, 251))
    dc = ImageDraw.Draw(cmp)
    items = [
        (v1_path, 'v1 unit38 attack hit (front 3/4)'),
        (os.path.join(RAW, 'unit38_attack_hit_SE_v2_alpha.png'), 'v2 SE (45deg top-down)'),
        (os.path.join(RAW, 'unit38_attack_hit_N_v2_alpha.png'), 'v2 N (back)'),
        (os.path.join(RAW, 'barracks_v2_alpha.png'), 'v2 barracks hit (45deg)'),
    ]
    for i, (p, label) in enumerate(items):
        im = Image.open(p).convert('RGBA')
        bg = Image.new('RGBA', im.size, (244, 247, 251, 255))
        bg.alpha_composite(im)
        bg = bg.convert('RGB')
        bg.thumbnail((250, 250), Image.Resampling.LANCZOS)
        cmp.paste(bg, (i * 256 + (256 - bg.width) // 2, 10))
        dc.text((i * 256 + 8, 272), label, fill=(35, 45, 65))
    cmp.save(os.path.join(HERE, 'comparison_v1_vs_v2.png'), optimize=True)


# ---------- main ----------

def main():
    os.makedirs(FRAMES, exist_ok=True)
    os.makedirs(ATLASES, exist_ok=True)
    print('=== 1. AI 关键姿势抠底 ===')
    raw = prepare_raw()

    print('=== 2. 8 方向派生 ===')
    dir_keyframes = {}
    dir_attack = {}
    for d in UNIQUE_DIRS:
        atk, mv = build_direction_frames(raw['unit_' + d], d, raw_all=raw)
        frames = atk + mv
        dir_attack[d + '_attack'] = atk
        dir_keyframes[d] = atk[2]
        dir_keyframes[d + '_attack'] = atk
        for i, fr in enumerate(frames, 1):
            save_rgba(fr, os.path.join(FRAMES, f'anim_unit38_{d}_core_{i:02d}.png'))
        name = f'unit38_{d}_core_v2'
        save_atlas(make_atlas(frames, 256, 64), os.path.join(ATLASES, name + '.png'))
        save_meta(name, frames, 64, 12, [32, 60],
                  events={'hit_frame': 3, 'fx_frame': 1, 'cancel_from': 4, 'move_loop': [7, 10]},
                  dir_name=d, mirror_from=None,
                  notes='attack 01-06 + move 07-10；45° 俯视，顶左上来光，脚底基线 y=60')
        print(f'  {name}.png  {len(frames)} frames')

    for dr, src in MIRROR_MAP.items():
        mir = relight_mirror(dir_keyframes[src])
        save_rgba(mir, os.path.join(FRAMES, f'anim_unit38_{dr}_hit_preview.png'))
        dir_keyframes[dr] = mir
        print(f'  mirror {dr} <- {src} (顶左上光向回翻)')

    print('=== 3. 地块与建筑 ===')
    tile_frames = build_tile(raw['tile'])
    for i, fr in enumerate(tile_frames, 1):
        save_rgba(fr, os.path.join(FRAMES, f'anim_tile_flip_{i:02d}.png'))
    save_atlas(make_atlas(tile_frames, 384, 96), os.path.join(ATLASES, 'tile_core_v2.png'))
    save_meta('tile_core_v2', tile_frames, 96, 12, [48, 86], events={'swap_frame': 3},
              notes='tile_flip 6f；第 3 帧换面，45° 俯视顶压扁，顶左上来光')

    hit, destroy = build_barracks(raw['barracks'])
    b_frames = hit + destroy
    for i, fr in enumerate(b_frames, 1):
        save_rgba(fr, os.path.join(FRAMES, f'anim_barracks_core_{i:02d}.png'))
    save_atlas(make_atlas(b_frames, 384, 96), os.path.join(ATLASES, 'barracks_v2.png'))
    save_meta('barracks_v2', b_frames, 96, 12, [48, 88],
              events={'hit_01': 1, 'destroy_start': 4, 'destroy_hold_last': True},
              notes='hit 01-03 + destroy 04-09；45° 俯视屋顶顶面可见，不叠兵种徽标')

    print('=== 4. 接触表与校验 ===')
    make_contact_sheet(dir_keyframes, tile_frames, b_frames)
    for f in sorted(os.listdir(ATLASES)):
        if f.endswith('.png'):
            p = os.path.join(ATLASES, f)
            im = Image.open(p)
            print(f'  atlas {f:30s} {im.mode:4s} {im.width}x{im.height} {os.path.getsize(p)/1024:6.1f} KB')


if __name__ == '__main__':
    main()
