#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""扫描全量素材在源码中的真实引用点，并把渲染方法向上追溯到具体界面。

数据源：
  - src/system/ArtManifest.js：ART_ENTRIES / ART_HOOKS / ART_PREFIXES / SCREEN_BG / RESULT_BG
  - src/**/*.js：字面量 key、ART_HOOKS.*、ART_PREFIXES.* 引用
  - src/system/ArtLayer.js：BIND_* 装饰组归属
  - src/system/RenderSystem.js：方法调用图（方法 → 调用它的界面方法）

输出：.workbuddy/artifacts/asset-usage-scan.json
用法：python3 tools/scan-asset-usage.py
"""
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_JS = ROOT / 'src/system/ArtManifest.js'
OUT = ROOT / '.workbuddy/artifacts/asset-usage-scan.json'

FUNC_RE = re.compile(r'^\s{2}(?:static\s+)?(?:async\s+)?(?:function\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{')
KEYWORDS = {'if', 'for', 'while', 'switch', 'catch', 'return', 'constructor', 'get', 'set'}

# 界面方法 → 中文界面名（渲染入口与子面板）
SCREEN_METHODS = {
    'drawLobby': '大厅', '_drawLobbySettingButton': '大厅·设置入口',
    'drawShop': '商店', '_goodsCard': '商店·商品卡',
    'drawQuest': '任务', '_drawQuestItem': '任务·条目', '_drawClaimAllButton': '任务·一键领取',
    'drawAchievement': '成就',
    'drawBattlePass': '通行证', '_drawRewardCell': '通行证·奖励格',
    'drawLeaderboard': '排行榜',
    'drawGacha': '招募', '_drawRecruitPanel': '招募面板', '_drawSummonCircle': '招募·召唤法阵',
    '_drawGachaResult': '招募结果',
    'drawDeploySelect': '布阵', '_drawSynergyDetailPanel': '布阵·羁绊详情',
    '_drawBuildingDetailPanel': '布阵·建筑详情', '_drawUnitDetailPanel': '布阵·兵种详情',
    'drawTechPanel': '科技树', '_nodeCard': '科技树·节点',
    'drawGameOver': '结算',
    'drawHUD': '战斗HUD', 'drawMarchGroups': '战斗·行军队伍', 'drawEffects': '战斗·特效',
    'drawMap': '战斗棋盘', 'drawFlippedTile': '战斗棋盘·已翻开格',
    'drawFlippingTile': '战斗棋盘·翻转动画', 'drawHiddenTile': '战斗棋盘·未翻格',
    'drawAdjacentTile': '战斗棋盘·可翻格', 'drawObstacleTile': '战斗棋盘·障碍格',
    '_drawBrickCell': '战斗棋盘·砖块底',
    'drawToast': 'Toast提示条', 'drawMatchOverlay': '匹配弹窗',
    '_drawSettingsOverlay': '设置弹窗', '_drawAccountOverlay': '账号弹窗',
    '_drawTutorialOverlay': '新手引导', '_drawComplianceOverlay': '健康忠告弹窗',
    '_modalShell': '通用弹窗', '_modalToggleRow': '通用弹窗·开关行',
    '_emptyState': '通用空态', '_drawBackButton': '通用返回按钮',
    '_drawResourceBar': '全局资源栏', '_drawCurrencyRun': '全局货币图标行',
    '_drawBackdrop': '全局背景', '_screenBg': '全局背景',
}

# screen key → 中文界面名（SCREEN_BG / RESULT_BG 用的是 screenState 原始值）
SCREEN_KEY_NAMES = {
    'lobby': '大厅', 'deploy_select': '布阵', 'tech_panel': '科技树', 'shop': '商店',
    'quest': '任务', 'achievement': '成就', 'battle_pass': '通行证', 'gacha': '招募',
    'leaderboard': '排行榜', 'playing': '战斗', 'result': '结算',
    'won': '胜利结算', 'lost': '失败结算',
}

# BIND_* 装饰组 → 中文界面名（给只有 (module) 引用的装饰项兜底）
BIND_SCREEN_NAMES = {
    'BIND_ACCOUNT': '账号弹窗', 'BIND_ACHIEVEMENT': '成就', 'BIND_APP': '应用级',
    'BIND_BATTLE_PASS': '通行证', 'BIND_BG': '界面背景', 'BIND_DEPLOY_SELECT': '布阵',
    'BIND_GACHA': '招募', 'BIND_LEADERBOARD': '排行榜', 'BIND_LOBBY': '大厅',
    'BIND_PLAYING': '战斗', 'BIND_PLAYING_BG': '战斗背景', 'BIND_QUEST': '任务',
    'BIND_RESULT': '结算', 'BIND_SHOP': '商店', 'BIND_TECH_PANEL': '科技树',
}

# 这些是最底层绘制原语，不再向上传播（否则所有素材都变成"全局"）
TERMINAL_METHODS = {
    '_art', '_artHex', '_artIcon', '_artBadge', '_fitText', '_drawCard', '_drawRaisedCard',
    '_drawTextPillBg', '_drawTileOwnerTint', '_drawPressed', '_drawBuildingGroundShadow',
    '_drawRankCastleShadow', '_drawRankCastleFusion', '_drawBuildingSilhouette',
    '_drawSpawnRing', '_drawUnitDeathGhosts', '_drawHPBar', 'drawUnitHPBar', 'drawProgressBar',
    'drawHexShape', 'renderScreen', '_renderScreenInner', 'matchOverlayLayout',
}


def parse_block(src: str, name: str):
    m = re.search(r'export const ' + name + r'\s*=\s*(\[.*?\]|\{.*?\});', src, re.S)
    return json.loads(m.group(1)) if m else None


def method_at(content: str, lines: list, pos: int) -> str:
    line_no = content.count('\n', 0, pos)
    for i in range(line_no, -1, -1):
        line = lines[i]
        if re.match(r'^(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*=', line):
            return '(module)'
        m = FUNC_RE.match(line)
        if m and m.group(1) not in KEYWORDS:
            return m.group(1)
    return '(module)'


def build_call_graph(rs_src: str):
    """构建 方法 -> 直接调用者方法 的图。"""
    lines = rs_src.split('\n')
    method_names = set(re.findall(r'^\s{2}(?:static\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{', rs_src, re.M))
    callers = defaultdict(set)
    for callee in method_names:
        pat = re.compile(r'(?:this\.)?' + re.escape(callee) + r'\s*\(')
        for m in pat.finditer(rs_src):
            ln = content_line = rs_src.count('\n', 0, m.start())
            if re.match(r'^\s{2}' + re.escape(callee) + r'\s*\(', lines[ln]):
                continue  # 定义本身
            caller = method_at(rs_src, lines, m.start())
            if caller != '(module)' and caller != callee:
                callers[callee].add(caller)
    return callers


def resolve_screens(methods, callers, depth=0):
    """把一组方法解析为界面名集合：直接命中界面方法，否则沿调用者向上找。"""
    result = set()
    for m in methods:
        if m in SCREEN_METHODS:
            result.add(SCREEN_METHODS[m])
        elif m in TERMINAL_METHODS or m == '(module)':
            continue
        elif depth < 3:
            ups = callers.get(m, set())
            if ups:
                result |= resolve_screens(ups, callers, depth + 1)
    return result


def main():
    src = MANIFEST_JS.read_text(encoding='utf-8')
    entries = parse_block(src, 'ART_ENTRIES')
    hooks = parse_block(src, 'ART_HOOKS')
    prefixes = parse_block(src, 'ART_PREFIXES')
    screen_bg = parse_block(src, 'SCREEN_BG')
    result_bg = parse_block(src, 'RESULT_BG')

    hook_by_key = {v: k for k, v in hooks.items()}
    prefix_items = sorted(prefixes.items(), key=lambda kv: -len(kv[1]))

    js_files = sorted((ROOT / 'src').rglob('*.js'))
    js_contents = {str(p.relative_to(ROOT)).replace('\\', '/'): p.read_text(encoding='utf-8') for p in js_files}

    layer = js_contents.get('src/system/ArtLayer.js', '')
    bind_by_key = {}
    for m in re.finditer(r'const (BIND_[A-Z_]+)\s*=\s*\[(.*?)\];', layer, re.S):
        group = m.group(1)
        for km in re.finditer(r"'([^']+)'", m.group(2)):
            bind_by_key.setdefault(km.group(1), []).append(group)

    callers = build_call_graph(js_contents['src/system/RenderSystem.js'])

    out_entries = []
    for e in entries:
        key = e['key']
        refs = []
        literal = re.compile(r"['\"]" + re.escape(key) + r"['\"]")
        for rel, content in js_contents.items():
            if rel == 'src/system/ArtManifest.js':
                continue
            for m in literal.finditer(content):
                refs.append({'file': rel, 'line': content.count('\n', 0, m.start()) + 1,
                             'func': method_at(content, content.split('\n'), m.start()), 'kind': 'literal'})
        hook = hook_by_key.get(key)
        if hook:
            hm = re.compile(r'ART_HOOKS\.' + re.escape(hook) + r'\b')
            for rel, content in js_contents.items():
                for m in hm.finditer(content):
                    refs.append({'file': rel, 'line': content.count('\n', 0, m.start()) + 1,
                                 'func': method_at(content, content.split('\n'), m.start()), 'kind': 'hook:' + hook})
        prefix = None
        for pname, pval in prefix_items:
            if key.startswith(pval):
                prefix = pname
                break
        # 动态选择器专属 key：这些由 pick_* 函数按状态拼接，不走 ART_PREFIXES 前缀通道，
        # 跳过前缀引用以免误归到别的界面（如 unit_walk_* 被 ART_PREFIXES.unit 误命中）。
        DYNAMIC_PREFIXES = ('effects/quality_glow_q', 'units/unit_walk_', 'ui/bp_cell_',
                            'ui/tech_node_', 'ui/tech_line', 'ui/shop_card_', 'ui/tutorial_dots')
        if prefix and not key.startswith(DYNAMIC_PREFIXES):
            pm = re.compile(r'ART_PREFIXES\.' + re.escape(prefix) + r'\b')
            for rel, content in js_contents.items():
                for m in pm.finditer(content):
                    refs.append({'file': rel, 'line': content.count('\n', 0, m.start()) + 1,
                                 'func': method_at(content, content.split('\n'), m.start()), 'kind': 'prefix:' + prefix})
        seen, uniq = set(), []
        for r in refs:
            sig = (r['file'], r['line'], r['kind'])
            if sig not in seen:
                seen.add(sig)
                uniq.append(r)

        # 界面解析：优先调用链，其次背景映射与装饰组归属兜底
        screens = resolve_screens({r['func'] for r in uniq}, callers)
        bg_screens = [SCREEN_KEY_NAMES.get(k, k) for k in (screen_bg or {}) if screen_bg[k] == key]
        bg_screens += [SCREEN_KEY_NAMES.get(k, k) for k in (result_bg or {}) if result_bg[k] == key]
        screens.update(bg_screens)
        # 动态选择器拼接的 key（如 pick_qualityGlow 生成 effects/quality_glow_qN），
        # 扫描器抓不到字面量，按已知选择器的真实调用界面补。
        DYNAMIC_SELECTOR_SCREENS = {
            'effects/quality_glow_q': '战斗·行军队伍',   # pick_qualityGlow → drawMarchGroups
            'units/unit_walk_': '战斗棋盘·单位行走帧',   # pick_walkFrame
            'ui/bp_cell_': '通行证·奖励格',              # pick_rewardCell
            'ui/tech_node_': '科技树·节点',              # pick_techNode
            'ui/tech_line': '科技树·连线',               # pick_techLine
            'ui/shop_card_': '商店·商品卡',              # pick_shopCard
            'ui/tutorial_dots': '新手引导·步骤点',       # pick_tutorialDots
        }
        for dyn_key, dyn_screen in DYNAMIC_SELECTOR_SCREENS.items():
            if key.startswith(dyn_key) and not screens:
                screens.add(dyn_screen)

        # 只有 (module) 引用（白名单/装饰登记）的项，用 BIND 组名补界面
        if not screens:
            for b in bind_by_key.get(key, []):
                if b in BIND_SCREEN_NAMES:
                    screens.add(BIND_SCREEN_NAMES[b])
        # 通用控件钩子（btn/panel/card/tab/bar/badge/fade 等）：被多个界面经 ART_HOOKS 直接取用
        GENERIC_HOOKS = {'backButton', 'backPressed', 'panel', 'card', 'cardEmpty', 'slotEmpty',
                         'slotDrag', 'btnNormal', 'btnPressed', 'btnDisabled', 'btnSelected',
                         'barTrack', 'barFill', 'hexEmpty', 'river', 'ruin', 'medalGold',
                         'settingNotify', 'firework', 'tutorialHalo', 'backPressed'}
        if not screens and hook in GENERIC_HOOKS:
            screens.add('多界面通用控件')
        # _artPanel/_artButton 等未直连的通用控件钩子，按 key 前缀兜底
        if not screens and key.startswith(('ui/btn_', 'ui/tab_', 'ui/bar_', 'ui/card',
                                           'ui/slot_', 'ui/panel', 'ui/badge', 'ui/fade_',
                                           'ui/list_item', 'ui/avatar_frame', 'ui/loading_tip')):
            screens.add('多界面通用控件')
        out_entries.append({
            **e,
            'hook': hook, 'prefix': prefix,
            'binds': bind_by_key.get(key, []),
            'screenBg': [k for k, v in (screen_bg or {}).items() if v == key],
            'resultBg': [k for k, v in (result_bg or {}).items() if v == key],
            'screens': sorted(screens),
            'refs': uniq,
        })

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({'entries': out_entries}, ensure_ascii=False, indent=2), encoding='utf-8')

    resolved = sum(1 for e in out_entries if e['screens'])
    print(f'[scan] {len(out_entries)} entries -> {OUT}')
    print(f'[scan] 已解析到界面: {resolved} / {len(out_entries)}')
    print(f'[scan] 未解析到界面: {len(out_entries) - resolved}')
    for e in out_entries:
        if not e['screens']:
            continue
    print('[scan] 界面分布:', dict(sorted(
        __import__('collections').Counter(s for e in out_entries for s in e['screens']).items())))


if __name__ == '__main__':
    main()
