#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 docs/ui 下的两份 Markdown 文档生成自包含 HTML（图片 base64 内嵌 + 目录导航 + 点击放大）。

用法：
    python3 tools/build-ui-docs-html.py

产出：
    docs/ui/UI-GRID-DESIGN.html
    docs/ui/UI-ART-REQUIREMENTS.html

图片来源：.workbuddy/artifacts/screenshots/current-ui 当前版本界面截图、assets 图片素材。
当前界面截图由 tools/capture-ui-shots.mjs 按当前代码重新截取，再按宽 1080 等比放大；
栅格文档不再展示 docs/archive/ui 下的旧版设计稿。重跑顺序：先截图与放大脚本，再本脚本。
"""

from __future__ import annotations

import base64
import html as html_mod
import io
import re
from pathlib import Path

import markdown
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "docs" / "ui"

CURRENT = ROOT / ".workbuddy" / "artifacts" / "screenshots" / "current-ui"
ART_SHOTS = ROOT / ".workbuddy" / "artifacts" / "screenshots"
ASSETS = ROOT / "assets"


def uri(path: Path, max_w: int = 520, fmt: str = "JPEG", quality: int = 82) -> str | None:
    """压缩为 max_w 宽并转 data URI；缺文件返回 None 并提示。"""
    if not path.exists():
        print(f"  [skip missing] {path}")
        return None
    im = Image.open(path)
    if im.width > max_w:
        h = round(im.height * max_w / im.width)
        im = im.resize((max_w, h), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    if fmt == "JPEG":
        if im.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", im.size, (240, 244, 248))
            bg.paste(im.convert("RGBA"), mask=im.convert("RGBA").split()[-1])
            im = bg
        else:
            im = im.convert("RGB")
        im.save(buf, "JPEG", quality=quality, optimize=True)
        mime = "image/jpeg"
    else:
        im.convert("RGBA").save(buf, "PNG", optimize=True)
        mime = "image/png"
    return f"data:{mime};base64," + base64.b64encode(buf.getvalue()).decode("ascii")


# ---------------------------------------------------------------- 图片配置
# (标题关键词, [(路径, 说明, 最大宽, 格式)])
GRID_OVERLAYS = ART_SHOTS / "grid-overlays"


def g(name: str, caption: str, max_w: int = 520):
    """截图 + 对应栅格标注图，成对插入，保证每张界面截图后面紧跟栅格图。"""
    stem = Path(name).stem
    return [
        (CURRENT / name, caption, max_w, "JPEG"),
        (GRID_OVERLAYS / f"{stem}-grid.png", f"栅格图：{caption}", max_w, "JPEG"),
    ]


def g_detail(caption: str, max_w: int = 680):
    return [
        (ART_SHOTS / "信息条压缩-430-放大.png", caption, max_w, "JPEG"),
        (GRID_OVERLAYS / "信息条压缩-430-放大-grid.png", f"栅格图：{caption}", max_w, "JPEG"),
    ]


GRID_IMAGES = [
    (("2. 子界面统一栅格",),
        g("布阵界面.png", "当前界面表现：顶部状态带 / 内容区 / 底部操作带（以布阵为例）")
        + g("商店界面.png", "当前界面表现：底部分页与返回 / 主按钮（以商店为例）")),
    (("3. 战斗栅格",),
        g("战斗初始棋盘.png", "当前战斗界面：顶部状态带 / 对战态势带 / 棋盘视口")
        + g("战斗中期画面.png", "当前战斗界面：翻格、领地态势与 HUD 同时显示")),
    (("4. 共用组件与视觉契约",),
        g("设置面板.png", "当前界面表现：面板、开关与列表行", 460)
        + g("排行榜界面.png", "当前界面表现：页签、榜单行与高亮标记")),
    (("5.1 加载页",), g("启动加载页.png", "加载页实机：全屏铺底 + 健康忠告（当前版本）", 430)),
    (("5.2 大厅",), g("大厅全景.png", "大厅实机：舞台底 + 底部导航（当前版本）")),
    (("5.3 对战准备",),
        g("布阵界面.png", "布阵实机：上阵槽 / 羁绊 / 建筑 / 4 列图鉴（当前版本）")
        + g_detail("兵种图鉴信息条放大：18px 单行 + 左右内边距 10（2026-11-30 现状）")),
    (("5.4 兵种招募",), g("招募界面.png", "招募实机：图鉴卡 / 概率卡 / 召唤法阵 / 抽卡按钮（当前版本）")),
    (("5.5 商店",), g("商店界面.png", "商店实机：底部分页 + 云白商品卡（当前版本）")),
    (("5.6 科技树",), g("科技界面.png", "科技实机：4 分支页签 + 2 列节点（当前版本）")),
    (("5.7 通行证",), g("通行证界面.png", "通行证实机：免费/高级双轨 + 一键领取（当前版本，补图）")),
    (("5.8 任务",),
        g("任务界面.png", "任务实机：分类标题 + 条目 + 一键领取（当前版本）")
        + g("成就界面.png", "成就实机：成就条目与进度（当前版本，补图）")),
    (("5.9 排行榜",), g("排行榜界面.png", "排行榜实机：4 榜单页签 + 榜单行（当前版本）")),
    (("5.10 结算",),
        g("胜利结算.png", "胜利结算实机（当前版本）", 430)
        + g("失败结算.png", "失败结算实机（当前版本）", 430)),
    (("5.11 战斗 HUD",), g("战斗中期画面.png", "战斗中期实机：HUD + 翻格 + 领地态势（当前版本）")),
    (("5.12 覆盖层",),
        g("适龄提示8+.png", "合规覆盖层：适龄提示首次确认（当前版本）", 430)
        + g("设置面板.png", "设置覆盖层：6 行设置项（当前版本，补图）", 460)),
]


def art(path: str, caption: str, max_w: int = 220, fmt: str = "PNG") -> tuple[Path, str, int, str]:
    return (ASSETS / path, caption, max_w, fmt)


ART_IMAGES = [
    (("2.0 全局通用",), [
        art("ui/btn_normal.9.png", "UI-01 按钮常态", 180),
        art("ui/btn_selected.9.png", "UI-01 按钮选中", 180),
        art("ui/panel.9.png", "UI-02 通用面板底", 130),
        art("ui/quality_q4.9.png", "UI-03 品质框 Q4", 140),
        art("ui/quality_q6.9.png", "UI-03 品质框 Q6", 140),
        art("ui/bar_fill.9.png", "UI-04 进度条填充", 200),
        art("ui/tab_selected.9.png", "UI-05 页签选中", 150),
        art("ui/card.9.png", "UI-06 兵种卡底", 140),
        art("ui/card_empty.9.png", "UI-06 空槽底", 140),
        art("ui/badge.png", "UI-07 红点角标", 90),
        art("ui/back_normal.png", "UI-08 返回按钮常态", 180),
        art("ui/back_pressed.png", "UI-08 返回按钮按下", 180),
        art("ui/toast_info.9.png", "UI-09 Toast 信息", 180),
        art("ui/fade_top.png", "UI-10 顶部渐隐遮罩", 120),
        art("ui/fade_bottom.png", "UI-10 底部渐隐遮罩", 120),
        art("ui/switch_off.png", "UI-11 开关关闭", 140),
        art("ui/switch_on.png", "UI-11 开关开启", 140),
        art("ui/slider_sfx.9.png", "UI-12 音效滑块", 200),
        art("ui/slider_bgm.9.png", "UI-12 音乐滑块", 200),
        art("ui/list_item.9.png", "UI-26 通用列表项", 200),
        art("ui/avatar_frame.png", "UI-28 玩家头像框", 120),
        art("ui/loading_tip.9.png", "UI-29 加载提示底板", 200),
        art("icons/currency_coin.png", "IC-01 金币", 120),
        art("icons/currency_gem.png", "IC-01 钻石", 120),
        art("icons/currency_stardust.png", "IC-01 星尘", 120),
        art("icons/currency_ticket.png", "IC-01 英雄券（已正式化）", 120),
        art("icons/quality_mark_q4.png", "IC-07 品质角标 Q4", 100),
        art("units/unit_38.png", "UN-* 兵种立绘（风格标杆）", 220),
        art("buildings/barracks_unit_38.png", "BU-* 兵种专属兵营", 200),
        art("buildings/tower.png", "BU-BLD 箭塔", 180),
        art("buildings/mine.png", "BU-BLD 金矿", 180),
        art("buildings/hq_ally.png", "BU-BLD 大本营", 180),
    ]),
    (("2.1 加载页",), [
        (CURRENT / "启动加载页.png", "当前界面：加载页与底部健康提示", 430, "JPEG"),
        art("bg/loading_logo.png", "BG-06 品牌 Logo（缩略）", 360, "JPEG"),
        art("bg/loading_art.jpg", "BG-06 竖屏插画（缩略）", 360, "JPEG"),
        # 应用类路径坑：manifest 写 assets/splash.png（相对 assets/），实际落盘 assets/assets/
        art("assets/splash.png", "AP-02 启动图（缩略）", 300, "JPEG"),
    ]),
    (("2.2 大厅",), [
        (CURRENT / "大厅全景.png", "当前界面：大厅舞台、段位徽章与底部导航", 520, "JPEG"),
        art("bg/lobby_bg.jpg", "BG-01 大厅舞台底（缩略，明度仍需 ≤L130）", 420, "JPEG"),
        art("icons/nav_deploy.png", "IC-02 布阵", 120),
        art("icons/nav_shop.png", "IC-02 商店", 120),
        art("icons/nav_gacha.png", "IC-02 招募", 120),
        art("icons/nav_tech.png", "IC-02 科技", 120),
        art("icons/nav_rank.png", "IC-02 排行榜", 120),
        art("icons/lobby_battle.png", "IC-03 开战", 120),
    ]),
    (("2.3 对战准备",), [
        (CURRENT / "布阵界面.png", "当前界面：上阵槽、羁绊、建筑卡与兵种图鉴", 520, "JPEG"),
        art("units/unit_38.png", "UN-38 幼龙立绘（风格标杆）", 260),
        art("buildings/barracks_unit_38.png", "BU-38 兵种专属兵营（V6 正式化）", 220),
        art("ui/slot_empty.9.png", "UI-20 布阵空槽", 150),
        art("icons/synergy_melee.png", "IC-09 近战羁绊", 120),
        art("icons/building_up_tower.png", "IC-10 箭塔强化", 120),
    ]),
    (("2.4 兵种招募",), [
        (CURRENT / "招募界面.png", "当前界面：图鉴收集、概率说明与召唤法阵", 520, "JPEG"),
        art("bg/gacha_bg.jpg", "BG-02 招募渐变底（缩略）", 360, "JPEG"),
        art("bg/gacha_circle.png", "BG-02 光柱符文阵（缩略）", 360, "JPEG"),
        art("effects/gacha_epic_q4.png", "FX-01 紫 Q4", 140),
        art("effects/gacha_epic_q5.png", "FX-01 橙 Q5", 140),
        art("effects/gacha_epic_q6.png", "FX-01 红 Q6", 140),
        art("ui/gacha_rate.9.png", "UI-25 概率条（深底细长条）", 200),
    ]),
    (("2.5 商店",), [
        (CURRENT / "商店界面.png", "当前界面：商品卡、页签与购买按钮", 520, "JPEG"),
        art("ui/shop_card_normal.9.png", "UI-13 普通商品卡", 240),
        art("ui/shop_card_free.9.png", "UI-13 免费商品卡", 240),
        art("icons/shop_cat_coin.png", "IC-15 金币品类", 120),
        art("icons/shop_cat_gem.png", "IC-15 钻石品类", 120),
        art("icons/shop_cat_unit.png", "IC-15 兵种品类", 120),
    ]),
    (("2.6 科技树",), [
        (CURRENT / "科技界面.png", "当前界面：分支页签与节点列表", 520, "JPEG"),
        art("ui/tech_node_locked.9.png", "UI-15 节点·未解锁", 200),
        art("ui/tech_node_upgradeable.9.png", "UI-15 节点·可升级", 200),
        art("ui/tech_node_max.9.png", "UI-15 节点·满级", 200),
        art("icons/tech_branch_military.png", "IC-08 军事分支", 120),
    ]),
    (("2.7 通行证",), [
        (CURRENT / "通行证界面.png", "当前界面：赛季卡、奖励格与一键领取", 520, "JPEG"),
        art("bg/bp_banner.jpg", "BG-09 通行证横幅（缩略）", 420, "JPEG"),
        art("ui/bp_cell_claimable.9.png", "UI-16 可领", 140),
        art("ui/bp_cell_claimed.9.png", "UI-16 已领", 140),
        art("ui/bp_cell_locked.9.png", "UI-16 未解锁", 140),
        art("ui/bp_cell_premium.9.png", "UI-16 需高级", 140),
    ]),
    (("2.8 任务",), [
        (CURRENT / "任务界面.png", "当前界面：任务分类、条目与一键领取", 520, "JPEG"),
        (CURRENT / "成就界面.png", "当前界面：成就统计与条目卡片", 520, "JPEG"),
        art("ui/quest_item_claimable.9.png", "UI-14 任务条目·可领", 220),
        art("ui/quest_item_progress.9.png", "UI-14 进行中", 220),
        art("icons/quest_daily.png", "IC-06 每日", 120),
        art("icons/achieve_firstwin.png", "IC-16 首胜徽章", 120),
    ]),
    (("2.9 排行榜",), [
        (CURRENT / "排行榜界面.png", "当前界面：四榜单页签与玩家行", 520, "JPEG"),
        art("ui/rank_row_self.9.png", "UI-17 榜单行·自己", 220),
        art("icons/medal_gold.png", "IC-14 金牌", 120),
        art("icons/medal_silver.png", "IC-14 银牌", 120),
        art("icons/medal_bronze.png", "IC-14 铜牌", 120),
        art("ui/avatar_frame.png", "UI-28 头像框", 120),
    ]),
    (("2.10 结算",), [
        (CURRENT / "胜利结算.png", "当前界面：胜利结算与奖励展示", 430, "JPEG"),
        (CURRENT / "失败结算.png", "当前界面：失败结算与返回入口", 430, "JPEG"),
        art("bg/result_win.jpg", "BG-04 胜利主视觉（缩略）", 300, "JPEG"),
        art("bg/result_lose.jpg", "BG-05 失败主视觉（缩略）", 300, "JPEG"),
        art("ui/result_star.9.png", "UI-23 星级底板", 200),
        art("effects/firework.png", "FX-03 胜利烟花", 140),
        art("effects/defeat_flash.png", "FX-04 失败闪屏", 140),
    ]),
    (("2.11 战斗 HUD",), [
        (CURRENT / "战斗初始棋盘.png", "当前界面：战斗开局棋盘与顶部信息", 520, "JPEG"),
        (CURRENT / "战斗中期画面.png", "当前界面：战斗中期 HUD 与领地态势", 520, "JPEG"),
        art("bg/battle_bg.jpg", "BG-03 战斗底图（缩略）", 300, "JPEG"),
        art("tiles/hex_bright.png", "TL-01 明格", 180),
        art("tiles/mountain.png", "TL-02 山脉障碍", 180),
        art("ui/hud_top.9.png", "UI-30 HUD 顶栏", 240),
        art("effects/combat_hit.png", "FX-05 命中", 140),
        art("effects/build_beam.png", "FX-07 升级光柱", 100),
    ]),
    (("2.12 覆盖层",), [
        (CURRENT / "设置面板.png", "当前界面：设置面板与开关行", 460, "JPEG"),
        (CURRENT / "适龄提示8+.png", "当前界面：适龄提示确认层", 430, "JPEG"),
        art("bg/panel_bg.9.png", "BG-08 通用面板底（缩略）", 300, "JPEG"),
        art("ui/panel.9.png", "UI-02 面板九宫格", 180),
        art("ui/switch_on.png", "UI-11 开关·开", 120),
        art("ui/account_row_current.9.png", "UI-18 账号行·当前", 200),
        art("icons/state_close.png", "IC-05 关闭", 120),
    ]),
]


def gallery_specs(pattern: str, prefix: str, max_w: int = 130, fmt: str = "PNG"):
    """按文件名中的数字自然排序，生成一组素材缩略图配置。"""
    def sort_key(p: Path):
        m = re.search(r"(\d+)", p.stem)
        return (int(m.group(1)) if m else 10**6, p.name)

    files = sorted(ASSETS.glob(pattern), key=sort_key)
    return [(p, f"{prefix} {p.stem}", max_w, fmt) for p in files]


ART_IMAGES += [
    (("6.1 兵种立绘",), gallery_specs("units/unit_[0-9][0-9].png", "UN", 130)),
    (("6.2 兵种裁切小图",), gallery_specs("units/unit_small_*.png", "UN-small", 110)),
    (("6.3 种族等级图标",), gallery_specs("units/race_*.png", "RACE", 110)),
    (("6.4 兵种行走与攻击序列",), gallery_specs("units/unit_walk_*.png", "WALK", 160)),
    (("6.5 兵种专属兵营",), gallery_specs("buildings/barracks_unit_*.png", "BU", 150)),
]

CSS = """
:root{--ink:#12263f;--muted:#64748b;--line:#e2e8f0;--accent:#2563eb;--bg:#f8fafc;--card:#fff}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.7 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.layout{display:flex;gap:24px;max-width:1500px;margin:0 auto;padding:24px}
nav.toc{position:sticky;top:24px;align-self:flex-start;width:260px;max-height:calc(100vh - 48px);overflow:auto;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px;flex:0 0 auto}
nav.toc h2{font-size:15px;margin:0 0 10px;color:var(--accent)}
nav.toc a{display:block;color:var(--ink);text-decoration:none;padding:3px 0;font-size:13px}
nav.toc a:hover{color:var(--accent)}
nav.toc a.lv3{padding-left:14px;color:var(--muted)}
main{flex:1;min-width:0;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:28px 36px 60px}
h1{font-size:28px;margin:0 0 12px;border-bottom:3px solid var(--accent);padding-bottom:12px}
h2{font-size:21px;margin:36px 0 12px;border-left:5px solid var(--accent);padding-left:10px}
h3{font-size:17px;margin:26px 0 10px;color:#1e3a5f}
h4{font-size:15px;margin:20px 0 8px}
p,li{font-size:14px}
blockquote{margin:14px 0;padding:10px 16px;background:#eff6ff;border-left:4px solid var(--accent);border-radius:0 8px 8px 0;color:#334155}
code{background:#f1f5f9;padding:2px 5px;border-radius:4px;font-size:12.5px;color:#0f172a}
pre{background:#0f172a;color:#e2e8f0;padding:14px 18px;border-radius:8px;overflow:auto;line-height:1.5}
pre code{background:none;color:inherit;padding:0}
table{border-collapse:collapse;width:100%;margin:14px 0 22px;font-size:13px}
th,td{border:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top}
th{background:#eff6ff;color:#1e3a5f}
tr:nth-child(even) td{background:#fafcff}
.img-grid{display:flex;flex-wrap:wrap;align-items:flex-start;gap:14px;margin:14px 0 26px}
figure{margin:0;background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px;max-width:100%;box-shadow:0 1px 3px rgba(15,23,42,.06)}
figure img{display:block;max-width:100%;height:auto;border-radius:6px;cursor:zoom-in;background:repeating-conic-gradient(#f1f5f9 0% 25%, #e2e8f0 0% 50%) 50%/16px 16px}
figcaption{font-size:12px;color:var(--muted);margin-top:7px;text-align:center;line-height:1.45}
@media(max-width:900px){.layout{flex-direction:column;padding:12px}nav.toc{position:static;width:100%;max-height:none}main{padding:18px}}
"""

JS = """
function openLightbox(img){
  const box=document.createElement('div');
  box.style.cssText='position:fixed;inset:0;background:rgba(2,6,23,.92);display:flex;align-items:center;justify-content:center;z-index:9999;cursor:zoom-out;padding:24px';
  const big=document.createElement('img');
  big.src=img.src;big.style.cssText='max-width:96vw;max-height:92vh;object-fit:contain;border-radius:8px;box-shadow:0 12px 48px rgba(0,0,0,.6)';
  const cap=document.createElement('div');
  cap.textContent=img.closest('figure').querySelector('figcaption').textContent;
  cap.style.cssText='position:absolute;bottom:16px;left:0;right:0;text-align:center;color:#e2e8f0;font-size:13px';
  box.appendChild(big);box.appendChild(cap);box.onclick=()=>box.remove();document.body.appendChild(box);
}
"""


HEADING_RE = re.compile(r'<h([23]) id="([^"]+)">(.*?)</h\1>')


def build(md_path: Path, out_path: Path, images, label_dir: Path | None = None) -> None:
    text = md_path.read_text(encoding="utf-8")
    body = markdown.markdown(text, extensions=["tables", "fenced_code", "toc"])
    inserted: set[str] = set()

    def insert_after_heading(match: re.Match) -> str:
        level, _id, raw = match.group(1), match.group(2), match.group(3)
        title = re.sub(r"<[^>]+>", "", raw)
        out = match.group(0)
        for keywords, specs in images:
            key = keywords[0]
            if key not in title or key in inserted:
                continue
            figs = []
            for path, caption, max_w, fmt in specs:
                data = uri(path, max_w, fmt)
                if not data:
                    continue
                safe = html_mod.escape(caption, quote=True)
                figs.append(
                    '<figure><img src="' + data + '" alt="' + safe
                    + '" loading="lazy" onclick="openLightbox(this)"><figcaption>'
                    + safe + '</figcaption></figure>'
                )
                # 素材文档：截图后面紧跟一张素材编号标注图（以截图为底、在素材位置标编号）
                if label_dir is not None and path.parent == CURRENT:
                    label_path = label_dir / (path.stem + "-labels.png")
                    label_data = uri(label_path, max_w, "JPEG")
                    if label_data:
                        label_cap = html_mod.escape("素材编号标注：" + caption, quote=True)
                        figs.append(
                            '<figure><img src="' + label_data + '" alt="' + label_cap
                            + '" loading="lazy" onclick="openLightbox(this)"><figcaption>'
                            + label_cap + '</figcaption></figure>'
                        )
            if figs:
                out += '<div class="img-grid">' + "".join(figs) + "</div>"
                inserted.add(key)
            break
        return out

    body = HEADING_RE.sub(insert_after_heading, body)

    toc_items = []
    for match in HEADING_RE.finditer(body):
        level, anchor, raw = match.group(1), match.group(2), match.group(3)
        title = html_mod.escape(re.sub(r"<[^>]+>", "", raw))
        cls = ' class="lv3"' if level == "3" else ""
        toc_items.append(f'<a href="#{anchor}"{cls}>{title}</a>')
    toc = '<nav class="toc"><h2>目录 · 点击跳转</h2>' + "".join(toc_items) + "</nav>"

    page = (
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        "<link rel=\"icon\" href=\"data:,\">"
        f"<title>{out_path.stem}</title><style>{CSS}</style></head><body>"
        f'<div class="layout">{toc}<main>{body}</main></div>'
        f"<script>{JS}</script></body></html>"
    )
    out_path.write_text(page, encoding="utf-8")
    print(f"  {out_path.name}: {out_path.stat().st_size / 1024 / 1024:.2f} MB, {len(inserted)} 图组")


def main() -> None:
    build(OUT_DIR / "UI-GRID-DESIGN.md", OUT_DIR / "UI-GRID-DESIGN.html", GRID_IMAGES)
    build(OUT_DIR / "UI-ART-REQUIREMENTS.md", OUT_DIR / "UI-ART-REQUIREMENTS.html", ART_IMAGES,
          label_dir=ART_SHOTS / "asset-labels")


if __name__ == "__main__":
    main()
