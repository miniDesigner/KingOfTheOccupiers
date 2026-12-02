#!/usr/bin/env python3
"""
为 docs/ui/UI-GRID-DESIGN.html 中每张当前界面截图生成对应的栅格标注图。

输入：.workbuddy/artifacts/screenshots/current-ui/*.png（1080×2341，由 430×932 等比放大）
输出：.workbuddy/artifacts/screenshots/grid-overlays/*-grid.png

标注口径：
- 逻辑屏 430×932，微信安全区 top44 / bottom34，内容区 430×854。
- 子界面：状态带 / 内容区 / 底部操作带 / 返回按钮；L_SCALE。
- 战斗：状态带 / 对战态势带 / 棋盘视口 / 手势提示带；B-SCALE。
- 大厅：UI 可见窗口 0–72% + 底部导航。
- 加载页：物理高铺满，底部健康忠告留 58px。
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
CUR = ROOT / '.workbuddy' / 'artifacts' / 'screenshots' / 'current-ui'
ART = ROOT / '.workbuddy' / 'artifacts' / 'screenshots'
OUT = ART / 'grid-overlays'
FONT = Path('C:/Windows/Fonts/msyh.ttc')

BASE_W = 430
SAFE_T = 44
SAFE_B = 34

GRAY = (148, 163, 184)
CYAN = (34, 211, 238)
GREEN = (74, 222, 128)
ORANGE = (251, 146, 60)
PINK = (236, 72, 153)
WHITE = (234, 248, 255)

L_SCALE = [
    (0, 0, BASE_W, SAFE_T, '安全区 top 44', GRAY),
    (0, SAFE_T, BASE_W, 60, '状态带 / 资源栏', CYAN),
    (16, 116, BASE_W - 32, 702, '内容区 72 - h-80', GREEN),
    (16, 818, BASE_W - 32, 64, '底部操作带', ORANGE),
    (16, 847, 80, 35, '返回', ORANGE),
    (0, 898, BASE_W, SAFE_B, '安全区 bottom 34', GRAY),
]

B_SCALE = [
    (0, 0, BASE_W, SAFE_T, '安全区 top 44', GRAY),
    (0, SAFE_T, BASE_W, 55, '状态带 A', CYAN),
    (0, 99, BASE_W, 57, '对战态势带', PINK),
    (0, 164, BASE_W, 638, '棋盘视口（相机）', GREEN),
    (0, 802, BASE_W, 80, '手势提示带', ORANGE),
    (0, 898, BASE_W, SAFE_B, '安全区 bottom 34', GRAY),
]

LOBBY = [
    (0, 0, BASE_W, SAFE_T, '安全区 top 44', GRAY),
    (0, SAFE_T, BASE_W, 615, 'UI 可见窗口 0-72%', CYAN),
    (0, 659, BASE_W, 159, '舞台下留白', GREEN),
    (16, 818, BASE_W - 32, 64, '底部导航', ORANGE),
    (0, 898, BASE_W, SAFE_B, '安全区 bottom 34', GRAY),
]

LOADING = [
    (0, 0, BASE_W, 932, '物理高铺满', CYAN),
    (0, 874, BASE_W, 58, '健康忠告 bottomInset=58', ORANGE),
]

PANEL_EXTRA = {
    '设置面板.png': (40, 150, 350, 640, '设置面板', PINK),
    '适龄提示8+.png': (55, 210, 320, 500, '合规面板', PINK),
    '胜利结算.png': (35, 371, 360, 250, '结果卡', PINK),
    '失败结算.png': (35, 371, 360, 250, '结果卡', PINK),
    # 公告 / 邮箱子窗口（2026-12-02 UI/UX 优化后截图）
    '公告界面.png': (55, 255, 320, 400, '公告面板', PINK),
    '邮箱界面.png': (55, 255, 320, 420, '邮箱面板', PINK),
}

# 公告 / 邮箱面板内部栅格（8px 基线：内容内边距 16、标题 28、列表行、底部翻页）
ANNOUNCE_GRID = [
    (55, 255, 320, 400, '公告面板 320×自适应', PINK),
    (71, 315, 288, 330, '内容区 pad16', GREEN),
    (71, 315, 288, 40, '标题 17px', CYAN),
]
MAIL_GRID = [
    (55, 256, 320, 420, '邮箱面板 320×420', PINK),
    (65, 312, 300, 320, '邮件列表区', GREEN),
    (65, 312, 300, 74, '邮件卡片 66px', CYAN),
    (65, 636, 300, 30, '翻页区', ORANGE),
]

L_SCALE_NAMES = {
    '布阵界面.png', '商店界面.png', '设置面板.png', '排行榜界面.png',
    '招募界面.png', '科技界面.png', '通行证界面.png', '任务界面.png',
    '成就界面.png', '胜利结算.png', '失败结算.png', '适龄提示8+.png',
    '公告界面.png', '邮箱界面.png',
}
B_SCALE_NAMES = {'战斗初始棋盘.png', '战斗中期画面.png'}
LOBBY_NAMES = {'大厅全景.png'}
LOADING_NAMES = {'启动加载页.png'}


def font(size: int):
    if FONT.exists():
        return ImageFont.truetype(str(FONT), size)
    return ImageFont.load_default()


def spec_for(name: str):
    if name == '公告界面.png':
        return ANNOUNCE_GRID
    if name == '邮箱界面.png':
        return MAIL_GRID
    if name in L_SCALE_NAMES:
        spec = list(L_SCALE)
        if name in PANEL_EXTRA:
            spec.append(PANEL_EXTRA[name])
        return spec
    if name in B_SCALE_NAMES:
        return B_SCALE
    if name in LOBBY_NAMES:
        return LOBBY
    if name in LOADING_NAMES:
        return LOADING
    return None


def draw_overlay(src: Path, dst: Path, spec, detail: bool = False) -> None:
    base = Image.open(src).convert('RGBA')
    k = base.width / BASE_W
    layer = Image.new('RGBA', base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    f = font(max(16, int(15 * k)))

    boxes = spec or []
    for x, y, w, h, label, color in boxes:
        box = (int(x * k), int(y * k), int((x + w) * k), int((y + h) * k))
        d.rectangle(box, fill=(*color, 32), outline=(*color, 230), width=max(2, int(2 * k)))
        tw = d.textbbox((0, 0), label, font=f)[2]
        th = d.textbbox((0, 0), label, font=f)[3]
        lx = box[0] + int(6 * k)
        ly = box[1] + int(4 * k)
        if ly + th * 2 > box[3]:
            ly = box[3] - th * 2
        d.rounded_rectangle(
            (lx - int(4 * k), ly - int(3 * k), lx + tw + int(6 * k), ly + th + int(5 * k)),
            radius=int(4 * k), fill=(6, 14, 28, 220),
        )
        d.text((lx, ly), label, font=f, fill=(*WHITE, 255))

    if detail:
        # 信息条放大图：1290×555，左右文字槽 + 10px 内边距示意
        th = d.textbbox((0, 0), '栅格', font=f)[3]
        boxes2 = [
            (24, 150, 560, 250, 'Lv.X（左）', CYAN),
            (690, 150, 560, 250, 'X/Y / MAX（右）', GREEN),
            (24, 120, 1226, 310, '18px 信息条 / 左右内边距 10', ORANGE),
        ]
        for x, y, w, h, label, color in boxes2:
            box = (x, y, x + w, y + h)
            d.rectangle(box, fill=(*color, 28), outline=(*color, 220), width=3)
            tw = d.textbbox((0, 0), label, font=f)[2]
            d.rounded_rectangle((x + 8, y + 6, x + tw + 18, y + th + 16), radius=6, fill=(6, 14, 28, 220))
            d.text((x + 12, y + 8), label, font=f, fill=(*WHITE, 255))

    out = Image.alpha_composite(base, layer).convert('RGB')
    out.save(dst, 'PNG', optimize=True)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    done = []
    for src in sorted(CUR.glob('*.png')):
        spec = spec_for(src.name)
        if spec is None:
            continue
        dst = OUT / (src.stem + '-grid.png')
        draw_overlay(src, dst, spec)
        done.append(dst.name)

    detail = ART / '信息条压缩-430-放大.png'
    if detail.exists():
        dst = OUT / '信息条压缩-430-放大-grid.png'
        draw_overlay(detail, dst, None, detail=True)
        done.append(dst.name)

    print(f'已生成 {len(done)} 张栅格标注图 → {OUT}')
    for name in done:
        print(f'  {name}')


if __name__ == '__main__':
    main()
