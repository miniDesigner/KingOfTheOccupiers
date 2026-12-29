#!/usr/bin/env python3
"""从 battle_bg 锚点派生 5 套地图色调叠层（bg/battle_tone_*）。

这些叠层在 RenderSystem._drawBackdrop 里以 alpha 0.10 极弱叠加，
作用是给不同棋盘布局一点色调/地貌差异，不是独立画面。
因此从同一锚点做色相偏移 + 明度重映射即可，天然同构图、零额度、无水印。

用法:
    python3 tools/derive-tone.py BATTLE_BG OUTDIR

仅依赖 Pillow。输出 5 张 750x1058 JPG q85，命名与清单一致。
2026-11-21 上传瘦身：色调叠层只以低 alpha 叠加，原 1500x2115 PNG
（单张 2.3MB / 共 23MB）降采样转 JPG 后仅 50KB，视觉无可见差异。
2026-12-29 资源整顿：原 tiles/territory_tone_* 与 bg/battle_tone_* 同图重复
（且 tiles/ 前缀被水印拦截永不绘制），已删除，只保留 bg/battle_tone_* 单层。
"""
import os
import sys
from PIL import Image, ImageEnhance

# 每套: (色调乘子 RGB, 对比度)
# 色调乘子对暗蓝底做通道增益，制造冷暖/地貌倾向；保持整体暗调。
TONES = {
    "plains":       ((0.92, 1.10, 0.86), 1.00),  # 开阔草地：偏绿
    "twin_canyon":  ((1.10, 0.96, 0.86), 1.04),  # 双峡谷：偏暖赭
    "tri_lanes":    ((0.88, 1.00, 1.10), 1.02),  # 三山脊：偏冷青
    "river_ford":   ((0.86, 1.02, 1.14), 1.00),  # 河滩：偏水蓝
    "citadel":      ((1.02, 0.92, 1.10), 1.06),  # 城堡：偏紫
}


def tint(im, mul, contrast):
    r, g, b = im.split()
    r = r.point(lambda v, m=mul[0]: min(255, int(v * m)))
    g = g.point(lambda v, m=mul[1]: min(255, int(v * m)))
    b = b.point(lambda v, m=mul[2]: min(255, int(v * m)))
    out = Image.merge("RGB", (r, g, b))
    if contrast != 1.0:
        out = ImageEnhance.Contrast(out).enhance(contrast)
    return out


def main(src, outdir):
    base = Image.open(src).convert("RGB")
    for name, (mul, contrast) in TONES.items():
        im = tint(base, mul, contrast).resize((750, 1058), Image.LANCZOS)
        im.save(os.path.join(outdir, f"battle_tone_{name}.jpg"), "JPEG", quality=85, optimize=True)
        print(f"tone {name}: generated")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)
    main(sys.argv[1], sys.argv[2])
