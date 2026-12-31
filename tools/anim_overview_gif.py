# -*- coding: utf-8 -*-
"""把一批 4×4 图集动画拼成「一张图」总览动图（GIF）。

所有片段在同一张图上同时播放、循环；每格下方标片段名与帧区间。
后续每一批动画（兵种 8 方向、地块建筑、出生死亡等）都复用它输出
`anim_overview_<批号>.gif`，让用户只看一张图就能看完本批所有动画。

用法见 docs/art/基准批-v4/make_overview_gif_v4.py。

约定：
- 图集：4×4 网格、单帧 cell×cell（默认 96），文件位于 atlas_dir/<key>.png
- clip = dict(label, sub, key, start, count, ms, loop=True)
  loop=True  → 片段内循环（idle / produce / move 等）
  loop=False → 播完停在末帧（build / hit / destroy / fire 等 clamp 语义）
- 主时间轴 12fps（83ms/tick），总 tick 取各片段周期的 lcm（上限 120），
  保证循环接缝处每段都回到第 0 帧，不出现半截帧。
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont

TICK_MS = 83  # 12fps

BG = (24, 31, 43)
TILE_BG = (34, 42, 56)
LINE = (58, 72, 92)
TXT = (232, 238, 246)
SUB = (150, 164, 184)
ACC = (255, 205, 90)


def load_font(size, bold=False):
    for p in (('C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc'),
              'C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/Deng.ttf'):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            continue
    return ImageFont.load_default()


def _load_atlas_frames(path, cell, count):
    im = Image.open(path).convert('RGBA')
    out = []
    for i in range(count):
        r, c = divmod(i, 4)
        out.append(im.crop((c * cell, r * cell, (c + 1) * cell, (r + 1) * cell)))
    return out


def _ticks_of(count, ms):
    return max(1, int(round(count * ms / float(TICK_MS))))


def _flatten(frame, size, tile_bg=TILE_BG):
    """RGBA 帧缩放到 size 并压到深色格底上（GIF 无 alpha，必须实底）。"""
    fr = frame.resize((size, size), Image.Resampling.LANCZOS)
    card = Image.new('RGBA', (size, size), tile_bg + (255,))
    card.alpha_composite(fr)
    return card.convert('RGB')


def _common_ticks(all_ticks, cap=120):
    """各片段周期的最小公倍数（上限 cap）；超限时退回最长片段周期。"""
    total = 1
    for t in all_ticks:
        total = total * t // math.gcd(total, t)
        if total > cap:
            return max(all_ticks)
    return total


def make_overview_gif(out_path, clips, atlas_dir, cell=96, cols=3, tile=168,
                      title='动画总览', subtitle='', colors=128, log=print):
    """拼一张「所有片段同时播放」的 GIF 总览图。

    clips    : [dict(label, sub, key, start, count, ms, loop)]
    atlas_dir: 图集目录（<key>.png）
    tile     : 单格显示边长（px）；总宽 = PAD*2 + cols*tile + (cols-1)*gap
    colors   : 共享调色板色数（默认 128；共享调色板 + disposal=1 才能把
               几十帧的 GIF 压到几 MB 以内，否则每帧独立调色板会膨胀 3~5 倍）
    """
    PAD = 22
    GAP = 14
    LBL_H = 44
    HEAD_H = 78 if subtitle else 52

    n = len(clips)
    rows = (n + cols - 1) // cols
    width = PAD * 2 + cols * tile + (cols - 1) * GAP
    height = HEAD_H + PAD * 0 + rows * (tile + LBL_H) + (rows - 1) * GAP + PAD

    f_title = load_font(24, True)
    f_sub = load_font(13)
    f_lbl = load_font(15, True)
    f_lbl2 = load_font(11)

    # 预取每段的帧与时间轴
    prepared = []
    for c in clips:
        ath = _load_atlas_frames(os.path.join(atlas_dir, c['key'] + '.png'), cell, c['start'] + c['count'])
        frs = [_flatten(ath[c['start'] + i], tile) for i in range(c['count'])]
        prepared.append(dict(clip=c, frames=frs, ticks=_ticks_of(c['count'], c['ms'])))

    total_ticks = _common_ticks([p['ticks'] for p in prepared])

    # 静态底板（标题 + 格框 + 标签），逐帧只贴动画格
    base = Image.new('RGB', (width, height), BG)
    dr = ImageDraw.Draw(base)

    def fit(text, size, bold=False, min_size=11, maxw=None):
        """字号自适应：超宽时逐级缩小，避免标题/标签被画布或格子裁掉。"""
        limit = (width - PAD * 2) if maxw is None else maxw
        while size > min_size:
            f = load_font(size, bold)
            if dr.textlength(text, font=f) <= limit:
                return f
            size -= 1
        return load_font(min_size, bold)

    f_title = fit(title, 24, True)
    dr.text((PAD, 16), title, font=f_title, fill=TXT)
    if subtitle:
        dr.text((PAD, 50), subtitle, font=fit(subtitle, 13), fill=SUB)

    positions = []
    for i, p in enumerate(prepared):
        r, c = divmod(i, cols)
        x = PAD + c * (tile + GAP)
        y = HEAD_H + r * (tile + LBL_H + GAP)
        positions.append((x, y))
        dr.rectangle([x - 1, y - 1, x + tile, y + tile], outline=LINE)
        cl = p['clip']
        dr.text((x + 2, y + tile + 4), cl['label'],
                font=fit(cl['label'], 15, True, 11, maxw=tile - 4), fill=TXT)
        sub = cl.get('sub') or f"f{cl['start']}–f{cl['start'] + cl['count'] - 1} · {cl['count']}f · {cl['ms']}ms"
        dr.text((x + 2, y + tile + 26), sub,
                font=fit(sub, 11, False, 9, maxw=tile - 4), fill=ACC)

    out_frames = []
    for t in range(total_ticks):
        img = base.copy()
        for p, (x, y) in zip(prepared, positions):
            cl = p['clip']
            cnt = cl['count']
            if cl.get('loop', True):
                idx = t % cnt
            else:
                idx = min(cnt - 1, t)
            img.paste(p['frames'][idx], (x, y))
        out_frames.append(img)

    # 共享调色板量化（不抖动）：帧间差异只落在少数色块上，delta 帧极小
    pal = out_frames[0].quantize(colors=colors, dither=Image.Dither.NONE)
    q_frames = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in out_frames]
    q_frames[0].save(out_path, save_all=True, append_images=q_frames[1:],
                     duration=TICK_MS, loop=0, optimize=True, disposal=1)
    log(f'overview gif: {out_path}  {width}x{height}  frames={total_ticks}  '
        f'{os.path.getsize(out_path) / 1024:.0f} KB')
    return out_path
