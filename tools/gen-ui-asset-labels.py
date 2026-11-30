#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
为 docs/ui/UI-ART-REQUIREMENTS.html 中每张当前界面截图生成对应的「素材编号标注图」。

以截图为底图，在素材实际所在位置叠加带编号的半透明标签框，便于把文档里的素材编号
与界面上的具体元素一一对应。仅作文档说明用途，不改动游戏运行时资源。

输入：.workbuddy/artifacts/screenshots/current-ui/*.png（1080×2341，由 430×932 等比放大）
输出：.workbuddy/artifacts/screenshots/asset-labels/*-labels.png

标注坐标口径：430×932 逻辑屏（微信安全区 top44 / bottom34），脚本按 k=图宽/430 等比放大。
配色按素材大类：界面组件=青，图标=绿，背景=紫，兵种=橙，建筑=粉，特效=黄，地块=蓝。
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
CUR = ROOT / '.workbuddy' / 'artifacts' / 'screenshots' / 'current-ui'
ART = ROOT / '.workbuddy' / 'artifacts' / 'screenshots'
OUT = ART / 'asset-labels'
FONT = Path('C:/Windows/Fonts/msyh.ttc')

BASE_W = 430

# 素材大类配色
UI = (34, 211, 238)      # 青：界面组件
IC = (74, 222, 128)      # 绿：图标
BG = (167, 139, 250)     # 紫：背景
UN = (251, 146, 60)      # 橙：兵种
BLD = (236, 72, 153)     # 粉：建筑
FX = (250, 204, 21)      # 黄：特效
TL = (96, 165, 250)      # 蓝：地块
WHITE = (240, 248, 255)

# 每张截图：(x, y, w, h, 标签, 颜色)，坐标为 430×932 逻辑屏
# 标签只写素材编号（可带极短说明），便于对照文档表格。
LABELS: dict[str, list[tuple[int, int, int, int, str, tuple[int, int, int]]]] = {
    # 2.1 加载页：品牌 Logo/插画 = BG-06，启动图 = AP-02，加载提示 = UI-29
    '启动加载页.png': [
        (120, 150, 190, 150, 'BG-06 插画', BG),
        (110, 300, 210, 120, 'BG-06 Logo', BG),
        (140, 480, 150, 40, 'UI-29 加载提示', UI),
        (150, 820, 130, 60, 'AP-02 合规', UI),
    ],
    # 2.2 大厅：资源栏 IC-01，段位徽章/奖杯 IC-14，开战 IC-03，上阵兵种 UN-*，底部导航 IC-02，面板 UI-02/BG-08
    '大厅全景.png': [
        (14, 50, 118, 42, 'IC-01 资源栏', IC),
        (20, 108, 130, 100, 'BG-08 玩家卡', BG),
        (382, 108, 44, 132, 'IC-14 段位', IC),
        (382, 58, 44, 44, 'IC-11 设置', IC),
        (110, 300, 210, 220, 'BG-01 舞台', BG),
        (36, 560, 358, 44, 'UI-04 进度条', UI),
        (16, 700, 398, 122, 'UN-* 上阵', UN),
        (110, 752, 210, 62, 'IC-03 开战', IC),
        (36, 820, 358, 56, 'IC-02 导航', IC),
    ],
    # 2.3 布阵：IC-01 资源，UI-01 按钮，UN-* 卡，IC-09 羁绊，IC-10/BU-BLD 建筑，UI-06 卡底，返回 UI-01
    '布阵界面.png': [
        (14, 50, 118, 42, 'IC-01 资源栏', IC),
        (318, 56, 100, 36, 'UI-01 标题', UI),
        (44, 120, 342, 100, 'UN-* 上阵槽', UN),
        (16, 250, 398, 90, 'IC-09 羁绊', IC),
        (16, 360, 398, 96, 'IC-10/BU-BLD 建筑', BLD),
        (16, 480, 398, 350, 'UI-06 图鉴卡', UI),
        (16, 854, 80, 36, 'UI-01 返回', UI),
    ],
    # 2.4 招募：BG-02 底/法阵，UI-25 概率条，FX-01 光柱，UI-01 按钮，UN-* 图鉴
    '招募界面.png': [
        (14, 50, 118, 42, 'IC-01 资源栏', IC),
        (16, 116, 398, 84, 'UI-25 图鉴', UI),
        (16, 210, 398, 156, 'UI-25 概率条', UI),
        (84, 380, 262, 262, 'BG-02 法阵', BG),
        (84, 730, 124, 48, 'UI-01 单抽', UI),
        (234, 730, 124, 48, 'UI-01 十连', UI),
        (84, 802, 262, 42, 'UI-01 广告抽', UI),
        (16, 854, 80, 36, 'UI-01 返回', UI),
    ],
    # 2.5 商店：UI-13 商品卡，IC-15 品类，UI-05 页签，UI-01 按钮
    '商店界面.png': [
        (14, 50, 118, 42, 'IC-01 资源栏', IC),
        (348, 56, 70, 36, 'UI-01 标题', UI),
        (16, 124, 398, 74, 'UI-13 免费钻石卡', UI),
        (16, 206, 398, 74, 'UI-13 免费金币卡', UI),
        (16, 298, 398, 210, 'UI-02 福利日历', UI),
        (16, 822, 398, 38, 'UI-05 页签', UI),
        (16, 866, 80, 32, 'UI-01 返回', UI),
    ],
    # 2.6 科技：UI-15 节点，IC-08 分支，UI-04 进度
    '科技界面.png': [
        (14, 50, 118, 42, 'IC-01 资源栏', IC),
        (16, 116, 196, 40, 'IC-08 军事分支', IC),
        (222, 116, 196, 40, 'IC-08 经济分支', IC),
        (16, 168, 398, 620, 'UI-15 节点', UI),
        (16, 854, 80, 36, 'UI-01 返回', UI),
    ],
    # 2.7 通行证：BG-09 横幅，UI-16 奖励格，UI-01 一键领取
    '通行证界面.png': [
        (14, 50, 118, 42, 'IC-01 资源栏', IC),
        (16, 104, 398, 62, 'BG-09 赛季横幅', BG),
        (16, 170, 154, 44, 'UI-05 免费轨', UI),
        (180, 170, 154, 44, 'UI-05 高级轨', UI),
        (16, 220, 154, 610, 'UI-16 奖励格', UI),
        (180, 220, 154, 610, 'UI-16 高级格', UI),
        (316, 848, 98, 42, 'UI-01 一键领取', UI),
        (16, 854, 80, 36, 'UI-01 返回', UI),
    ],
    # 2.8 任务：UI-14 条目，IC-06 分类，UI-01 领取
    '任务界面.png': [
        (14, 50, 118, 42, 'IC-01 资源栏', IC),
        (16, 108, 90, 34, 'IC-06 每日', IC),
        (16, 146, 398, 660, 'UI-14 任务条目', UI),
        (316, 854, 98, 36, 'UI-01 一键领取', UI),
        (16, 854, 80, 36, 'UI-01 返回', UI),
    ],
    # 成就
    '成就界面.png': [
        (14, 50, 118, 42, 'IC-01 资源栏', IC),
        (16, 108, 90, 34, 'IC-16 成就', IC),
        (16, 146, 398, 660, 'UI-14 成就条目', UI),
        (316, 854, 98, 36, 'UI-01 一键领取', UI),
        (16, 854, 80, 36, 'UI-01 返回', UI),
    ],
    # 2.9 排行榜：UI-17 行，IC-14 奖牌，UI-28 头像框，UI-05 页签
    '排行榜界面.png': [
        (14, 50, 118, 42, 'IC-01 资源栏', IC),
        (16, 124, 398, 36, 'UI-17 自己行', UI),
        (16, 164, 398, 600, 'UI-17 榜单行', UI),
        (16, 820, 398, 36, 'UI-05 榜单页签', UI),
        (146, 862, 240, 34, 'UI-01 排名', UI),
        (16, 862, 80, 34, 'UI-01 返回', UI),
    ],
    # 2.10 结算：BG-04/05，UI-23 星级，FX-03 特效
    '胜利结算.png': [
        (16, 120, 398, 80, 'BG-04 胜利底', BG),
        (40, 372, 350, 240, 'UI-23 结果卡', UI),
        (120, 620, 190, 46, 'UI-01 返回大厅', UI),
    ],
    '失败结算.png': [
        (16, 120, 398, 80, 'BG-05 失败底', BG),
        (40, 372, 350, 240, 'UI-23 结果卡', UI),
        (120, 620, 190, 46, 'UI-01 返回大厅', UI),
    ],
    # 2.11 战斗：IC-01 资源，UI-30 HUD，TL-* 地块，UN-* 队伍，BU-* 建筑
    '战斗初始棋盘.png': [
        (8, 46, 200, 46, 'IC-01/UI-30 顶栏', IC),
        (0, 99, 430, 58, 'UI-30 对战态', UI),
        (0, 164, 430, 638, 'TL-* 棋盘', TL),
        (16, 854, 398, 36, 'UI-01 手势提示', UI),
    ],
    '战斗中期画面.png': [
        (8, 46, 200, 46, 'IC-01/UI-30 顶栏', IC),
        (0, 99, 430, 58, 'UI-30 对战态', UI),
        (110, 180, 210, 160, 'BU-BLD 己方基地', BLD),
        (170, 192, 120, 130, 'UN-* 行军队伍', UN),
        (0, 340, 430, 460, 'TL-* 棋盘', TL),
        (16, 854, 398, 36, 'UI-01 手势提示', UI),
    ],
    # 2.12 覆盖层：BG-08/UI-02 面板，IC-11 设置，UI-11 开关，IC-05 关闭
    '设置面板.png': [
        (92, 260, 246, 440, 'BG-08/UI-02 面板', BG),
        (300, 268, 32, 32, 'IC-05 关闭', IC),
        (108, 320, 214, 52, 'UI-11 音效开关', UI),
        (108, 380, 214, 52, 'UI-11 音乐开关', UI),
        (108, 440, 214, 52, 'UI-18 震动行', UI),
    ],
    '适龄提示8+.png': [
        (60, 210, 310, 500, 'BG-08 合规面板', BG),
        (150, 330, 130, 130, 'UI-02 8+标识', UI),
        (110, 660, 210, 46, 'UI-01 确认', UI),
    ],
}


def font(size: int):
    if FONT.exists():
        return ImageFont.truetype(str(FONT), size)
    return ImageFont.load_default()


def draw_labels(src: Path, dst: Path, boxes) -> None:
    base = Image.open(src).convert('RGBA')
    k = base.width / BASE_W
    layer = Image.new('RGBA', base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    f = font(max(13, int(12 * k)))

    for x, y, w, h, label, color in boxes:
        box = (int(x * k), int(y * k), int((x + w) * k), int((y + h) * k))
        # 半透明色块 + 描边
        d.rectangle(box, fill=(*color, 34), outline=(*color, 235), width=max(2, int(2 * k)))
        # 标签底条（置于框顶）
        tw = d.textbbox((0, 0), label, font=f)[2]
        th = d.textbbox((0, 0), label, font=f)[3]
        lx = box[0] + int(5 * k)
        ly = box[1] + int(3 * k)
        # 右边界钳制：标签靠近截图右缘时左移，避免文字被裁切
        max_lx = base.width - tw - int(12 * k)
        if lx > max_lx:
            lx = max_lx
        d.rounded_rectangle(
            (lx - int(4 * k), ly - int(3 * k), lx + tw + int(6 * k), ly + th + int(6 * k)),
            radius=int(4 * k), fill=(6, 14, 28, 225),
        )
        d.text((lx, ly), label, font=f, fill=(*WHITE, 255))

    out = Image.alpha_composite(base, layer).convert('RGB')
    out.save(dst, 'PNG', optimize=True)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    done = []
    for name, boxes in sorted(LABELS.items()):
        src = CUR / name
        if not src.exists():
            print(f'  [skip missing] {src}')
            continue
        dst = OUT / (Path(name).stem + '-labels.png')
        draw_labels(src, dst, boxes)
        done.append(dst.name)
    print(f'已生成 {len(done)} 张素材编号标注图 → {OUT}')
    for n in done:
        print(f'  {n}')


if __name__ == '__main__':
    main()
