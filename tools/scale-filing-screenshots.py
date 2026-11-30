#!/usr/bin/env python3
"""
把当前版本 430×932 实机截图等比放大到宽 1080（1080×2341），作为微信备案交付图。

设计口径：
  - 游戏 UI 已在 430×932 + 安全区 top44/bottom34 下调好，重开 1080 视口会让固定像素布局稀疏错位；
    因此采用 LANCZOS 等比放大原图，保持画面比例与布局完全不变、不裁切不拉伸。
  - 430 原图保留在 .workbuddy/artifacts/screenshots/current-ui-430/（由 scale-current-ui-shots.py 备份），
    本脚本只写备案交付目录；current-ui/ 现已统一为 1080 图，不能作为本脚本的源。

前置：先用 tools/capture-rank-lobby-shots.mjs、tools/capture-battle-units-shots.mjs 生成原图，
     再跑一次 tools/scale-current-ui-shots.py 完成备份与放大。
用法：python3 tools/scale-filing-screenshots.py
产出：docs/申报/微信备案/screenshots/*.png（1080×2341）
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / '.workbuddy' / 'artifacts' / 'screenshots' / 'current-ui-430'
DST = ROOT / 'docs' / '申报' / '微信备案' / 'screenshots'
TARGET_W = 1080

NAMES = [
    '大厅-青铜段位', '大厅-白银段位', '大厅-黄金段位', '大厅-铂金段位',
    '大厅-钻石段位', '大厅-大师段位', '大厅-宗师段位', '大厅-王者段位',
    '战斗-多兵种集结', '战斗-多建筑攻防', '战斗-高阶建筑群',
]


def main() -> None:
    DST.mkdir(parents=True, exist_ok=True)
    done = []
    for name in NAMES:
        src = SRC / (name + '.png')
        if not src.exists():
            raise FileNotFoundError(f'原图缺失：{src}')
        with Image.open(src) as im:
            if im.width != 430:
                raise ValueError(f'{name} 原图宽度不是 430，而是 {im.width}；拒绝误放大')
            target_h = round(im.height * TARGET_W / im.width)
            out = im.resize((TARGET_W, target_h), Image.Resampling.LANCZOS)
            dst = DST / (name + '.png')
            out.save(dst)
            done.append((name, out.size, dst.stat().st_size // 1024))
    print(f'已输出 {len(done)} 张 → {DST}')
    for name, size, kb in done:
        print(f'  {name}.png  {size[0]}×{size[1]}  {kb} KB')


if __name__ == '__main__':
    main()
