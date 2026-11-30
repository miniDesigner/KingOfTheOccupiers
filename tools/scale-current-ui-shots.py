#!/usr/bin/env python3
"""
把 .workbuddy/artifacts/screenshots/current-ui/ 下所有实机截图等比放大到宽 1080（1080×2341）。

设计口径：
  - 游戏 UI 已在 430×932 + 安全区 top44/bottom34 下调好，重开 1080 视口会让固定像素布局稀疏错位；
    采用 LANCZOS 等比放大原图，保持比例与布局完全不变、不裁切不拉伸。
  - 首次运行会把 430 原图备份到 current-ui-430/，供 tools/scale-filing-screenshots.py 重出备案图使用。
  - 幂等：已是 1080 宽的图跳过；宽度既非 430 也非 1080 则报错，防止误放大。

用法：python3 tools/scale-current-ui-shots.py
产出：current-ui/*.png（1080×2341）+ current-ui-430/*.png（原图备份，不入库）
"""
from pathlib import Path
import shutil

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / '.workbuddy' / 'artifacts' / 'screenshots' / 'current-ui'
BAK = ROOT / '.workbuddy' / 'artifacts' / 'screenshots' / 'current-ui-430'
TARGET_W = 1080


def main() -> None:
    files = sorted(SRC.glob('*.png'))
    if not files:
        raise FileNotFoundError(f'目录下没有 PNG：{SRC}')

    done = []
    skipped = []
    for f in files:
        with Image.open(f) as im:
            width = im.width
            if width == TARGET_W:
                skipped.append(f.name)
                continue
            if width != 430:
                raise ValueError(f'{f.name} 宽度既非 430 也非 {TARGET_W}，而是 {width}；拒绝误放大')
            target_h = round(im.height * TARGET_W / width)
            out = im.resize((TARGET_W, target_h), Image.Resampling.LANCZOS)

        BAK.mkdir(parents=True, exist_ok=True)
        backup = BAK / f.name
        # 每次重截后都要刷新备份：旧逻辑只在首次创建，代码改版后 current-ui-430 会长期过期，
        # 导致 scale-filing-screenshots.py 拿旧图重出备案交付图。
        shutil.copy2(f, backup)

        out.save(f)
        done.append((f.name, out.size))

    print(f'已放大 {len(done)} 张，跳过 {len(skipped)} 张 → {SRC}')
    for name, size in done:
        print(f'  {name}  {size[0]}×{size[1]}')
    if done:
        print(f'430 原图备份 → {BAK}')


if __name__ == '__main__':
    main()
