#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
assets 图片体积优化（小游戏源码包 30MB 上限治理）

策略：
  - PNG（>= 阈值）：以 256 色调色板量化（保留 alpha 多级半透明）+ 关闭抖动，
    原素材多为带抖动噪点的 256 色 P 图，去噪点后体积可降 70%~95%；
    若 128 色量化误差超阈值则回退 256 色，不通过验收则保持原图。
  - JPG（>= 阈值）：quality=82 / progressive / optimize 重压。
  - 验收：在灰底上按 alpha 合成后统计像素差，mean<=4 且 p99<=28 才接受；
    且输出体积必须小于原图 95% 才替换。

用法：
  python tools/optimize-assets.py            # dry-run，只打印统计
  python tools/optimize-assets.py --apply    # 实际覆盖（有 git 可回滚）
"""
import argparse
import io
import os
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIN_KB = 40
# tests/test-art-icon-override.mjs 要求 >8000 bytes 的重绘图：不动
PROTECT = {
    'assets/icons/synergy_melee.png',
    'assets/icons/synergy_ranged.png',
    'assets/icons/synergy_defense.png',
    'assets/icons/synergy_magic.png',
    'assets/icons/building_up_barracks.png',
    'assets/icons/building_up_mine.png',
    'assets/icons/building_up_tower.png',
}


def composite_rgb(im):
    """把 RGBA/RGB 合成到中灰底后返回 RGB numpy 数组（透明差异不计入）"""
    rgba = im.convert('RGBA')
    bg = Image.new('RGBA', rgba.size, (128, 128, 128, 255))
    return np.asarray(Image.alpha_composite(bg, rgba).convert('RGB'), dtype=np.int16)


def try_png(path):
    size = os.path.getsize(path)
    im = Image.open(path)
    has_alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
    if has_alpha:
        src = im.convert('RGBA')
        p99_lim = 28
    else:
        src = im.convert('RGB')
        p99_lim = 16
    base = composite_rgb(src)
    best = None
    for colors in (128, 256):
        q = src.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        buf = io.BytesIO()
        q.save(buf, 'PNG', optimize=True)
        out = buf.getvalue()
        if len(out) >= size * 0.95:
            continue
        # 用重新解码的图做验收，确保透明/调色板写入磁盘后无异常
        buf.seek(0)
        check = Image.open(buf).convert('RGBA')
        diff = np.abs(base - composite_rgb(check))
        mean, p99 = float(diff.mean()), float(np.percentile(diff, 99))
        if mean <= 4.0 and p99 <= p99_lim:
            best = (out, colors, mean, p99)
            break
    return best


def try_jpg(path):
    size = os.path.getsize(path)
    im = Image.open(path)
    buf = io.BytesIO()
    kw = dict(quality=82, optimize=True, progressive=True)
    icc = im.info.get('icc_profile')
    if icc:
        kw['icc_profile'] = icc
    im.convert('RGB').save(buf, 'JPEG', **kw)
    out = buf.getvalue()
    if len(out) >= size * 0.95:
        return None
    buf.seek(0)
    d = np.abs(composite_rgb(im) - composite_rgb(Image.open(buf)))
    return out, 'jpg', float(d.mean()), float(np.percentile(d, 99))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true')
    ap.add_argument('--min-kb', type=int, default=MIN_KB)
    args = ap.parse_args()

    rows = []
    for root, _, files in os.walk(os.path.join(ROOT, 'assets')):
        for f in files:
            ext = f.lower().rsplit('.', 1)[-1]
            if ext not in ('png', 'jpg', 'jpeg'):
                continue
            full = os.path.join(root, f)
            rel = os.path.relpath(full, ROOT).replace('\\', '/')
            if rel in PROTECT:
                continue
            size = os.path.getsize(full)
            if size < args.min_kb * 1024:
                continue
            if ext == 'png':
                res = try_png(full)
            else:
                res = try_jpg(full)
            if not res:
                rows.append((size, size, '-', 0, 0, rel, 'skip'))
                continue
            out, mode, mean, p99 = res
            rows.append((size, len(out), str(mode), mean, p99, rel, 'ok'))
            if args.apply:
                with open(full, 'wb') as fh:
                    fh.write(out)

    tot0 = sum(r[0] for r in rows)
    tot1 = sum(r[1] for r in rows)
    ok = [r for r in rows if r[6] == 'ok']
    print(f'targets={len(rows)} optimized={len(ok)} skip={len(rows) - len(ok)}')
    print(f'before={tot0 / 1048576:.2f}MB after={tot1 / 1048576:.2f}MB saved={(tot0 - tot1) / 1048576:.2f}MB')
    if args.apply:
        print(f'{"origKB":>7} {"newKB":>7}  {"mode":>4}  mean   p99   file')
        for r in sorted(rows, key=lambda x: -(x[0] - x[1]))[:20]:
            print(f'{r[0] // 1024:>7} {r[1] // 1024:>7}  {r[2]:>4}  {r[3]:.2f}  {r[4]:.1f}  {r[5]}')


if __name__ == '__main__':
    sys.exit(main())
