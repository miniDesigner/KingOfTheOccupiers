#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
占地之王 · 战斗帧动画补齐（基准批 v4）
地块易主/待机 + 4 类建筑基座 build/hit/destroy + 箭塔开火/产出呼吸

纯程序化派生（无 AI 生图，0 credits）：
  · 母版取自 assets/buildings/*.png（312² → 96² 直接等比缩放，保持与静态图同一画布占比，
    运行时 72px 覆盖无位移跳变）与现有 tile_core_v2.png 的 tile_flip 6 帧（原样沿用）。
  · 与 基准批-v2 的 build_baseline_v2.py 同一套 45° 俯视 / 顶左上来光 / 透明底语言。

产物（写入 assets/units/anim/）：
  tile_core_v2.png       14 帧：0-5 tile_flip（沿用）｜6-9 tile_capture（易主扫光）｜10-13 tile_idle（边缘微光呼吸）
  building_fx_v2.png     16 帧：0-7 fire（箭塔开火爆光，爆心=帧中心）｜8-15 produce（产出微光呼吸，锚点=帧中心）
  bld_<key>_core_v2.png  15 帧：0-5 build（棋子落到棋盘：空中缩降→触地压扁→回弹落定）
                          ｜6-8 hit（闪+后仰+裂纹）｜9-14 destroy（棋子破碎：裂成 12 块碎块分离旋转+爆光+余烬淡出）
                         key ∈ barracks_1..4 / barracks_unit_01..40 / tower / mine / hq_ally / hq_enemy（48 张）

元数据 JSON → docs/art/基准批-v4/atlases/；接触表与预览 GIF → docs/art/基准批-v4/。
复现：python docs/art/基准批-v4/build_tile_building_anim.py
"""

import json
import math
import os

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
MOTHERS = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'assets'))
BUILDINGS = os.path.join(MOTHERS, 'buildings')
ANIM_OUT = os.path.join(MOTHERS, 'units', 'anim')
ATLASES = os.path.join(HERE, 'atlases')

CELL = 96
ATLAS = 384
FPS = 12
HEX_FLATTEN = 0.7071

BUILDING_KEYS = (
    [f'barracks_{i}' for i in range(1, 5)]
    + [f'barracks_unit_{i:02d}' for i in range(1, 41)]
    + ['tower', 'mine', 'hq_ally', 'hq_enemy']
)

FIRE_COL = (255, 210, 63)
ORANGE = (255, 140, 66)
WARM_WHITE = (255, 246, 222)
DUST = (238, 228, 205)
CRACK = (58, 36, 19)


# ---------- 基础工具 ----------

def load_rgba(path):
    return np.array(Image.open(path).convert('RGBA'), dtype=np.float32)


def save_atlas(sheet, path):
    img = Image.fromarray(np.clip(sheet, 0, 255).astype(np.uint8), 'RGBA')
    q = img.quantize(colors=255, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    q.save(path, optimize=True)


def pack_atlas(frames):
    sheet = np.zeros((ATLAS, ATLAS, 4), dtype=np.float32)
    for i, fr in enumerate(frames):
        r, c = divmod(i, 4)
        sheet[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL] = fr
    return sheet


def bbox_of(arr, thr=30):
    ys, xs = np.where(arr[..., 3] > thr)
    if len(ys) == 0:
        return None
    return int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())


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


def resample_affine(arr, sx=1.0, sy=1.0, cx=48.0, cy=48.0, dx=0.0, dy=0.0, deg=0.0):
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    rad = math.radians(deg)
    c, s = math.cos(rad), math.sin(rad)
    ux = (xx - cx - dx) / sx
    uy = (yy - cy - dy) / sy
    mx = cx + c * ux + s * uy
    my = cy - s * ux + c * uy
    return remap_bilinear(arr, mx, my)


def shift(arr, dx, dy):
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return remap_bilinear(arr, xx - dx, yy - dy)


def over(src, dst):
    """src over dst（float RGBA 0..255）"""
    sa = src[..., 3:4] / 255.0
    da = dst[..., 3:4] / 255.0
    oa = sa + da * (1 - sa)
    rgb = np.where(oa > 1e-4, (src[..., :3] * sa + dst[..., :3] * da * (1 - sa)) / np.maximum(oa, 1e-4), 0.0)
    out = np.empty_like(dst)
    out[..., :3] = rgb
    out[..., 3:4] = oa * 255.0
    return out


def stamp_disc(arr, cx, cy, r, col, alpha, soft=1.0):
    """在 RGBA 画布上叠一枚柔边圆点（只算局部窗口）。"""
    if alpha <= 0.004 or r <= 0:
        return
    h, w = arr.shape[:2]
    x0, x1 = max(0, int(cx - r - 2)), min(w, int(cx + r + 3))
    y0, y1 = max(0, int(cy - r - 2)), min(h, int(cy + r + 3))
    if x0 >= x1 or y0 >= y1:
        return
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
    m = np.clip((r - d) / max(soft, 1e-3), 0.0, 1.0) * alpha
    if m.max() <= 0:
        return
    a_s = m[..., None]
    sub = arr[y0:y1, x0:x1]
    a_d = sub[..., 3:4] / 255.0
    oa = a_s + a_d * (1 - a_s)
    sub[..., :3] = (np.array(col, np.float32) * a_s + sub[..., :3] * a_d * (1 - a_s)) / np.maximum(oa, 1e-4)
    sub[..., 3:4] = oa * 255.0


def flash_mix(arr, col, k):
    out = arr.copy()
    m = out[..., 3] > 8
    out[..., :3] = np.where(m[..., None], out[..., :3] * (1 - k) + np.array(col, np.float32) * k, out[..., :3])
    return out


# ---------- 建筑母版：312² → 96²（保持静态图画布占比） ----------

def load_building96(key):
    arr = load_rgba(os.path.join(BUILDINGS, key + '.png'))
    arr[..., 3] = np.where(arr[..., 3] < 8, 0.0, arr[..., 3])
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA').resize((CELL, CELL), Image.Resampling.LANCZOS)
    out = np.array(img, dtype=np.float32)
    out[..., 3] = np.where(out[..., 3] < 6, 0.0, out[..., 3])
    return out


# ---------- 建筑 build（6f）：棋子落到棋盘——空中缩降 + 触地压扁 + 回弹落定 ----------

def ellipse_soft(arr, cx, cy, rx, ry, col, alpha, soft=0.7):
    """在 RGBA 画布上叠一枚柔边椭圆（地面落点阴影），只算包围窗口。"""
    if alpha <= 0.004 or rx <= 0 or ry <= 0:
        return
    h, w = arr.shape[:2]
    x0, x1 = max(0, int(cx - rx - 2)), min(w, int(cx + rx + 3))
    y0, y1 = max(0, int(cy - ry - 2)), min(h, int(cy + ry + 3))
    if x0 >= x1 or y0 >= y1:
        return
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    d = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
    m = np.clip((1.0 - d) / soft, 0.0, 1.0) ** 1.4 * alpha
    if m.max() <= 0:
        return
    a_s = m[..., None]
    sub = arr[y0:y1, x0:x1]
    a_d = sub[..., 3:4] / 255.0
    oa = a_s + a_d * (1 - a_s)
    sub[..., :3] = (np.array(col, np.float32) * a_s + sub[..., :3] * a_d * (1 - a_s)) / np.maximum(oa, 1e-4)
    sub[..., 3:4] = oa * 255.0


# (sx, sy, dy, bodyAlpha, 落点阴影 rx, ry, alpha)
# 画布只有 96²、建筑占满 88px 高，所以“从上方落下”用「缩小 + 上移 + 落地放大」的透视组合表达：
# f0~f2 悬空（小、高、阴影大而虚）→ f3 触地压扁（sx 胀、sy 压，阴影最实）→ f4 回弹 → f5 落定（= 静态图，逐像素一致）
BUILD_STEPS = [
    (0.88, 0.88, -11.0, 0.86, 28.0, 8.6, 0.16),
    (0.93, 0.93, -7.0, 0.95, 26.0, 8.0, 0.20),
    (0.97, 0.97, -3.2, 1.00, 24.0, 7.4, 0.24),
    (1.04, 0.90, 0.0, 1.00, 26.0, 7.4, 0.30),
    (0.985, 1.045, -1.6, 1.00, 22.5, 6.6, 0.12),
    (1.00, 1.00, 0.0, 1.00, 0.0, 0.0, 0.0),
]


def build_frames(base, seed):
    rng = np.random.default_rng(seed)
    bb = bbox_of(base)
    x0, x1, y0, y1 = bb
    cx = (x0 + x1) * 0.5

    # 落地微尘：底边左右两侧向外撒（f3 起、f4 扩散、f5 消失）
    dust = []
    for _ in range(7):
        side = -1.0 if rng.random() < 0.5 else 1.0
        dust.append((cx + side * rng.uniform(0.30, 0.46) * (x1 - x0),
                     y1 - rng.uniform(0.0, 2.5),
                     side * rng.uniform(7.0, 15.0),
                     rng.uniform(2.0, 5.5),
                     rng.uniform(1.0, 2.0)))

    frames = []
    for i, (sx, sy, dy, alpha, srx, sry, sa) in enumerate(BUILD_STEPS):
        if srx <= 0 and sx == 1.0 and sy == 1.0 and dy == 0.0 and alpha == 1.0:
            frames.append(base.copy())          # f5 落定：与静态图逐像素一致
            continue
        fr = np.zeros_like(base)
        if srx > 0:                             # 地面落点阴影：悬空大而虚 → 触地最实 → 回弹变淡
            ellipse_soft(fr, cx, y1 - 2.0, srx, sry, (12, 18, 30), sa, soft=0.75)
        body = resample_affine(base, sx=sx, sy=sy, cx=cx, cy=float(y1), dx=0.0, dy=dy)
        body[..., 3] *= alpha
        fr = over(body, fr)
        if i == 3:                              # 触地：微尘起
            for (px, py, vx, vy, r) in dust:
                stamp_disc(fr, px, py, r, DUST, 0.55, soft=1.2)
        elif i == 4:                            # 回弹：微尘扩散变淡
            for (px, py, vx, vy, r) in dust:
                stamp_disc(fr, px + vx * 0.5, py - vy * 0.55, r * 0.85, DUST, 0.30, soft=1.2)
        frames.append(fr)
    return frames


# ---------- 建筑 hit（3f）：明黄闪 + 后仰 + 裂纹 + 回位 ----------

def add_cracks(arr, seed):
    bb = bbox_of(arr)
    if bb is None:
        return arr
    x0, x1, y0, y1 = bb
    lay = Image.new('RGBA', (CELL, CELL), (0, 0, 0, 0))
    dr = ImageDraw.Draw(lay)
    rng = np.random.default_rng(seed)
    cx, cy = (x0 + x1) * 0.5, y0 + (y1 - y0) * 0.42
    for _ in range(3):
        x, y = cx + rng.uniform(-6, 6), cy + rng.uniform(-4, 4)
        ang = rng.uniform(0, 2 * math.pi)
        pts = [(x, y)]
        for _s in range(4):
            ang += rng.uniform(-0.7, 0.7)
            step = rng.uniform(4, 8)
            x = min(max(x + math.cos(ang) * step, x0 + 1), x1 - 1)
            y = min(max(y + math.sin(ang) * step, y0 + 1), y1 - 1)
            pts.append((x, y))
        dr.line(pts, fill=(CRACK[0], CRACK[1], CRACK[2], 200), width=1)
    larr = np.array(lay, dtype=np.float32)
    larr[..., 3] *= (arr[..., 3] > 30)
    return over(larr, arr)


def hit_frames(base, seed):
    bb = bbox_of(base)
    x0, x1, y0, y1 = bb
    cx = (x0 + x1) * 0.5
    # 帧0：明黄闪 + 向右后仰
    f0 = resample_affine(base, sx=1.03, sy=1.02, cx=cx, cy=y1, dx=2.0, dy=-1.0, deg=1.6)
    f0 = flash_mix(f0, FIRE_COL, 0.42)
    rng = np.random.default_rng(seed + 7)
    for _ in range(5):
        stamp_disc(f0, cx + rng.uniform(-0.35, 0.35) * (x1 - x0), y0 + rng.uniform(0.1, 0.6) * (y1 - y0),
                   rng.uniform(1.0, 2.0), FIRE_COL if rng.random() > 0.35 else WARM_WHITE, 0.8, soft=0.8)
    # 帧1：余闪 + 细裂纹 + 半回位
    f1 = resample_affine(base, sx=1.01, sy=1.005, cx=cx, cy=y1, dx=0.8, dy=-0.3, deg=0.7)
    f1 = flash_mix(f1, FIRE_COL, 0.15)
    f1 = add_cracks(f1, seed)
    return [f0, f1, base.copy()]


# ---------- 建筑 destroy（6f）：棋子破碎——整栋裂成 12 块碎块分离旋转 + 爆光碎屑 + 余骸淡出 ----------

def destroy_frames(base, seed):
    rng = np.random.default_rng(seed)
    bb = bbox_of(base)
    x0, x1, y0, y1 = bb
    cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    yy, xx = np.mgrid[0:CELL, 0:CELL].astype(np.float32)

    # Voronoi 碎裂：3×4 抖动种子把建筑切成 12 块不规则碎片（比规则网格更像脆性破碎）
    COLS, ROWS = 3, 4
    seeds = []
    for r in range(ROWS):
        for c in range(COLS):
            seeds.append((
                x0 + (c + 0.5 + rng.uniform(-0.30, 0.30)) * (x1 - x0) / COLS,
                y0 + (r + 0.5 + rng.uniform(-0.30, 0.30)) * (y1 - y0) / ROWS,
            ))
    N = len(seeds)
    D = np.stack([(xx - sx) ** 2 + (yy - sy) ** 2 for (sx, sy) in seeds], axis=0)
    order = np.argsort(D, axis=0)
    d1 = np.take_along_axis(D, order[0:1], axis=0)[0]
    d2 = np.take_along_axis(D, order[1:2], axis=0)[0]
    gap = np.sqrt(d2) - np.sqrt(d1)        # 0 = 块边界，越大越深入块内部
    lab = order[0]
    base_a = base[..., 3] > 30

    blocks = []
    for i in range(N):
        m = np.where(lab == i, np.clip(gap / 1.0, 0.0, 1.0), 0.0).astype(np.float32)
        if int((base_a & (m > 0.3)).sum()) < 12:
            continue        # 与建筑无交集的空块跳过
        wsum = float(m.sum()) + 1e-6
        bcx = float((m * xx).sum() / wsum)      # 块质心（旋转 / 运动中心）
        bcy = float((m * yy).sum() / wsum)
        ddx, ddy = bcx - cx, bcy - cy
        nrm = math.hypot(ddx, ddy) + 9.0
        spd = float(rng.uniform(0.80, 1.25))
        blocks.append(dict(
            mask=m, cx=bcx, cy=bcy,
            # 离中心越远飞得越快（向外放射）；画布只有 96²，位移量按画布边距收紧
            vx=float(ddx / nrm) * 12.0 * spd + float(rng.uniform(-2.0, 2.0)),
            vy=float(ddy / nrm) * 5.0 * spd + float(rng.uniform(-5.0, 0.5)),
            # 外侧块旋转大（±42°）、中轴块旋转小（±20°），避免整栋“平移”
            rot=float(rng.uniform(-1.0, 1.0)) * (42.0 if abs(ddx) > 6 else 20.0),
            shrink=float(rng.uniform(0.80, 0.94)),
            ground=float(min(CELL - 3.0, y1 + rng.uniform(-4.0, 3.0))),
        ))

    sparks = []
    for _ in range(16):
        ang = float(rng.uniform(0.0, 2 * math.pi))
        spd = float(rng.uniform(10.0, 26.0))
        sparks.append(dict(x=float(rng.uniform(x0 + 6, x1 - 6)), y=float(rng.uniform(y0 + 6, y1 - 6)),
                           vx=math.cos(ang) * spd, vy=math.sin(ang) * spd - 8.0,
                           r=float(rng.uniform(0.9, 2.0)),
                           col=WARM_WHITE if rng.random() > 0.45 else ORANGE))
    dust = []
    for _ in range(9):
        dust.append(dict(x=float(rng.uniform(x0 + 4, x1 - 4)),
                         y=float(rng.uniform(y0 + 0.35 * (y1 - y0), y1 - 2)),
                         vx=float(rng.uniform(-14.0, 14.0)),
                         vy=float(rng.uniform(-6.0, 3.0)),
                         r=float(rng.uniform(1.6, 3.2))))

    def render(p):
        out = np.zeros_like(base)
        q = p ** 1.35
        for b in blocks:
            py = b['vy'] * q + 26.0 * q * q                      # 初速 + 重力
            if b['cy'] + py > b['ground']:
                py = b['ground'] - b['cy']                       # 落到地面就停（堆积在底部）
            sc = 1.0 - (1.0 - b['shrink']) * p
            src = base.copy()
            src[..., 3] *= b['mask']
            piece = resample_affine(src, sx=sc, sy=sc, cx=b['cx'], cy=b['cy'],
                                    dx=b['vx'] * q, dy=py, deg=b['rot'] * q)
            out = over(piece, out)
        return out

    # 帧间整体衰减由 RenderSystem 再接管（其 720ms 尾段 fade），这里只做温和收敛
    BODY_ALPHA = [1.0, 0.98, 0.92, 0.82, 0.62, 0.40]
    frames = []
    for i in range(6):
        p = i / 5.0
        fr = base.copy() if i == 0 else render(p)   # f0 仍是完整棋子（裂纹+白闪），f1 起才分成碎块
        if i == 0:      # 击碎瞬间：裂纹 + 强白闪
            fr = add_cracks(fr, seed + 31)
            fr = flash_mix(fr, WARM_WHITE, 0.40)
        elif i == 1:    # 碎块刚分离：余闪 + 中心爆光
            fr = flash_mix(fr, WARM_WHITE, 0.20)
        elif i == 2:
            fr = flash_mix(fr, WARM_WHITE, 0.07)
        if i <= 2:      # 碎心爆光（中心暖白，逐帧收）
            stamp_disc(fr, cx, cy, 14.0 - 3.5 * i, WARM_WHITE, [0.75, 0.55, 0.25][i], soft=7.0)
        if i >= 1:      # 碎屑火星：向四周飞散 + 重力
            for sp in sparks:
                ex = sp['x'] + sp['vx'] * p
                ey = sp['y'] + sp['vy'] * p + 26.0 * p * p
                stamp_disc(fr, ex, ey, sp['r'] * (1.0 - 0.4 * p), sp['col'],
                           0.85 * (1 - p) ** 1.1, soft=0.9)
        if i >= 2:      # 底部尘土渐起
            qd = (i - 1) / 4.0
            for d in dust:
                stamp_disc(fr, d['x'] + d['vx'] * qd, d['y'] + d['vy'] * qd, d['r'] * (1.0 + qd * 0.8),
                           DUST, 0.30 * (1.0 - qd * 0.6), soft=1.6)
        fr[..., 3] *= BODY_ALPHA[i]
        frames.append(fr)
    return frames


def radial_field(cx, cy):
    yy, xx = np.mgrid[0:CELL, 0:CELL].astype(np.float32)
    dx, dy = xx - cx, yy - cy
    return np.sqrt(dx * dx + dy * dy), np.arctan2(dy, dx)


def add_layer(fr, mask, col):
    """把纯色光层按 mask(0..1) 以 source-over 叠到 RGBA 帧上。"""
    m = np.clip(mask, 0.0, 1.0)[..., None]
    a_d = fr[..., 3:4] / 255.0
    oa = m + a_d * (1 - m)
    fr[..., :3] = (np.array(col, np.float32) * m + fr[..., :3] * a_d * (1 - m)) / np.maximum(oa, 1e-4)
    fr[..., 3:4] = oa * 255.0


def fire_frames():
    """透明底 96 帧 ×8：箭塔开火爆光，爆心固定在帧中心 (48,48)（运行时按塔尖定位并放大绘制）。

    帧序：0 聚气 → 1 起爆 → 2 全爆星芒 → 3 冲击环+火花 → 4 衰减 → 5 余焰+烟 → 6 烟淡 → 7 散尽。
    设计硬约束：全爆帧峰值 alpha=255 且白热核 ≥15px（96 帧内），最大照明半径 44px ——
    保证 72px 塔图上以 lighter 叠 110px 时肉眼一眼可见（旧版仅 12~30px / 平均 alpha 11，实机几乎看不见）。
    """
    cx, cy = 48.0, 48.0
    d, ang = radial_field(cx, cy)
    rng = np.random.default_rng(20261231)
    sparks = []
    for k in range(12):
        sa = k * (2 * math.pi / 12) + rng.uniform(-0.22, 0.22)
        sparks.append((sa, rng.uniform(16, 27), rng.uniform(1.2, 2.4)))
    smokes = [(k * 1.047 + rng.uniform(-0.3, 0.3), rng.uniform(5, 15), rng.uniform(7, 12)) for k in range(6)]

    # 核心半径, 光晕半径, 星芒长, 星芒强度, 整体强度, 环半径, 环宽, 环强度, 烟强度
    specs = [
        (3.5, 11.0, 0.0, 0.00, 0.55, 0.0, 0.0, 0.00, 0.00),   # 0 聚气
        (7.5, 21.0, 15.0, 0.60, 0.85, 10.0, 1.6, 0.50, 0.00),  # 1 起爆
        (15.5, 44.0, 34.0, 1.00, 1.00, 21.0, 3.2, 0.85, 0.00),  # 2 全爆
        (11.5, 40.0, 30.0, 0.85, 0.92, 31.0, 2.6, 0.60, 0.05),  # 3 冲击环+火花
        (6.0, 33.0, 22.0, 0.55, 0.72, 39.0, 2.2, 0.34, 0.12),  # 4 衰减
        (2.5, 24.0, 14.0, 0.30, 0.50, 45.0, 1.8, 0.16, 0.26),  # 5 余焰+烟
        (0.0, 15.0, 0.0, 0.00, 0.26, 0.0, 0.0, 0.00, 0.22),   # 6 烟淡
        (0.0, 7.0, 0.0, 0.00, 0.12, 0.0, 0.0, 0.00, 0.10),   # 7 散尽
    ]
    frames = []
    for i, (r_core, r_glow, r_ray, k_ray, k_all, r_ring, w_ring, k_ring, k_smoke) in enumerate(specs):
        glow = np.clip(1.0 - d / r_glow, 0.0, 1.0) ** 1.9
        core = np.clip(1.0 - d / r_core, 0.0, 1.0) ** 1.1 if r_core > 0 else np.zeros_like(d)
        if r_ray > 0:
            spikes = np.maximum(0.0, np.cos(ang * 5.0 + 0.35)) ** 6.0
            ray = np.clip(1.0 - d / r_ray, 0.0, 1.0) ** 1.7 * spikes * k_ray
        else:
            ray = np.zeros_like(d)
        a = np.clip(glow * 0.80 + ray * 0.90 + core, 0.0, 1.0) * k_all

        hot = np.clip(core + ray * 0.65, 0.0, 1.0)[..., None]
        rgb = np.array(ORANGE, np.float32) * (1 - hot) + np.array(FIRE_COL, np.float32) * hot
        white = np.clip(core * 1.35 - 0.25, 0.0, 1.0)[..., None]
        rgb = rgb * (1 - white) + np.array(WARM_WHITE, np.float32) * white

        fr = np.zeros((CELL, CELL, 4), np.float32)
        fr[..., :3] = rgb
        fr[..., 3] = a * 255.0

        # 冲击环：随帧外扩并变淡
        if r_ring > 0:
            ring = np.exp(-((d - r_ring) ** 2) / (2.0 * (w_ring * 0.62) ** 2)) * k_ring
            add_layer(fr, ring, (255, 240, 190))

        # 烟：后期成团上飘
        if k_smoke > 0.01:
            ts = (i - 3) / 4.0
            for (sa, sr, srad) in smokes:
                px = cx + math.cos(sa) * (sr + 10.0 * ts)
                py = cy + math.sin(sa) * (sr + 6.0 * ts) - 6.0 * ts
                stamp_disc(fr, px, py, srad * (0.55 + 0.55 * ts), (186, 194, 208), k_smoke, soft=srad * 0.75)

        # 火花：自第 2 帧起向外飞散
        if i >= 2:
            t = (i - 2) / 5.0
            for k, (sa, sr, srad) in enumerate(sparks):
                dist = sr * (0.35 + 1.15 * (1.0 - (1.0 - t) ** 2))
                px = cx + math.cos(sa) * dist
                py = cy + math.sin(sa) * dist + 7.0 * t * t
                col = WARM_WHITE if k % 2 == 0 else FIRE_COL
                stamp_disc(fr, px, py, srad * (1.0 - 0.45 * t), col, 0.95 * (1.0 - t) ** 1.2, soft=0.8)
                if t < 0.55:  # 短拖尾
                    stamp_disc(fr, cx + math.cos(sa) * dist * 0.72, cy + math.sin(sa) * dist * 0.72,
                               srad * 0.7, FIRE_COL, 0.35 * (1.0 - t), soft=0.9)
        frames.append(fr)
    return frames


def produce_frames():
    """透明底 96 帧 ×8（循环）：通用产出微光——暖金光池呼吸 + 4 粒上升光尘，锚点为帧中心 (48,48)。

    旧版峰值 alpha 仅 0.23、渲染再乘 0.5 且叠在金色建筑上 → 实机完全看不出；
    新版光池半径 34×11（96 帧内）、琥珀色 (255,168,64) + 峰值 alpha 0.56，
    配合渲染端 lighter 混合在石砖上读作「暖金呼吸」而不是白光团。
    """
    yy, xx = np.mgrid[0:CELL, 0:CELL].astype(np.float32)
    frames = []
    for i in range(8):
        ph = i / 8.0
        pulse = 0.5 - 0.5 * math.cos(ph * 2 * math.pi)        # 0→1→0 呼吸
        rx = 30.0 + 6.0 * pulse                               # 光池随呼吸扩缩
        ry = 9.5 + 2.2 * pulse
        fi = np.zeros((CELL, CELL, 4), np.float32)
        # 1) 光池（横向椭圆，中心下移 6px 贴近建筑底座）
        pool = np.exp(-(((xx - 48.0) / rx) ** 2 + ((yy - 54.0) / ry) ** 2) * 1.5)
        # 2) 光池内芯：更暖更亮
        inner = np.exp(-(((xx - 48.0) / 15.0) ** 2 + ((yy - 54.0) / 4.6) ** 2) * 1.6)
        base_a = pool * (0.18 + 0.24 * pulse) + inner * (0.12 + 0.20 * pulse)
        base_a = np.clip(base_a, 0.0, 0.56)
        k = inner * 0.8                                     # 越靠内芯越偏亮黄
        fi[..., 0] = 255.0
        fi[..., 1] = 168.0 + 40.0 * k + 14.0 * pulse
        fi[..., 2] = 64.0 + 56.0 * k + 22.0 * pulse
        fi[..., 3] = base_a * 255.0
        # 3) 上升光尘：4 粒相位错开（自光池向上飘，正弦横摆）
        for j in range(4):
            t = (ph + j * 0.25) % 1.0
            px = 48.0 + math.sin((t * 2.0 + j * 0.7) * 3.1) * (7.0 + j * 2.6)
            py = 56.0 - t * 40.0
            a = math.sin(t * math.pi) ** 0.8 * 0.9
            rad = 2.8 * (1.0 - 0.35 * t)
            stamp_disc(fi, px, py, rad, (255, 238, 176) if j % 2 == 0 else (255, 206, 112), min(1.0, a * 1.1), soft=0.85)
        frames.append(fi)
    return frames


# ---------- 地块 capture 4f / idle 4f（透明底光效，96 帧内按六边形几何裁剪） ----------

def hex_mask(inset=0.0, outline=False, width=2.4):
    im = Image.new('L', (CELL, CELL), 0)
    dr = ImageDraw.Draw(im)
    rx = 48.0 - inset
    ry = rx * HEX_FLATTEN
    pts = []
    for i in range(6):
        a = math.pi / 3 * i + math.pi / 6
        pts.append((48.0 + rx * math.cos(a), 48.0 + ry * math.sin(a)))
    if outline:
        dr.line(pts + [pts[0]], fill=255, width=max(1, int(round(width))))
    else:
        dr.polygon(pts, fill=255)
    return np.array(im, dtype=np.float32) / 255.0


def tile_capture_frames():
    """透明底：暖白斜向扫光自左上扫到右下 + 六边形亮边，叠在已翻格石砖上。"""
    mask = hex_mask()
    edge = hex_mask(inset=1.5, outline=True, width=2.6)
    yy, xx = np.mgrid[0:CELL, 0:CELL].astype(np.float32)
    diag = (xx + yy * 0.62) / 1.2     # 0..~110
    frames = []
    specs = [
        (-6.0, 12.0, 0.58, 0.55),
        (30.0, 12.0, 0.84, 0.95),
        (68.0, 13.0, 0.56, 0.70),
        (110.0, 16.0, 0.12, 0.30),
    ]
    for c, w, k, edge_k in specs:
        band = np.exp(-((diag - c) ** 2) / (2 * w * w))
        a = np.clip((band * k * mask + edge * edge_k * 0.75), 0.0, 1.0)
        fr = np.zeros((CELL, CELL, 4), dtype=np.float32)
        fr[..., 0], fr[..., 1], fr[..., 2] = 255.0, 248.0, 226.0
        fr[..., 3] = a * 255.0
        frames.append(fr)
    return frames


def tile_idle_frames():
    """透明底 4f 循环：六边形内缘呼吸微光（帧内 alpha 变化，渲染固定低 alpha ≤0.15）。"""
    edge = hex_mask(inset=2.2, outline=True, width=2.2)
    yy, xx = np.mgrid[0:CELL, 0:CELL].astype(np.float32)
    d = np.maximum(np.abs(xx - 48.0) / 48.0, np.abs(yy - 48.0) / (48.0 * HEX_FLATTEN))
    inner = np.clip((d - 0.72) / 0.28, 0.0, 1.0) * hex_mask()
    frames = []
    for i, k in enumerate([0.45, 0.75, 1.0, 0.75]):
        a = np.clip(edge * k + inner * 0.16 * k, 0.0, 1.0)
        fr = np.zeros((CELL, CELL, 4), dtype=np.float32)
        fr[..., 0], fr[..., 1], fr[..., 2] = 255.0, 240.0, 196.0
        fr[..., 3] = a * 255.0
        frames.append(fr)
    return frames


# ---------- 元数据 ----------

def save_meta(name, frames, anchor, events, notes, kind='building'):
    meta = {
        'name': name,
        'kind': kind,
        'fps': FPS,
        'frameCount': len(frames),
        'frameSize': [CELL, CELL],
        'atlasSize': [ATLAS, ATLAS],
        'layout': '4x4, left-to-right, top-to-bottom',
        'anchor': anchor,
        'events': events,
        'dir': None,
        'defaultZ': 0.0,
        'depthBias': -1.0 if kind == 'tile' else 0.0,
        'mirrorFrom': None,
        'perspective': '45deg top-down 3/4',
        'source': '程序化派生（母版 assets/buildings|tiles 静态图），无 AI 生图；见 docs/art/基准批-v4/build_tile_building_anim.py',
        'notes': notes,
    }
    with open(os.path.join(ATLASES, name + '.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)


# ---------- 接触表与预览 ----------

def on_bg(arr, bg=(244, 247, 251)):
    im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')
    b = Image.new('RGBA', im.size, bg + (255,))
    b.alpha_composite(im)
    return b.convert('RGB')


def make_gif(frames, path, scale=2, bg=(244, 247, 251), ms=83):
    imgs = []
    for fr in frames:
        im = on_bg(fr, bg)
        im = im.resize((CELL * scale, CELL * scale), Image.Resampling.NEAREST)
        imgs.append(im)
    imgs[0].save(path, save_all=True, append_images=imgs[1:], duration=ms, loop=0, optimize=True)


def make_contact(tile_frames, fx_frames, samples):
    cell = 104
    rows = [('tile_core_v2', tile_frames)] + [('building_fx_v2', fx_frames)] + [(k, v) for k, v in samples]
    cols = max(len(v) for _, v in rows)
    bar = 16
    sheet = Image.new('RGB', (cols * cell, len(rows) * (cell + bar)), (244, 247, 251))
    dr = ImageDraw.Draw(sheet)
    for ri, (name, frames) in enumerate(rows):
        for ci, fr in enumerate(frames):
            im = on_bg(fr).resize((cell - 4, cell - 4), Image.Resampling.LANCZOS)
            sheet.paste(im, (ci * cell + 2, ri * (cell + bar) + 2))
        dr.text((4, ri * (cell + bar) + cell + 2), f'{name}  ({len(frames)}f)', fill=(35, 45, 65))
    sheet.save(os.path.join(HERE, 'contact_sheet_v4.png'), optimize=True)


# ---------- main ----------

def main():
    os.makedirs(ANIM_OUT, exist_ok=True)
    os.makedirs(ATLASES, exist_ok=True)

    # 1. tile_core_v2：沿用现有前 6 帧 flip，追加 capture4 + idle4（共 14 帧）
    old_path = os.path.join(ANIM_OUT, 'tile_core_v2.png')
    old = np.array(Image.open(old_path).convert('RGBA'), dtype=np.float32)
    flip = []
    for i in range(6):
        r, c = divmod(i, 4)
        flip.append(old[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL].copy())
    capture = tile_capture_frames()
    idle = tile_idle_frames()
    tile_frames = flip + capture + idle
    save_atlas(pack_atlas(tile_frames), old_path)
    save_meta('tile_core_v2', tile_frames, [48, 48],
              {'flip': [0, 5], 'swap_frame': 3, 'capture': [6, 9], 'idle': [10, 13]},
              'tile_flip 6f（原样沿用）+ tile_capture 4f（6-9）+ tile_idle 4f（10-13，渲染叠 alpha≤0.15）',
              kind='tile')
    print('tile_core_v2.png 14f')

    # 2. building_fx_v2：fire 8f + produce 8f（基准批 v4.1：放大加亮，爆心/锚点统一为帧中心 (48,48)）
    fx_frames = fire_frames() + produce_frames()
    save_atlas(pack_atlas(fx_frames), os.path.join(ANIM_OUT, 'building_fx_v2.png'))
    save_meta('building_fx_v2', fx_frames, [48, 48],
              {'fire': [0, 7], 'produce': [8, 15]},
              'fire 0-7（箭塔开火爆光 8f/666ms，clamp；爆心=帧中心）+ produce 8-15（产出微光 8f/666ms 循环；锚点=帧中心）',
              kind='fx')
    print('building_fx_v2.png 16f')

    # 3. 48 张建筑图集（build6 + hit3 + destroy6）
    samples = []
    total = 0
    for ki, key in enumerate(BUILDING_KEYS):
        base = load_building96(key)
        fr = build_frames(base, seed=1000 + ki) + hit_frames(base, seed=2000 + ki) + destroy_frames(base, seed=3000 + ki)
        name = f'bld_{key}_core_v2'
        p = os.path.join(ANIM_OUT, name + '.png')
        save_atlas(pack_atlas(fr), p)
        total += os.path.getsize(p)
        save_meta(name, fr, [48, 90],
                  {'build': [0, 5], 'hit': [6, 8], 'destroy': [9, 14]},
                  f'{key} 建筑基座 build 0-5 + hit 6-8 + destroy 9-14；96² 帧画布与静态图同占比，72px 直接覆盖',
                  kind='building')
        if key in ('barracks_1', 'barracks_unit_38', 'tower', 'mine', 'hq_ally'):
            samples.append((key, fr))
        if (ki + 1) % 12 == 0:
            print(f'  ... {ki + 1}/{len(BUILDING_KEYS)} buildings')

    # 4. 接触表 / GIF
    make_contact(tile_frames, fx_frames, samples)
    make_gif(tile_frames[6:10] + [idle[0]] * 2, os.path.join(HERE, 'preview_tile_capture.gif'), scale=2)
    make_gif(idle, os.path.join(HERE, 'preview_tile_idle.gif'), scale=2, ms=110)
    b1 = samples[0][1]
    make_gif(b1[0:6], os.path.join(HERE, 'preview_build.gif'), scale=2, ms=90)
    make_gif(b1[6:9] + [b1[6]] * 1, os.path.join(HERE, 'preview_hit.gif'), scale=2, ms=70)
    make_gif(b1[9:15], os.path.join(HERE, 'preview_destroy.gif'), scale=2, ms=90)
    make_gif(fx_frames[0:8], os.path.join(HERE, 'preview_tower_fire.gif'), scale=2, ms=83)
    make_gif(fx_frames[8:16], os.path.join(HERE, 'preview_produce.gif'), scale=2, ms=83)

    print(f'building atlases: {len(BUILDING_KEYS)} files, {total / 1024:.1f} KB total')
    print('contact sheet + gifs saved')

    # 5. 总览：静态分镜条（anim_overview_v4.png）+ 一张图同时播放（anim_overview_v4.gif）
    try:
        import make_overview_v4
        make_overview_v4.main()
    except Exception as e:  # 总览图失败不影响主产物
        print('overview skipped:', e)
    try:
        import make_overview_gif_v4
        make_overview_gif_v4.main()
    except Exception as e:
        print('overview gif skipped:', e)


if __name__ == '__main__':
    main()
