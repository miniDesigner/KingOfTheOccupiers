#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成「全量素材使用清单」Markdown + 自包含 HTML。

依赖：tools/scan-asset-usage.py 产出的 asset-usage-scan.json
用法：python3 tools/scan-asset-usage.py && python3 tools/build-asset-catalog.py
"""
import json
import re
from collections import Counter, OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCAN = ROOT / '.workbuddy/artifacts/asset-usage-scan.json'
OUT_MD = ROOT / '.workbuddy/artifacts/全量素材使用清单-2026-12-01.md'
OUT_HTML = ROOT / '.workbuddy/artifacts/全量素材使用清单-2026-12-01.html'

FUNC_LABELS = {
    '_artUnit': '战斗单位 / 布阵图鉴立绘',
    '_artBuilding': '战斗建筑 / 兵营图',
    'iconKey': '各界面功能图标',
    'drawLobby': '大厅界面',
    '_drawSettingsOverlay': '设置面板',
    'drawHUD': '战斗 HUD',
    'complianceButtonLayout': '健康忠告 / 合规入口',
    '_drawGachaResult': '招募结果演出',
    'drawShop': '商店界面',
    '_drawCurrencyRun': '货币 / 资源图标行',
    '_drawResourceBar': '左上资源栏',
    '_artFx': '战斗特效',
    '_drawCloseButton': '通用关闭按钮',
    'drawGacha': '招募界面',
    'drawQuest': '任务界面',
    'drawDeploySelect': '布阵界面',
    '_drawLobbySettingButton': '大厅设置按钮',
    'drawMatchOverlay': '匹配弹窗',
    'drawTechPanel': '科技树界面',
    '_drawRecruitPanel': '招募面板',
    'drawGameOver': '结算界面',
    '_artPanel': '通用面板底',
    '_drawSynergyDetailPanel': '羁绊详情面板',
    '_drawAccountOverlay': '账号面板',
    '_artButton': '按钮控件',
    'pick_combatFx': '战斗特效状态选择',
    'pick_rewardCell': '通行证奖励格状态',
    '_drawBuildingDetailPanel': '建筑详情面板',
    'drawLeaderboard': '排行榜界面',
    '_artToast': 'Toast 提示条',
    'pick_techNode': '科技节点状态',
    'pick_walkFrame': '单位行走动画帧',
    'drawFlippingTile': '地块翻转动画',
    'drawArtLayer': '界面装饰层',
    '_artBar': '进度条',
    'pick_tab': '页签状态',
    '_drawBackButton': '返回按钮',
    'pick_shopCard': '商店卡片状态',
    '_drawFit': '缩放适配',
    '_drawBrickCell': '棋盘砖块绘制',
    'drawFlippedTile': '已翻开地块绘制',
    'drawObstacleTile': '障碍地块绘制',
    'pick_ambient': '环境粒子特效选择',
    'pick_avatarFrame': '玩家头像框选择',
    'pick_badge': '红点角标选择',
    'pick_barCap': '进度条端帽选择',
    'pick_barHighlight': '进度条高光选择',
    'pick_btnHover': '按钮悬停态选择',
    'pick_buildBeam': '升级光柱特效选择',
    'pick_buildingDetail': '建筑详情底板选择',
    'pick_fadeBottom': '底部渐隐遮罩选择',
    'pick_fadeTop': '顶部渐隐遮罩选择',
    'pick_listItem': '通用列表项选择',
    'pick_loadingTip': '加载提示底板选择',
    'pick_tabIndicator': '页签指示器选择',
    'pick_techLine': '科技连线选择',
    'pick_territoryWave': '领地波纹特效选择',
    'pick_tutorialDots': '新手引导步骤点选择',
    'pick_unitDetail': '兵种详情底板选择',
}

BIND_LABELS = {
    'BIND_ACCOUNT': '账号面板装饰层', 'BIND_ACHIEVEMENT': '成就界面装饰层',
    'BIND_APP': '应用级资源', 'BIND_BATTLE_PASS': '通行证装饰层',
    'BIND_BG': '界面背景装饰', 'BIND_DEPLOY_SELECT': '布阵界面装饰层',
    'BIND_GACHA': '招募界面装饰层', 'BIND_LEADERBOARD': '排行榜装饰层',
    'BIND_LOBBY': '大厅装饰层', 'BIND_PLAYING': '战斗界面装饰层',
    'BIND_PLAYING_BG': '战斗背景装饰', 'BIND_QUEST': '任务界面装饰层',
    'BIND_RESULT': '结算装饰层', 'BIND_SHOP': '商店装饰层',
    'BIND_TECH_PANEL': '科技树装饰层',
}

CAT_LABELS = OrderedDict([
    ('ui', '界面控件 ui/'), ('icons', '图标 icons/'), ('units', '单位 units/'),
    ('buildings', '建筑 buildings/'), ('bg', '背景 bg/'),
    ('effects', '特效 effects/'), ('tiles', '地块 tiles/'), ('assets', '应用 assets/'),
])


def usage(e):
    """返回「界面 + 用途」描述与状态。界面来自调用链追溯，用途来自具体渲染方法。"""
    screens = e.get('screens', [])
    # 用途：取具体渲染方法的中文标签（过滤掉纯模块引用）
    purposes = []
    # 这些是工具方法而非真实用途，过滤掉
    SKIP_PURPOSE = {'(module)', '_drawFit', '_fitText', 'drawArtLayer'}
    for r in e['refs']:
        f = r['func']
        if f in SKIP_PURPOSE:
            continue
        lab = FUNC_LABELS.get(f, f)
        if lab not in purposes:
            purposes.append(lab)
        if len(purposes) >= 2:
            break

    if screens:
        # 界面去重并按数量截断：≤4 全列，>4 列前4 + "等N个界面"
        shown = screens[:4]
        screen_txt = '、'.join(shown)
        if len(screens) > 4:
            screen_txt += f' 等{len(screens)}个界面'
        detail = f'（{"、".join(purposes)}）' if purposes else ''
        return screen_txt + detail, '✅ 代码调用'

    # 无界面解析：装饰组兜底
    if e['binds']:
        return '、'.join(BIND_LABELS.get(b, b) for b in e['binds']), '🟡 仅装饰层登记'
    if e['screenBg'] or e['resultBg']:
        return '界面背景切换', '✅ 代码调用'
    return '清单登记，源码未引用', '⚪ 零引用'


def spec(e):
    s = f"{e['w']}×{e['h']} {e['fmt']}"
    if e.get('is9'):
        s += ' ·九宫格'
    if e.get('quality'):
        s += f" ·{e['quality']}"
    return s


def esc(s):
    return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def main():
    entries = json.loads(SCAN.read_text(encoding='utf-8'))['entries']
    by_cat = OrderedDict((k, []) for k in CAT_LABELS)
    for e in entries:
        by_cat.setdefault(e['cat'], []).append(e)
        for v in by_cat.values():
            pass
    for cat in by_cat:
        by_cat[cat] = sorted(by_cat[cat], key=lambda e: e['code'])
    zero = [e for e in entries if usage(e)[1] == '⚪ 零引用']
    binds = [e for e in entries if usage(e)[1] == '🟡 仅装饰层登记']

    audio_cfg = json.loads((ROOT / 'config/audio.json').read_text(encoding='utf-8'))
    audio_rows = []
    for sid, cfg in audio_cfg['sfx'].items():
        audio_rows.append((sid, cfg['url'], cfg.get('_doc', ''), cfg.get('volume', 1)))
    audio_rows.append(('bgm', audio_cfg['bgm']['url'], audio_cfg['bgm'].get('_doc', ''), ''))

    # ---------- Markdown ----------
    md = []
    md.append('# 全量素材使用清单 · 2026-12-01\n')
    md.append('> 素材总数 **345**：清单登记贴图 325 + 音频 18 + 工程文件 2（含分包入口桩与清单本身）。\n')
    md.append('> 数据来源：`assets/PLACEHOLDER-MANIFEST.csv`、`src/system/ArtManifest.js`、源码引用扫描、'
              '`config/audio.json`。状态由 `tools/scan-asset-usage.py` 自动判定，非人工估计。\n')
    md.append('\n## 使用位置口径\n')
    md.append('| 状态 | 含义 |\n| --- | --- |\n')
    md.append('| ✅ 已定位界面 | 已把素材追溯到具体界面（可跨多个界面），括号内是具体用途 |\n')
    md.append('| ⚪ 零引用 | 清单有条目，但源码中找不到任何使用点；多为已被程序化绘制取代的旧素材 |\n')
    md.append('\n> **注意**：「已定位界面」指源码里存在真实调用链，不等于该图片一定在屏幕上可见。'
              '界面若在 `SHELL_SCREENS` 内会跳过装饰层，`ui/*`、`effects/*`、`units/*` 前缀在装饰层默认被拦截；'
              '部分控件已由程序化绘制替代，图片仅作为兜底。要确认实际可见性需实机探针。\n')
    stats = Counter(usage(e)[1] for e in entries)
    md.append(f"\n**贴图统计**：✅ 已定位界面 {stats['✅ 代码调用']} · "
              f"⚪ 零引用 {stats['⚪ 零引用']}\n")

    idx = 1
    for cat, label in CAT_LABELS.items():
        items = by_cat.get(cat, [])
        if not items:
            continue
        md.append(f'\n## {idx}. {label}（{len(items)}）\n')
        idx += 1
        md.append('| 编号 | 素材文件 | 规格 | 使用位置 | 状态 |\n| --- | --- | --- | --- | --- |\n')
        for e in items:
            where, status = usage(e)
            md.append(f"| {e['code']} | `{e['path']}` | {spec(e)} | {where} | {status} |\n")

    md.append(f'\n## {idx}. 音频 audio/（{len(audio_rows)}）\n')
    idx += 1
    md.append('| 音效 ID | 文件 | 触发时机 | 音量 |\n| --- | --- | --- | --- |\n')
    for sid, path, doc, vol in audio_rows:
        md.append(f'| `{sid}` | `{path}` | {doc} | {vol} |\n')

    md.append(f'\n## {idx}. 工程文件（2）\n')
    idx += 1
    md.append('| 文件 | 说明 |\n| --- | --- |\n')
    md.append('| `assets/game.js` | 微信 `art` 分包根入口桩（空文件），满足分包规则；不参与渲染 |\n')
    md.append('| `assets/PLACEHOLDER-MANIFEST.csv` | 素材清单源文件，`ArtManifest.js` 由此生成 |\n')

    md.append('\n## 附：零引用素材明细\n')
    md.append('以下素材仍在清单与文件系统中，但源码无调用点。若确认不再使用，可另起一轮清理：\n\n')
    md.append('| 编号 | 素材文件 | 名称 |\n| --- | --- | --- |\n')
    for e in zero:
        md.append(f"| {e['code']} | `{e['path']}` | {e['label']} |\n")

    OUT_MD.write_text(''.join(md), encoding='utf-8')

    # ---------- HTML ----------
    html_rows = []
    for cat, label in CAT_LABELS.items():
        items = by_cat.get(cat, [])
        if not items:
            continue
        html_rows.append(f'<h2 id="cat-{cat}">{esc(label)} <small>{len(items)} 项</small></h2>')
        html_rows.append('<table><thead><tr><th>编号</th><th>素材文件</th><th>规格</th><th>使用位置</th><th>状态</th></tr></thead><tbody>')
        for e in items:
            where, status = usage(e)
            cls = 'ok' if status.startswith('✅') else ('warn' if status.startswith('🟡') else 'zero')
            html_rows.append(
                f'<tr class="{cls}" data-k="{esc(e["code"] + " " + e["path"] + " " + e["label"] + " " + where)}">'
                f'<td>{esc(e["code"])}</td><td><code>{esc(e["path"])}</code></td>'
                f'<td>{esc(spec(e))}</td><td>{esc(where)}</td><td>{esc(status)}</td></tr>')
        html_rows.append('</tbody></table>')

    html_rows.append(f'<h2 id="cat-audio">音频 audio/ <small>{len(audio_rows)} 项</small></h2>')
    html_rows.append('<table><thead><tr><th>音效 ID</th><th>文件</th><th>触发时机</th><th>音量</th></tr></thead><tbody>')
    for sid, path, doc, vol in audio_rows:
        html_rows.append(f'<tr data-k="{esc(sid + " " + path + " " + doc)}"><td><code>{esc(sid)}</code></td>'
                         f'<td><code>{esc(path)}</code></td><td>{esc(doc)}</td><td>{esc(vol)}</td></tr>')
    html_rows.append('</tbody></table>')

    nav = ''.join(f'<a href="#cat-{c}">{esc(l)}</a>' for c, l in CAT_LABELS.items() if by_cat.get(c)) + '<a href="#cat-audio">音频</a>'
    html = f'''<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>全量素材使用清单 · 2026-12-01</title>
<style>
:root{{--bg:#f7f9fc;--card:#fff;--ink:#16304f;--sub:#4a6b8f;--line:#d8e4f0;--sky:#5bb8e8;--ok:#1a7f4b;--warn:#a86b12;--zero:#b33535}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 -apple-system,"Microsoft YaHei",sans-serif}}
header{{position:sticky;top:0;z-index:5;background:linear-gradient(135deg,#5bb8e8,#2b4a6f);color:#fff;padding:18px 24px}}
h1{{margin:0 0 6px;font-size:22px}}header p{{margin:2px 0;font-size:13px;opacity:.92}}
.bar{{position:sticky;top:96px;z-index:4;background:#fff;border-bottom:1px solid var(--line);padding:10px 24px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}}
.bar input{{flex:1;min-width:220px;padding:8px 12px;border:1px solid var(--line);border-radius:8px;font-size:14px}}
.bar a{{color:var(--sub);text-decoration:none;font-size:12px;padding:3px 8px;border:1px solid var(--line);border-radius:6px}}
main{{max-width:1280px;margin:0 auto;padding:20px 24px 80px}}
h2{{font-size:18px;margin:28px 0 10px;padding-bottom:6px;border-bottom:2px solid var(--sky)}}h2 small{{font-weight:400;color:var(--sub);font-size:13px}}
table{{width:100%;border-collapse:collapse;background:var(--card);border-radius:10px;overflow:hidden;box-shadow:0 1px 4px rgba(20,60,100,.07)}}
th,td{{padding:8px 10px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}}
th{{background:#eaf4fb;color:var(--ink);font-weight:600;position:sticky;top:148px}}
td code{{font-size:12px;color:#2b4a6f;word-break:break-all}}
tr.ok td:last-child{{color:var(--ok);font-weight:600}}tr.warn td:last-child{{color:var(--warn);font-weight:600}}tr.zero td:last-child{{color:var(--zero);font-weight:600}}
tr:hover{{background:#f2f9ff}}.hide{{display:none}}
.note{{background:#fff;border-left:4px solid var(--sky);padding:12px 16px;border-radius:6px;margin:14px 0}}
</style></head><body>
<header><h1>全量素材使用清单 · 2026-12-01</h1>
<p>共 345 个文件：清单登记贴图 325 + 音频 18 + 工程文件 2</p>
<p>✅ 已定位界面 {stats['✅ 代码调用']} · ⚪ 零引用 {stats['⚪ 零引用']}</p></header>
<div class="bar"><input id="q" placeholder="搜索编号、文件名、名称、界面或使用位置…"><div>{nav}</div></div>
<main><div class="note">「使用位置」已追溯到具体界面，括号内是用途。✅ 表示源码存在真实调用链，不等于图片一定可见：界面若在 SHELL_SCREENS 内会跳过装饰层，ui/、effects/、units/ 前缀在装饰层默认被拦截，部分控件已由程序化绘制替代。⚪ 表示清单有条目但源码无引用。</div>
{''.join(html_rows)}</main>
<script>
const q=document.getElementById('q');
q.addEventListener('input',()=>{{
  const s=q.value.trim().toLowerCase();
  document.querySelectorAll('tbody tr').forEach(tr=>{{
    tr.classList.toggle('hide', !!s && !tr.dataset.k.toLowerCase().includes(s));
  }});
}});
</script></body></html>'''
    OUT_HTML.write_text(html, encoding='utf-8')
    print(f'[catalog] {len(entries)} 贴图 + {len(audio_rows)} 音频 -> {OUT_MD.name} / {OUT_HTML.name}')
    print(f'[catalog] ✅{stats["✅ 代码调用"]} 🟡{stats["🟡 仅装饰层登记"]} ⚪{stats["⚪ 零引用"]}')


if __name__ == '__main__':
    main()
