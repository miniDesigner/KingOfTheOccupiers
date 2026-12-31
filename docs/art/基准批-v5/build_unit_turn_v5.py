#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
占地之王 · 基准批 v5 · 其余兵种 8 方向帧动画（4×2 转盘图 + 程序化 6 帧补间）

与 unit_01（v5 逐帧 3×2 精灵图）/ unit_38（v3 逐帧）共用**同一套运行时规格**：
8 方向各一张 4×4 图集（256×256），每方向 12 帧（attack 0–5 + move 6–11），单帧 64×64，
锚点 (32, 60)、2px 透明缓冲、12fps。区别只在**帧的来源**：

  输入（每个兵种 2 张 AI 图，纯绿幕 #00FF00，4 列 × 2 行 = 8 个方向转盘）：
    docs/art/基准批-v5/ai_raw/unit<NN>_turn_sheet_v5*.png  奔跑姿态 8 方向（move 关键姿态）
    docs/art/基准批-v5/ai_raw/unit<NN>_atk_sheet_v5*.png   攻击命中瞬间 8 方向（attack 关键姿态）
  格子顺序（行优先）：第1行 S SW W NW；第2行 N NE E SE

  处理：
    绿幕抠底 → 投影切 2×4 格 → 每方向取 M(奔跑) / A(攻击) 两个姿态，脚底锚点对齐、
    统一缩放（身高 50px / 最大宽 52px，留出位移余量）→ 以脚底锚点做骨架变换生成 12 帧：
      attack 0..5：M 预备压缩 → A 蓄力后拉 → A 突刺峰值(f2,fx_frame) → A 过冲(f3,hit_frame)
                   → A 收势 → M 回位（f4 cancel_from 起可打断）
      move   6..11：M 奔跑 6 帧循环（上下弹跳 + 前倾 + 下半身跨步错动 + 挤压拉伸）
    → 4×4 图集 → 调色板量化 → assets/units/anim/unit<NN>_<DIR>_core_v2.png

输出：
  assets/units/anim/unit<NN>_<DIR>_core_v2.png    运行时图集
  docs/art/基准批-v5/atlases/unit<NN>_<DIR>_core_v2.{png,json}
  docs/art/基准批-v5/contact_sheet_unit<NN>.png   8 方向 × 12 帧目检接触表
  docs/art/基准批-v5/unit<NN>_frames.json         选用的源图 / 缩放 / 字节数

用法：
  python docs/art/基准批-v5/build_unit_turn_v5.py            # 处理 2..40 中已有源图的全部兵种
  python docs/art/基准批-v5/build_unit_turn_v5.py 2 4        # 只处理指定兵种
"""

import glob
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'ai_raw')
OUT_ATLAS = os.path.join(HERE, 'atlases')
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
ASSET_ANIM = os.path.join(ROOT, 'assets', 'units', 'anim')

CELL = 64
GRID = 4
ATLAS = CELL * GRID  # 256
FPS = 12
BASELINE = 60       # 脚底基线（anchor[1] / groundContactY，运行时契约）
FOOT_Y = 59.0       # 层内脚底落点（比基线高 1px，给触地下沉/前冲留余量，避免贴底被裁）
BUFFER = 2
SS = 2              # 超采样倍数
OUT = CELL * SS     # 128 工作画布

H_TARGET = 50.0     # 角色身高（64 像素格内）
W_MAX = 50.0        # 最大宽（留出前冲位移 2.4px + 缩放 1.06 + 2px 缓冲）

DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
# 转盘图 4 列 × 2 行 的格子顺序（行优先）：第1行 S SW W NW；第2行 N NE E SE
TURN_ORDER = ['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE']
DIR_VEC = {
    'E': (1.0, 0.0), 'SE': (0.7071, 0.7071), 'S': (0.0, 1.0), 'SW': (-0.7071, 0.7071),
    'W': (-1.0, 0.0), 'NW': (-0.7071, -0.7071), 'N': (0.0, -1.0), 'NE': (0.7071, -0.7071),
}


def unit_names():
    with open(os.path.join(ROOT, 'config', 'deployables.json'), encoding='utf-8') as f:
        d = json.load(f)
    keys = [k for k in d['units'] if not k.startswith('_')]
    return {i + 1: (k, d['units'][k].get('name', '')) for i, k in enumerate(keys)}


# ---------- 绿幕抠底（与 v3 / v5 逐帧管线完全一致） ----------

def keyout_green(arr):
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    score = g - np.maximum(r, b)
    a = np.clip((60.0 - score) / (60.0 - 10.0), 0.0, 1.0)
    out = arr.copy()
    out[..., 3] = a * 255.0
    edge = (a > 0.02) & (a < 0.98)
    out[..., 1] = np.where(edge, np.minimum(g, np.maximum(r, b)), g)
    out[..., 3] = np.where(out[..., 3] < 12.0, 0.0, out[..., 3])
    return out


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


def merge_bands(bs, gap=45):
    """合并间距 ≤ gap 的相邻 band（角色手持物/飘带可能短暂断开形成游离小 band）"""
    out = []
    for b in bs:
        if out and b[0] - out[-1][1] <= gap:
            out[-1] = (out[-1][0], b[1])
        else:
            out.append(b)
    return out


def bbox_of(rgba, thr=60):
    m = rgba[..., 3] > thr
    ys, xs = np.where(m)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())


# ---------- 4×2 转盘图切分 ----------

def split_turnaround(path):
    """4×2 转盘图 → {dir: rgba}；切不出 2 行 × 4 列返回 None"""
    arr = keyout_green(np.array(Image.open(path).convert('RGBA'), dtype=np.float32))
    H, W = arr.shape[:2]
    mask = arr[..., 3] > 60
    # 投影掩码：剔除 AI 偶尔画出的细分割线/外框（整行或整列被前景覆盖 > 85% 视为线条；
    # 阈值不能低——高个角色两行叠加能占满一列 60% 以上）；
    # 只在投影时忽略，切片仍取原图（线条位于格子边界，不会落进角色 bbox）
    proj = mask.copy()
    proj[mask.sum(axis=1) > 0.85 * W, :] = False
    proj[:, mask.sum(axis=0) > 0.85 * H] = False
    # 投影用「像素数阈值」而不是 any()：排除零星噪点/水印把行带粘成一整条
    rb = [b for b in merge_bands(bands(proj.sum(axis=1) > 8)) if b[1] - b[0] > 120]
    if len(rb) != 2:
        return None, f'rows={len(rb)}'
    out = {}
    for ri, (y0, y1) in enumerate(rb):
        cb = [c for c in merge_bands(bands(proj[y0:y1 + 1].sum(axis=0) > 8)) if c[1] - c[0] > 80]
        if len(cb) != 4:
            return None, f'row{ri} cols={len(cb)}'
        for ci, (x0, x1) in enumerate(cb):
            cell = np.zeros_like(arr)
            ya, yb = max(0, y0 - 4), min(H - 1, y1 + 4)
            xa, xb = max(0, x0 - 4), min(W - 1, x1 + 4)
            cell[ya:yb + 1, xa:xb + 1] = arr[ya:yb + 1, xa:xb + 1]
            out[TURN_ORDER[ri * 4 + ci]] = cell
    return out, 'ok'


def score_turnaround(cells):
    """质量评分（越小越好）：身高离散度 + 宽高比异常；含缺失格直接返回 None"""
    hs, ws = [], []
    for d in TURN_ORDER:
        c = cells.get(d)
        if c is None:
            return None
        bb = bbox_of(c)
        if bb is None:
            return None
        w, h = bb[1] - bb[0] + 1, bb[3] - bb[2] + 1
        if h < 150 or w < 40:
            return None
        hs.append(h)
        ws.append(w)
    cv = float(np.std(hs) / np.mean(hs))
    if cv > 0.40:
        return None
    return cv


# 人工指定源图（自动评分无法识别「方向顺序错位」等语义问题时的覆盖表）
FORCE = {
    14: {'turn': 'unit14_turn_sheet_v5b.png'},
}


def pick_source(unit_id, kind, log=None):
    """扫描 unit<NN>_<kind>_sheet_v5*.png，取评分最好的一张（同分取文件名靠后的重出版）"""
    forced = FORCE.get(unit_id, {}).get(kind)
    if forced:
        cells, why = split_turnaround(os.path.join(RAW, forced))
        if cells is not None and score_turnaround(cells) is not None:
            return forced, cells
        log(f'  forced source invalid: {forced} ({why})')
    pat = os.path.join(RAW, f'unit{unit_id:02d}_{kind}_sheet_v5*.png')
    best = None
    for p in sorted(glob.glob(pat)):
        cells, why = split_turnaround(p)
        if cells is None:
            if log:
                log(f'  skip {os.path.basename(p)}: {why}')
            continue
        sc = score_turnaround(cells)
        if sc is None:
            if log:
                log(f'  skip {os.path.basename(p)}: cell check failed')
            continue
        name = os.path.basename(p)
        if best is None or sc < best[0] - 0.02 or (abs(sc - best[0]) <= 0.02 and name > best[1]):
            best = (sc, name, cells)
    if best is None:
        return None, None
    return best[1], best[2]


# ---------- 姿态预处理（脚底锚点 + 统一缩放） ----------

def crop_pose(rgba):
    x0, x1, y0, y1 = bbox_of(rgba)
    return rgba[y0:y1 + 1, x0:x1 + 1].copy()


def foot_anchor(crop):
    """脚底锚点：底部 12% 行 alpha 质心 x；底边 y（相对裁切后 bbox）"""
    m = crop[..., 3] > 60
    ys = np.where(m.any(axis=1))[0]
    y_bot = int(ys.max())
    h = y_bot - int(ys.min()) + 1
    y0 = max(0, y_bot - int(h * 0.12))
    strip = m[y0:y_bot + 1]
    wsum = float(strip.sum())
    cx = float((np.arange(strip.shape[1])[None, :] * strip).sum() / max(1.0, wsum))
    return cx, float(y_bot)


def make_layer(crop, s, anchor):
    """按 s*SS 缩放到 OUT×OUT 预乘 RGBA 层；锚点对齐 (OUT/2, BASELINE*SS)"""
    h, w = crop.shape[:2]
    a01 = crop[..., 3:4] / 255.0
    pm = np.concatenate([crop[..., :3] * a01, crop[..., 3:4]], axis=2).astype(np.float32)
    W2 = max(1, int(round(w * s * SS)))
    H2 = max(1, int(round(h * s * SS)))
    img = Image.fromarray(np.clip(pm, 0, 255).astype(np.uint8), 'RGBA').resize((W2, H2), Image.Resampling.LANCZOS)
    arr = np.array(img, dtype=np.float32)
    layer = np.zeros((OUT, OUT, 4), dtype=np.float32)
    ax, ay = anchor[0] * s * SS, anchor[1] * s * SS
    ox = int(round(OUT / 2 - ax))
    oy = int(round(FOOT_Y * SS - ay))
    x0, y0 = max(0, ox), max(0, oy)
    x1, y1 = min(OUT, ox + W2), min(OUT, oy + H2)
    if x1 > x0 and y1 > y0:
        layer[y0:y1, x0:x1] = arr[y0 - oy:y1 - oy, x0 - ox:x1 - ox]
    return layer, H2


def sample_bilinear(S, X, Y):
    H, W = S.shape[:2]
    x0 = np.floor(X).astype(np.int32)
    y0 = np.floor(Y).astype(np.int32)
    fx = (X - x0)[..., None]
    fy = (Y - y0)[..., None]
    out = np.zeros(X.shape + (4,), dtype=np.float32)
    for ddx, ddy, w in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)),
                        (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
        xi = x0 + ddx
        yi = y0 + ddy
        valid = (xi >= 0) & (xi < W) & (yi >= 0) & (yi < H)
        xc = np.clip(xi, 0, W - 1)
        yc = np.clip(yi, 0, H - 1)
        out += S[yc, xc] * (w * valid[..., None])
    return out


_GRID_CACHE = {}


def _grid():
    if 'g' not in _GRID_CACHE:
        ys, xs = np.mgrid[0:OUT, 0:OUT].astype(np.float32)
        _GRID_CACHE['g'] = (xs + 0.5, ys + 0.5)
    return _GRID_CACHE['g']


def render_frame(layer, pose_h, rot_deg=0.0, sx=1.0, sy=1.0, tx=0.0, ty=0.0,
                 stride_x=0.0, stride_y=0.0, hip_frac=0.42):
    """层 → 64×64 帧（预乘 RGBA float）。tx/ty 为 64 格像素；stride 作用于胯线以下。"""
    ax, ay = OUT / 2, FOOT_Y * SS
    th = np.deg2rad(rot_deg)
    c, sn = np.cos(th), np.sin(th)
    gx, gy = _grid()
    dx = gx - ax - tx * SS
    dy = gy - ay - ty * SS
    if stride_x or stride_y:
        hip_y = ay - pose_h * hip_frac
        band = 0.10 * pose_h + 1e-3
        wgt = np.clip((gy - (hip_y - band / 2)) / band, 0.0, 1.0)
        dx -= stride_x * SS * wgt
        dy -= stride_y * SS * wgt
    u = (c * dx + sn * dy) / sx
    v = (-sn * dx + c * dy) / sy
    f128 = sample_bilinear(layer, ax + u, ay + v)
    return f128.reshape(CELL, SS, CELL, SS, 4).mean(axis=(1, 3))


def frames_to_rgba8(frames):
    """预乘 float 帧 → 非预乘 uint8 RGBA"""
    out = []
    for fr in frames:
        a = fr[..., 3]
        a01 = a / 255.0
        rgb = np.where(a[..., None] > 0.5, fr[..., :3] / np.maximum(a01[..., None], 1e-4), 0.0)
        rgba = np.concatenate([np.clip(rgb, 0, 255), np.clip(a, 0, 255)[..., None]], axis=2)
        out.append(np.clip(rgba, 0, 255).astype(np.uint8))
    return out


def touches_border(frames_u8, margin=BUFFER):
    for fr in frames_u8:
        a = fr[..., 3]
        if (a[:margin].max() > 8 or a[-margin:].max() > 8 or
                a[:, :margin].max() > 8 or a[:, -margin:].max() > 8):
            return True
    return False


# ---------- 12 帧姿态表 ----------

MOVE_BOB = [1.3, -0.7, -2.4, 1.3, -0.7, -2.4]          # 触地下沉 → 腾空
MOVE_SY = [0.950, 1.040, 1.010, 0.950, 1.040, 1.010]
MOVE_SX = [1.045, 0.975, 0.995, 1.045, 0.975, 0.995]
MOVE_LEAN = [4.0, 7.5, 5.5, 4.0, 7.5, 5.5]            # 前倾角（度，沿朝向）
MOVE_STRIDE = [1.0, 0.0, -1.0, 1.0, 0.0, -1.0]        # 跨步错动（±2.6px 横向 / ±1.4px 纵向）

# attack：pose='M' 奔跑姿态 / 'A' 攻击姿态；tx/ty 沿朝向（x=右, y=下）
ATTACK = [
    dict(pose='M', sx=0.96, sy=1.035, fx=-1.0, fy=-1.0, lean=-2.5, bob=0.6),
    dict(pose='A', sx=0.97, sy=0.99, fx=-1.4, fy=-1.4, lean=-5.0, bob=0.0),
    dict(pose='A', sx=1.05, sy=1.05, fx=1.8, fy=1.8, lean=6.0, bob=-0.8),
    dict(pose='A', sx=1.06, sy=0.98, fx=2.4, fy=2.4, lean=8.0, bob=0.3),
    dict(pose='A', sx=1.01, sy=1.00, fx=1.3, fy=1.3, lean=3.0, bob=0.0),
    dict(pose='M', sx=0.99, sy=1.01, fx=0.4, fy=0.4, lean=0.5, bob=0.0),
]
# 纵向（朝向镜头的 S/SW/SE）位移按 0.5 折算：上下移动主要是透视靠近而非整身平移，避免脚底贴出格子
Y_SHIFT = 0.5


def build_direction(unit_id, d, pose_m, pose_a):
    fx, fy = DIR_VEC[d]
    hm, wm = pose_m.shape[:2]
    ha, wa = pose_a.shape[:2]
    s = min(H_TARGET / max(hm, ha), W_MAX / max(wm, wa))
    anc_m, anc_a = foot_anchor(pose_m), foot_anchor(pose_a)

    frames_u8 = None
    for _ in range(4):
        layer_m, ph_m = make_layer(pose_m, s, anc_m)
        layer_a, ph_a = make_layer(pose_a, s, anc_a)
        frames = []
        # attack f0..f5
        for p in ATTACK:
            layer, ph = (layer_m, ph_m) if p['pose'] == 'M' else (layer_a, ph_a)
            sy = p['sy'] * (1.0 - 0.010 * p['lean'] * fy)
            fr = render_frame(layer, ph, rot_deg=p['lean'] * fx, sx=p['sx'], sy=sy,
                              tx=p['fx'] * fx, ty=(p['fy'] * fy) * Y_SHIFT + p['bob'])
            frames.append(fr)
        # move f6..f11
        for k in range(6):
            st = MOVE_STRIDE[k]
            fr = render_frame(layer_m, ph_m, rot_deg=MOVE_LEAN[k] * fx, sx=MOVE_SX[k], sy=MOVE_SY[k],
                              tx=st * 0.7 * fx, ty=MOVE_BOB[k] + st * 0.5 * fy * Y_SHIFT,
                              stride_x=st * 2.6 * fx, stride_y=st * 1.2 * fy * Y_SHIFT)
            frames.append(fr)
        frames_u8 = frames_to_rgba8(frames)
        if not touches_border(frames_u8):
            break
        s *= 0.93
    return frames_u8, s


def build_unit(unit_id, names, log=print):
    prefix = f'unit{unit_id:02d}'
    kind, label = names.get(unit_id, ('?', ''))
    turn_file, turn_cells = pick_source(unit_id, 'turn', log)
    atk_file, atk_cells = pick_source(unit_id, 'atk', log)
    if turn_cells is None or atk_cells is None:
        log(f'{prefix} {kind} {label}: 缺源图（turn={bool(turn_cells)} atk={bool(atk_cells)}），跳过')
        return False
    os.makedirs(OUT_ATLAS, exist_ok=True)
    os.makedirs(ASSET_ANIM, exist_ok=True)

    previews, frames_meta = {}, {}
    for d in DIRS:
        pose_m = crop_pose(turn_cells[d])
        pose_a = crop_pose(atk_cells[d])
        frames_u8, s = build_direction(unit_id, d, pose_m, pose_a)
        previews[d] = frames_u8
        sheet = np.zeros((ATLAS, ATLAS, 4), dtype=np.uint8)
        for i, fr in enumerate(frames_u8):
            r, c = divmod(i, GRID)
            sheet[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL] = fr
        img = Image.fromarray(sheet, 'RGBA')
        q = img.quantize(colors=255, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        name = f'{prefix}_{d}_core_v2'
        q.save(os.path.join(ASSET_ANIM, name + '.png'), optimize=True)
        q.save(os.path.join(OUT_ATLAS, name + '.png'), optimize=True)
        meta = {
            'name': name,
            'unitId': unit_id,
            'unit': kind,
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
            'pipeline': 'turnaround-procedural-v5',
            'source': 'AI 8 方向转盘图（4×2，奔跑/攻击各一张）→ 绿幕抠底/脚底锚点对齐/统一缩放 → 程序化 6 帧补间；详见 基准批-v5/README.md',
            'notes': 'attack 01-06（M 预备 → A 蓄力 → A 突刺 f2 → A 过冲 f3 → A 收势 → M 回位）+ move 07-12（奔跑 6 帧循环）；顶左上来光；脚底基线 y=60',
        }
        with open(os.path.join(OUT_ATLAS, name + '.json'), 'w', encoding='utf-8') as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        frames_meta[d] = {
            'turn': turn_file, 'atk': atk_file,
            'scale': round(float(s), 6),
            'bytes': os.path.getsize(os.path.join(ASSET_ANIM, name + '.png')),
        }
    with open(os.path.join(HERE, f'{prefix}_frames.json'), 'w', encoding='utf-8') as f:
        json.dump({'unitId': unit_id, 'unit': kind, 'label': label, 'pipeline': 'turnaround-procedural-v5',
                   'dirs': frames_meta}, f, ensure_ascii=False, indent=2)

    # 目检接触表：8 方向 × 12 帧（1.5× 放大展示）
    cw = 96
    pad = 2
    cs = Image.new('RGB', (12 * cw, len(DIRS) * (cw + 16)), (244, 247, 251))
    dr = ImageDraw.Draw(cs)
    for ri, d in enumerate(DIRS):
        for ci in range(12):
            fr = Image.fromarray(previews[d][ci], 'RGBA').resize((cw - pad, cw - pad), Image.Resampling.LANCZOS)
            bg = Image.new('RGBA', fr.size, (26, 32, 44, 255))
            bg.alpha_composite(fr)
            cs.paste(bg.convert('RGB'), (ci * cw, ri * (cw + 16)))
        dr.text((6, ri * (cw + 16) + cw + 1),
                f'{prefix} {kind} {d} (turnaround + procedural 12f)', fill=(35, 45, 65))
    cs.save(os.path.join(HERE, f'contact_sheet_{prefix}.png'), optimize=True)
    sizes = [m['bytes'] for m in frames_meta.values()]
    log(f'{prefix} {kind:14s} {label}: turn={turn_file} atk={atk_file} '
        f'scale={frames_meta["SE"]["scale"]} bytes/atlas={sum(sizes)//8}')
    return True


def main():
    names = unit_names()
    ids = [int(a) for a in sys.argv[1:] if a.isdigit()] or list(range(2, 41))
    done = 0
    for uid in ids:
        if uid in (1, 38):      # unit_01 = v5 逐帧；unit_38 = v3 逐帧（保留原图集，不覆盖）
            continue
        if build_unit(uid, names):
            done += 1
    print(f'built {done} unit(s)')


if __name__ == '__main__':
    main()
