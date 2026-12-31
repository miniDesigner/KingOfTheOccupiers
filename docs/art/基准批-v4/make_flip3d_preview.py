# -*- coding: utf-8 -*-
"""翻格 3D 动画分镜/动图（基准批 v4.7：真渲染帧 → 拼图，不再离线复刻几何）。

输入：`node tools/capture-flip-frames.mjs` 产出的真渲染帧目录（默认 .workbuddy/flip-frames，
      无头 Edge 实跑 RenderSystem.drawFlippingTile，progress 0→1 等分 n 帧，每帧 f_XX.png + frames.json）。
产出：
  docs/art/基准批-v4/flip3d_anim_preview.gif —— 全部帧循环播放（30ms/帧，略有放慢便于观察）
  docs/art/基准批-v4/flip3d_preview.png      —— 从全部帧里等距抽 21 帧的分镜条（带 t= / θ= 标注）
用法：python docs/art/基准批-v4/make_flip3d_preview.py [frames目录]
"""
import json
import math
import os
import sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
FRAMES_DIR = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, '.workbuddy', 'flip-frames')
OUT_GIF = os.path.join(HERE, 'flip3d_anim_preview.gif')
OUT_PNG = os.path.join(HERE, 'flip3d_preview.png')

BG = (21, 29, 40)
FG = (232, 238, 246)
SUB = (150, 164, 184)
HL = (255, 205, 90)
GAP = 8
PAD = 24
HEAD = 76
LABEL_H = 24


def font(sz, bold=False):
    for p in (('C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc'),
              'C:/Windows/Fonts/msyh.ttc'):
        try:
            return ImageFont.truetype(p, sz)
        except Exception:
            continue
    return ImageFont.load_default()


def theta_deg(progress):
    p = 0.5 * (1 - math.cos(math.pi * progress))
    return round(p * 180)


def main():
    meta_path = os.path.join(FRAMES_DIR, 'frames.json')
    if not os.path.exists(meta_path):
        raise SystemExit(f'找不到 {meta_path}：先运行 node tools/capture-flip-frames.mjs')
    meta = json.load(open(meta_path, encoding='utf-8'))
    progress = meta['progress']
    n = len(progress)
    frames = [Image.open(os.path.join(FRAMES_DIR, f'f_{i:02d}.png')).convert('RGB') for i in range(n)]
    src_w, src_h = frames[0].size

    # ---- 动图：全部帧，统一 128 色调色板（避免逐帧自适应调色板闪色）----
    montage = Image.new('RGB', (src_w * 4, src_h))
    for k, idx in enumerate((0, n // 3, (2 * n) // 3, n - 1)):
        montage.paste(frames[idx], (k * src_w, 0))
    pal = montage.quantize(colors=128, method=Image.Quantize.MEDIANCUT)
    p_frames = [f.quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG) for f in frames]
    p_frames[0].save(OUT_GIF, save_all=True, append_images=p_frames[1:], duration=30, loop=0, optimize=True)

    # ---- 分镜条：等距抽 21 帧 ----
    cols = 7
    sample_n = min(21, n)
    idxs = [round(i * (n - 1) / (sample_n - 1)) for i in range(sample_n)]
    pw = 264
    ph = round(pw * src_h / src_w)
    rows = math.ceil(sample_n / cols)
    W = PAD * 2 + cols * pw + (cols - 1) * GAP
    H = HEAD + rows * (ph + LABEL_H + 10) + PAD
    sheet = Image.new('RGB', (W, H), BG)
    dr = ImageDraw.Draw(sheet)
    dr.text((PAD, 12), '地块翻转 · 真 3D 石砖翻转（基准批 v4.7：顶边抬起朝镜头翻 + 正弦缓动 0.75s / 45 帧）',
            font=font(21, True), fill=FG)
    dr.text((PAD, 44),
            f'真渲染：无头 Edge 实跑 RenderSystem.drawFlippingTile，progress 0→1 等分 {n} 帧（图中等距抽 {sample_n} 帧）；'
            f'虚线 = 静止石砖轮廓。θ=45° 顶面正对镜头（满高 1.41×），θ=135° 砖面正侧对镜头（只剩满厚侧壁，此刻换面）。',
            font=font(12), fill=SUB)
    for k, idx in enumerate(idxs):
        col = k % cols
        row = k // cols
        x = PAD + col * (pw + GAP)
        y = HEAD + row * (ph + LABEL_H + 10)
        sheet.paste(frames[idx].resize((pw, ph), Image.Resampling.LANCZOS), (x, y))
        dr.rectangle([x, y, x + pw - 1, y + ph - 1], outline=(58, 72, 92))
        t = progress[idx]
        deg = theta_deg(t)
        dr.text((x + 6, y + ph + 5), f't={t:.2f}  θ={deg}°', font=font(12),
                fill=HL if idx in (0, n - 1) or deg in (45, 135) else (214, 224, 238))
    sheet.save(OUT_PNG, optimize=True)
    print('saved', OUT_GIF, f'({n} frames, {src_w}x{src_h}, {os.path.getsize(OUT_GIF) // 1024}KB)')
    print('saved', OUT_PNG, sheet.size, f'{os.path.getsize(OUT_PNG) // 1024}KB')


if __name__ == '__main__':
    main()
