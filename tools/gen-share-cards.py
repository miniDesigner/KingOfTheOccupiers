#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成微信小游戏分享卡片图（主包 share/ 目录，5:4 = 800x640）。

背景与标题沿用启动图 assets/assets/splash.png 的深蓝渐变 + 金色"占地之王"风格，
各入口配专属文案，方便后续扩展新入口：在 CARDS 里加一条即可。

微信分享卡片强制 5:4，官方推荐 500x400；这里用 800x640 兼顾清晰度与包体。

用法：python3 tools/gen-share-cards.py
"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "share")
FONT_PATH = os.path.join(ROOT, "fonts", "title.ttf")

W, H = 800, 640
BG_TOP = (18, 32, 58)
BG_BOTTOM = (43, 74, 111)
GOLD = (255, 210, 63)
CLOUD = (234, 248, 255)
ORANGE = (255, 140, 66)

# 入口 -> (文件名, 主文案, 副文案)
CARDS = {
    "lobby": ("card_lobby.png", "占地之王", "来和我一决高下！"),
    "victory": ("card_victory.png", "胜利属于我", "谁能挡我？来挑战！"),
    "defeat": ("card_defeat.png", "谁来帮帮我", "替我报仇，来一局！"),
}


def load_font(size):
    return ImageFont.truetype(FONT_PATH, size)


def center_text(draw, y, text, font, fill):
    box = draw.textbbox((0, 0), text, font=font)
    tw = box[2] - box[0]
    draw.text(((W - tw) / 2, y), text, font=font, fill=fill)


def make_gradient():
    img = Image.new("RGB", (W, H))
    px = img.load()
    for y in range(H):
        t = y / max(1, H - 1)
        c = tuple(int(BG_TOP[i] + (BG_BOTTOM[i] - BG_TOP[i]) * t) for i in range(3))
        for x in range(W):
            px[x, y] = c
    return img


def draw_hexagons(draw, alpha_layer):
    """背景六边形网格装饰（占地玩法意象），低透明度不抢标题。"""
    ad = ImageDraw.Draw(alpha_layer)
    r = 46
    dx = r * 1.5
    dy = (3 ** 0.5) * r
    for col in range(-1, W // int(dx) + 2):
        for row in range(-1, H // int(dy) + 2):
            cx = col * dx
            cy = row * dy + (dx if col % 2 else 0)
            pts = [
                (cx + r * __import__("math").cos(__import__("math").pi / 3 * i),
                 cy + r * __import__("math").sin(__import__("math").pi / 3 * i))
                for i in range(6)
            ]
            ad.line(pts + [pts[0]], fill=(91, 184, 232, 26), width=2)


def build(scene, filename, title, subtitle):
    img = make_gradient().convert("RGBA")

    # 六边形网格
    deco = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_hexagons(None, deco)
    img = Image.alpha_composite(img, deco)

    draw = ImageDraw.Draw(img)

    # 顶部/底部暖色光带
    draw.rectangle([0, 0, W, 6], fill=GOLD + (255,))
    draw.rectangle([0, H - 6, W, H], fill=ORANGE + (255,))

    # 主标题
    center_text(draw, 168, title, load_font(104), GOLD + (255,))
    # 英文副标题
    center_text(draw, 300, "KING OF THE OCCUPIERS", load_font(30), CLOUD + (220,))
    # 装饰横线
    draw.line([(W // 2 - 150, 358), (W // 2 + 150, 358)], fill=GOLD + (180,), width=3)
    # 入口文案
    center_text(draw, 404, subtitle, load_font(52), CLOUD + (255,))
    # 底部邀请（避免用中点符号：思源黑体子集缺字形会显示方框）
    center_text(draw, 524, "占地为王  策略对决", load_font(26), CLOUD + (160,))

    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, filename)
    img.convert("RGB").save(out, "PNG", optimize=True)
    print("生成:", out, img.size)


def main():
    for scene, (filename, title, subtitle) in CARDS.items():
        build(scene, filename, title, subtitle)


if __name__ == "__main__":
    main()
