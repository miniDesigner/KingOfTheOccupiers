#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the code <-> Ardot bridge for KingOfTheOccupiers.

Reads:
  - src/system/ArtManifest.js  (authoritative art key/path/size index)
  - src/system/ArtLayer.js     (screen decoration bindings and picker expansions)
  - src/system/RenderSystem.js (screen draw methods and art calls)
  - src/game/Game.js           (loading / matchmaking overlay art calls)
  - config/*.json              (dynamic content counts)
  - .playwright-cli/artcap/_read_*.jsonl (Ardot node trees)
  - .playwright-cli/artcap/_path2sha.json (asset path -> Ardot imageHash)

Writes:
  - tools/ardot-bridge/ardot_code_bridge.json
  - tools/ardot-bridge/bridge-summary.json
"""

import json
import os
import re
from collections import defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CAP = ROOT / ".playwright-cli" / "artcap"
OUT = ROOT / "tools" / "ardot-bridge"

ART_MANIFEST = ROOT / "src" / "system" / "ArtManifest.js"
ART_LAYER = ROOT / "src" / "system" / "ArtLayer.js"
RENDER_SYSTEM = ROOT / "src" / "system" / "RenderSystem.js"
GAME_JS = ROOT / "src" / "game" / "Game.js"

FILE_URL = "https://ardot.tencent.com/file/758255462702954"
FILE_ID = "758255462702954"
LOGICAL_W, LOGICAL_H = 430, 932
DPR_SCALE = 3
DPR_W, DPR_H = LOGICAL_W * DPR_SCALE, LOGICAL_H * DPR_SCALE

KEY_RE = re.compile(r"(?<![\w/])((?:assets|bg|buildings|tiles|effects|icons|ui|units)/[A-Za-z0-9_.\-]+)")
CHINESE_RE = re.compile(r"['\"]([^'\"]*[\u4e00-\u9fff][^'\"]*)['\"]")

EXTRA_HASH_PATH = {
    "04601e2e46a5af6679b9490a36247cdf301451a5": "ui/loading_tip.9.png",
    "257e79bc657bccc166504123117b9d5d9303de02": "ui/age_rating_8plus.png",
    "7006b3d39c8125d2dbeea2c4b918067856b4e347": "bg/loading_art.jpg",
    "8d77f9aa1c13392e4a4a0341c8601da08145e447": "bg/result_win.jpg",
    "afe3e7cd76e206103e1e49a956aa7d7ebadbe23d": "bg/battle_bg.jpg",
    "d5d21ff3278742a60094608d00a36833c7d97177": "bg/result_lose.jpg",
}

ICON_FAM_PREFIX = {
    "lobby": "icons/lobby_",
    "hud": "icons/hud_",
    "state": "icons/state_",
    "quest": "icons/quest_",
    "setting": "icons/setting_",
    "account": "icons/account_",
    "achieve": "icons/achieve_",
    "medal": "icons/medal_",
    "tutorial": "icons/tutorial_",
}

SCREEN_DEFS = [
    {"key": "lobby", "name": "01 大厅 lobby", "pageId": "14:1", "rootId": "8:348", "state": "lobby",
     "bg": "bg/lobby_bg", "methods": ["drawLobby", "_drawResourceBar", "_drawLobbyNav", "_drawTutorialOverlay"]},
    {"key": "deploy_select", "name": "02 布阵 deploy_select", "pageId": "14:2", "rootId": "8:349", "state": "deploy_select",
     "bg": "bg/lobby_bg", "methods": ["drawDeploySelect", "_drawResourceBar", "_drawLobbyNav", "_drawTutorialOverlay"]},
    {"key": "tech_panel", "name": "03 科技 tech_panel", "pageId": "14:3", "rootId": "8:350", "state": "tech_panel",
     "bg": "bg/lobby_bg", "methods": ["drawTechPanel", "_drawResourceBar", "_drawLobbyNav"]},
    {"key": "shop", "name": "04 商店 shop", "pageId": "14:4", "rootId": "8:351", "state": "shop",
     "bg": "bg/lobby_bg", "methods": ["drawShop", "_drawResourceBar", "_drawLobbyNav"]},
    {"key": "quest", "name": "05 任务 quest", "pageId": "14:5", "rootId": "8:352", "state": "quest",
     "bg": "bg/lobby_bg", "methods": ["drawQuest", "_drawResourceBar", "_drawBackButton"]},
    {"key": "achievement", "name": "06 成就 achievement", "pageId": "14:6", "rootId": "8:353", "state": "achievement",
     "bg": "bg/lobby_bg", "methods": ["drawAchievement", "_drawResourceBar", "_drawBackButton"]},
    {"key": "battle_pass", "name": "07 通行证 battle_pass", "pageId": "14:7", "rootId": "8:354", "state": "battle_pass",
     "bg": "bg/lobby_bg", "methods": ["drawBattlePass", "_drawResourceBar", "_drawBackButton"]},
    {"key": "gacha", "name": "08 招募 gacha", "pageId": "14:8", "rootId": "8:355", "state": "gacha",
     "bg": "bg/lobby_bg", "methods": ["drawGacha", "_drawResourceBar", "_drawLobbyNav"]},
    {"key": "leaderboard", "name": "09 排行榜 leaderboard", "pageId": "14:9", "rootId": "8:356", "state": "leaderboard",
     "bg": "bg/lobby_bg", "methods": ["drawLeaderboard", "_drawResourceBar", "_drawBackButton"]},
    {"key": "loading", "name": "10 加载 loading", "pageId": "14:1564", "rootId": "14:1575", "state": "boot/loading",
     "bg": "bg/loading_art", "methods": ["renderLoadingScreen"], "file": "game"},
    {"key": "playing", "name": "11 对战 playing", "pageId": "14:1565", "rootId": "14:1587", "state": "playing",
     "bg": "bg/battle_bg", "methods": ["drawMap", "drawHUD", "drawMarchGroups", "drawEffects", "_drawBackdrop", "_drawTutorialOverlay"]},
    {"key": "game_over_win", "name": "12 结算胜利 game_over_win", "pageId": "14:1566", "rootId": "14:1615", "state": "playing/won",
     "bg": "bg/result_win", "methods": ["drawGameOver", "_drawResourceBar"]},
    {"key": "game_over_lose", "name": "13 结算失败 game_over_lose", "pageId": "14:1567", "rootId": "14:1628", "state": "playing/lost",
     "bg": "bg/result_lose", "methods": ["drawGameOver", "_drawResourceBar"]},
    {"key": "matchmaking", "name": "14 匹配中 matchmaking", "pageId": "14:1568", "rootId": "14:1638", "state": "playing overlay",
     "bg": "bg/match_panel", "methods": ["_drawMatchOverlay"], "file": "game"},
    {"key": "compliance_block", "name": "15 未成年人拦截 compliance_block", "pageId": "14:1569", "rootId": "14:1649", "state": "compliance.blocked",
     "bg": None, "methods": ["_drawComplianceOverlay"]},
    {"key": "announce", "name": "16 公告 announce", "pageId": "14:1570", "rootId": "14:1664", "state": "announceOpen",
     "bg": "bg/panel_bg", "methods": ["_drawAnnounceOverlay"]},
    {"key": "mail", "name": "17 邮箱 mail", "pageId": "14:1571", "rootId": "14:1683", "state": "mailOpen",
     "bg": "bg/panel_bg", "methods": ["_drawMailOverlay"]},
    {"key": "account", "name": "18 账号 account", "pageId": "14:1572", "rootId": "14:1709", "state": "accountOpen",
     "bg": "bg/panel_bg", "methods": ["_drawAccountOverlay"]},
    {"key": "tutorial", "name": "19 新手引导 tutorial", "pageId": "14:1573", "rootId": "14:1724", "state": "tutorial overlay",
     "bg": None, "methods": ["_drawTutorialOverlay"]},
    {"key": "boot_error", "name": "20 启动失败 boot_error", "pageId": "14:1574", "rootId": "14:1736", "state": "design-only / not found in current render switch",
     "bg": None, "methods": []},
]

MODAL_ROOTS = {
    "lobby": "14:462",
    "deploy_select": "14:10",
    "tech_panel": "14:544",
    "shop": "14:681",
    "quest": "14:752",
    "achievement": "14:885",
    "battle_pass": "14:1023",
    "gacha": "14:1174",
    "leaderboard": "14:1275",
}


def read_text(path):
    return Path(path).read_text(encoding="utf-8")


def extract_bracket_block(text, marker):
    start = text.find(marker)
    if start < 0:
        return ""
    open_i = text.find("[", start)
    if open_i < 0:
        return ""
    depth = 0
    in_str = False
    esc = False
    for i in range(open_i, len(text)):
        ch = text[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
            if depth == 0:
                return text[open_i:i + 1]
    return ""


def parse_art_entries(text):
    block = extract_bracket_block(text, "export const ART_ENTRIES")
    entries = []
    for obj in re.findall(r"\{\s*\"key\":[\s\S]*?\n\s*\}", block):
        def field(name, default=""):
            m = re.search(r'"%s"\s*:\s*"([^"]*)"' % re.escape(name), obj)
            return m.group(1) if m else default
        def num(name, default=0):
            m = re.search(r'"%s"\s*:\s*(-?\d+(?:\.\d+)?)' % re.escape(name), obj)
            return float(m.group(1)) if m else default
        def boolean(name, default=False):
            m = re.search(r'"%s"\s*:\s*(true|false)' % re.escape(name), obj)
            return m.group(1) == "true" if m else default
        key = field("key")
        if key:
            entries.append({
                "key": key,
                "code": field("code"),
                "path": field("path") or key,
                "label": field("label"),
                "cat": field("cat"),
                "w": int(num("w")),
                "h": int(num("h")),
                "fmt": field("fmt"),
                "is9": boolean("is9"),
                "slice": int(num("slice")),
                "quality": field("quality"),
                "source": field("source"),
                "note": field("note"),
            })
    return entries


def parse_const_object(text, name):
    m = re.search(r'export const %s\s*=\s*(\{[\s\S]*?\});' % re.escape(name), text)
    if m:
        raw = m.group(1)
        raw = raw.replace("true", "true").replace("false", "false")
        try:
            return json.loads(raw)
        except Exception:
            pairs = dict(re.findall(r'"([^"]+)"\s*:\s*"([^"]+)"', raw))
            return pairs
    m = re.search(r'export const %s\s*=\s*"([^"]+)";' % re.escape(name), text)
    return m.group(1) if m else None


def parse_bindings(layer_text):
    arrays = {}
    for m in re.finditer(r'const\s+(BIND_[A-Z0-9_]+)\s*=\s*\[([\s\S]*?)\];', layer_text):
        arrays[m.group(1)] = sorted(set(normalize_key(k) for k in KEY_RE.findall(m.group(2))))

    screen_map = {}
    map_match = re.search(r'export const SCREEN_BINDINGS\s*=\s*\{([\s\S]*?)\};', layer_text)
    if map_match:
        block = map_match.group(1)
        pairs = re.findall(r"['\"]([^'\"]+)['\"]\s*:\s*(BIND_[A-Z0-9_]+)", block)
        for screen, expr in pairs:
            screen_map[screen] = arrays.get(expr, [])
    return arrays, screen_map


def parse_pickers(layer_text):
    pickers = {}
    for m in re.finditer(r'export function (pick_[A-Za-z0-9_]+)\([^)]*\)\s*\{([\s\S]*?)\n\}', layer_text):
        keys = sorted(set(normalize_key(k) for k in KEY_RE.findall(m.group(2))))
        if keys:
            pickers[m.group(1)] = keys
    return pickers


def parse_methods(text):
    pattern = re.compile(r'(?m)^  (?:(?:static|async)\s+)*(?:get\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{')
    matches = list(pattern.finditer(text))
    out = {}
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        out[m.group(1)] = text[m.start():end]
    return out


def normalize_key(key):
    key = str(key).rstrip(".")
    for ext in (".9.png", ".png", ".jpg", ".jpeg"):
        if key.endswith(ext):
            key = key[:-len(ext)]
            break
    return key


def resolve_body(body, hooks, prefixes, art_keys):
    resolved = body
    for name, key in hooks.items():
        resolved = resolved.replace("ART_HOOKS." + name, '"%s"' % key)
    for name, prefix in prefixes.items():
        pat = re.compile(r"ART_PREFIXES\.%s\s*\+\s*['\"]([^'\"]+)['\"]" % re.escape(name))
        resolved = pat.sub(lambda mm: '"%s%s"' % (prefix, mm.group(1)), resolved)
    return resolved


def keys_from_body(body, hooks, prefixes, art_keys, pickers):
    resolved = resolve_body(body, hooks, prefixes, art_keys)
    keys = set()
    for raw in KEY_RE.findall(resolved):
        key = normalize_key(raw)
        if key in art_keys:
            keys.add(key)
    for fam, name in re.findall(r"iconKey\(\s*['\"]([A-Za-z]+)['\"]\s*,\s*['\"]([A-Za-z0-9_]+)['\"]", resolved):
        key = ICON_FAM_PREFIX.get(fam, "") + name
        if key in art_keys:
            keys.add(key)
    for pname, prefix in prefixes.items():
        if re.search(r"ART_PREFIXES\.%s\b" % re.escape(pname), resolved):
            for key in art_keys:
                if key.startswith(prefix):
                    keys.add(key)
    for pname, picked in pickers.items():
        if re.search(r"\b%s\s*\(" % re.escape(pname), resolved):
            keys.update(k for k in picked if k in art_keys)
    texts = set()
    for text in CHINESE_RE.findall(body):
        text = text.strip()
        if text and len(text) < 120:
            texts.add(text)
    return sorted(keys), sorted(texts)


def expand_methods(entry_names, method_bodies, max_depth=4):
    seen = set()
    queue = list(entry_names)
    depth_map = {name: 0 for name in entry_names}
    while queue:
        name = queue.pop(0)
        if name in seen or name not in method_bodies:
            continue
        seen.add(name)
        d = depth_map.get(name, 0)
        if d >= max_depth:
            continue
        body = method_bodies[name]
        for called in re.findall(r"\bthis\.([A-Za-z_$][\w$]*)\s*\(", body):
            if called in method_bodies and called not in seen:
                depth_map[called] = d + 1
                queue.append(called)
    return [n for n in seen if n in method_bodies]


def collect_global_refs(root):
    refs = defaultdict(list)
    files = []
    for p in (root / "src").rglob("*.js"):
        files.append(p)
    for p in (root / "config").glob("*"):
        if p.suffix in (".js", ".json"):
            files.append(p)
    for p in files:
        try:
            lines = read_text(p).splitlines()
        except Exception:
            continue
        rel = str(p.relative_to(root)).replace("\\", "/")
        for i, line in enumerate(lines, 1):
            for raw in KEY_RE.findall(line):
                key = normalize_key(raw)
                refs[key].append({"file": rel, "line": i, "text": line.strip()[:220]})
    return refs


def load_jsonl_nodes(cap):
    roots = []
    for name in ("_read_main9.jsonl", "_read_extra11.jsonl", "_read_modal9.jsonl"):
        path = cap / name
        if not path.exists():
            continue
        for line in read_text(path).splitlines():
            if not line.strip():
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            if "_meta" in obj or "id" not in obj:
                continue
            roots.append(obj)
    return roots


def flatten_ardot(root):
    records = []

    def walk(node, parent_id, parent_abs_x, parent_abs_y, depth):
        if not isinstance(node, dict):
            return
        nid = node.get("id")
        if not nid:
            return
        x = parent_abs_x + float(node.get("x") or 0)
        y = parent_abs_y + float(node.get("y") or 0)
        image_hash = None
        fill = None
        for f in node.get("fills") or []:
            if isinstance(f, dict) and f.get("type") == "IMAGE" and f.get("imageHash"):
                image_hash = f.get("imageHash")
                fill = f
                break
        records.append({
            "nodeId": nid,
            "parentId": parent_id,
            "depth": depth,
            "name": node.get("name") or "",
            "type": node.get("type") or "",
            "x": round(x, 2),
            "y": round(y, 2),
            "localX": round(float(node.get("x") or 0), 2),
            "localY": round(float(node.get("y") or 0), 2),
            "width": round(float(node.get("width") or 0), 2),
            "height": round(float(node.get("height") or 0), 2),
            "fontSize": node.get("fontSize"),
            "characters": node.get("characters"),
            "imageHash": image_hash,
            "imageScaleMode": fill.get("scaleMode") if fill else None,
            "cornerRadius": node.get("cornerRadius"),
        })
        for child in node.get("children") or []:
            walk(child, nid, x, y, depth + 1)

    walk(root, None, 0.0, 0.0, 0)
    return records


def config_counts(root):
    out = {}
    for name in ("shop.json", "quests.json", "battle-pass.json", "tech-tree.json", "achievements.json"):
        p = root / "config" / name
        if not p.exists():
            continue
        try:
            data = json.loads(read_text(p))
        except Exception:
            continue
        if isinstance(data, list):
            out[name] = len(data)
        elif isinstance(data, dict):
            out[name] = {k: (len(v) if isinstance(v, (list, dict)) else 1) for k, v in data.items() if not str(k).startswith("_")}
    return out


def main():
    manifest_text = read_text(ART_MANIFEST)
    layer_text = read_text(ART_LAYER)
    render_text = read_text(RENDER_SYSTEM)
    game_text = read_text(GAME_JS)

    art_entries = parse_art_entries(manifest_text)
    art_index = {e["key"]: e for e in art_entries}
    art_keys = set(art_index)

    hooks = parse_const_object(manifest_text, "ART_HOOKS") or {}
    prefixes = parse_const_object(manifest_text, "ART_PREFIXES") or {}
    screen_bg = parse_const_object(manifest_text, "SCREEN_BG") or {}
    result_bg = parse_const_object(manifest_text, "RESULT_BG") or {}
    loading_bg = parse_const_object(manifest_text, "LOADING_BG") or "bg/loading_art"
    loading_logo = parse_const_object(manifest_text, "LOADING_LOGO") or "bg/loading_logo"

    bind_arrays, layer_screen_map = parse_bindings(layer_text)
    pickers = parse_pickers(layer_text)

    render_methods = parse_methods(render_text)
    game_methods = parse_methods(game_text)

    hash_to_path = {}
    path2sha = json.loads(read_text(CAP / "_path2sha.json"))
    for path, sha in path2sha.items():
        hash_to_path[sha] = path
    for sha, path in EXTRA_HASH_PATH.items():
        hash_to_path[sha] = path

    path_to_key = {e["path"]: e["key"] for e in art_entries}

    all_refs = collect_global_refs(ROOT)
    counts = config_counts(ROOT)

    roots = load_jsonl_nodes(CAP)
    root_by_id = {r.get("id"): r for r in roots}
    flat_by_root = {r.get("id"): flatten_ardot(r) for r in roots}

    screens = {}
    asset_screens = defaultdict(set)
    all_ardot_hashes = set()

    for definition in SCREEN_DEFS:
        key = definition["key"]
        methods = definition.get("methods") or []
        method_source = game_methods if definition.get("file") == "game" else render_methods
        used_methods = expand_methods(methods, method_source)

        by_source = {}
        all_keys = set()
        all_texts = set()

        bg = definition.get("bg")
        if bg:
            by_source.setdefault("screenBackground", set()).add(bg)

        # Shared code channels.
        shared = ["_drawResourceBar", "_drawLobbyNav", "_drawBackButton", "_drawTutorialOverlay", "_drawBackdrop", "_screenBg"]
        for method_name in shared:
            if method_name in render_methods:
                keys, texts = keys_from_body(render_methods[method_name], hooks, prefixes, art_keys, pickers)
                if keys:
                    by_source.setdefault("RenderSystem." + method_name, set()).update(keys)
                all_texts.update(texts)

        layer_keys = layer_screen_map.get(key, [])
        if key == "matchmaking":
            layer_keys = []
        if layer_keys:
            by_source["ArtLayer." + key] = set(layer_keys)

        for method_name in used_methods:
            body = method_source[method_name]
            prefix = "Game." if definition.get("file") == "game" else "RenderSystem."
            keys, texts = keys_from_body(body, hooks, prefixes, art_keys, pickers)
            if keys:
                by_source.setdefault(prefix + method_name, set()).update(keys)
            all_texts.update(texts)

        # Explicit background aliases used by Game.
        if key == "loading":
            by_source.setdefault("Game.BOOT_LOADING_BG", set()).add("boot/loading")
            by_source.setdefault("AgeRating", set()).update(["ui/age_rating_8plus", "ui/loading_tip"])
            if loading_logo in art_keys:
                by_source.setdefault("LoadingLogo", set()).add(loading_logo)
        if key == "playing" and result_bg:
            by_source.setdefault("ResultBackground", set()).update(result_bg.values())
        if key == "matchmaking" and "bg/match_panel" in art_keys:
            by_source.setdefault("MatchPanel", set()).add("bg/match_panel")

        # Normalize, filter to manifest keys, and attach source references.
        for source, keys in list(by_source.items()):
            by_source[source] = sorted(k for k in keys if k in art_keys)
            all_keys.update(by_source[source])

        ardot_root = root_by_id.get(definition["rootId"])
        flat = flat_by_root.get(definition["rootId"], [])
        images = []
        texts = []
        hashes = set()
        absolute_parent_map = {r["nodeId"]: r["parentId"] for r in flat}
        for n in flat:
            if n["imageHash"]:
                hashes.add(n["imageHash"])
                all_ardot_hashes.add(n["imageHash"])
                path = hash_to_path.get(n["imageHash"])
                art_key = path_to_key.get(path) if path else None
                art_ref = art_index.get(art_key) if art_key else None
                source_size = [art_ref["w"], art_ref["h"]] if art_ref else None
                fullscreen = n["width"] >= DPR_W * 0.9 and n["height"] >= DPR_H * 0.9
                mode = "fullscreen_cover" if fullscreen else "original_pixels_1x"
                images.append({
                    "nodeId": n["nodeId"],
                    "name": n["name"],
                    "parentId": n["parentId"],
                    "x": n["x"],
                    "y": n["y"],
                    "width": n["width"],
                    "height": n["height"],
                    "logicalRect": [round(n["x"] / DPR_SCALE, 2), round(n["y"] / DPR_SCALE, 2),
                                    round(n["width"] / DPR_SCALE, 2), round(n["height"] / DPR_SCALE, 2)],
                    "imageHash": n["imageHash"],
                    "assetPath": path,
                    "artKey": art_key,
                    "sourceSize": source_size,
                    "sourceLogicalSize": [round(source_size[0] / DPR_SCALE, 2), round(source_size[1] / DPR_SCALE, 2)] if source_size else None,
                    "nodeScaleFromSource": [round(n["width"] / source_size[0], 4), round(n["height"] / source_size[1], 4)] if source_size and source_size[0] and source_size[1] else None,
                    "placementMode": mode,
                    "imageScaleMode": n["imageScaleMode"],
                })
                if art_key:
                    asset_screens[art_key].add(key)
            if n["characters"]:
                texts.append({
                    "nodeId": n["nodeId"],
                    "characters": n["characters"],
                    "fontSize": n["fontSize"],
                    "x": n["x"],
                    "y": n["y"],
                    "width": n["width"],
                    "height": n["height"],
                })

        code_keys = sorted(all_keys)
        ardot_keys = sorted(set(i["artKey"] for i in images if i["artKey"]))
        screens[key] = {
            "key": key,
            "name": definition["name"],
            "code": {
                "screenState": definition["state"],
                "entryMethods": methods,
                "resolvedMethods": used_methods,
                "backgroundKey": bg,
                "artKeys": code_keys,
                "artKeysBySource": by_source,
                "artKeyCount": len(code_keys),
                "textLiterals": sorted(all_texts),
                "configCounts": counts,
            },
            "ardot": {
                "fileId": FILE_ID,
                "pageId": definition["pageId"],
                "rootNodeId": definition["rootId"],
                "rootName": ardot_root.get("name") if ardot_root else "",
                "canvas": [int(ardot_root.get("width") or 0), int(ardot_root.get("height") or 0)] if ardot_root else [0, 0],
                "nodeCount": len(flat),
                "imageNodeCount": len(images),
                "textNodeCount": len(texts),
                "imageHashes": sorted(hashes),
                "images": images,
                "texts": texts,
            },
            "bridge": {
                "matchedArtKeys": sorted(set(code_keys) & set(ardot_keys)),
                "codeKeysMissingInArdot": sorted(set(code_keys) - set(ardot_keys)),
                "ardotKeysNotInCodeScan": sorted(set(ardot_keys) - set(code_keys)),
                "matchedKeyCount": len(set(code_keys) & set(ardot_keys)),
            },
        }

    # Full asset index with code references and Ardot placements.
    asset_index = {}
    for entry in art_entries:
        key = entry["key"]
        placements = []
        for s_key, screen in screens.items():
            for img in screen["ardot"]["images"]:
                if img["artKey"] == key:
                    placements.append({"screen": s_key, "nodeId": img["nodeId"], "imageHash": img["imageHash"],
                                       "rect": [img["x"], img["y"], img["width"], img["height"]],
                                       "placementMode": img["placementMode"]})
        asset_index[key] = {
            **entry,
            "ardotHashes": sorted(set(hash_to_path_key for hash_to_path_key, path in hash_to_path.items() if path == entry["path"])),
            "screens": sorted(asset_screens.get(key, [])),
            "codeReferences": all_refs.get(key, []),
            "codeReferenceCount": len(all_refs.get(key, [])),
            "ardotPlacements": placements,
            "ardotPlacementCount": len(placements),
        }

    modal_base = {}
    for screen_key, root_id in MODAL_ROOTS.items():
        flat = flat_by_root.get(root_id, [])
        hashes = sorted(set(n["imageHash"] for n in flat if n["imageHash"]))
        modal_base[screen_key] = {
            "rootNodeId": root_id,
            "nodeCount": len(flat),
            "imageNodeCount": sum(1 for n in flat if n["imageHash"]),
            "textNodeCount": sum(1 for n in flat if n["characters"]),
            "imageHashes": hashes,
        }

    warnings = []
    unmatched_hashes = sorted(all_ardot_hashes - set(hash_to_path))
    if unmatched_hashes:
        warnings.append({"type": "unmatched_ardot_image_hash", "hashes": unmatched_hashes})
    design_only = [s["key"] for s in SCREEN_DEFS if not s.get("methods")
                   and "not found" in s.get("state", "")]
    if design_only:
        warnings.append({"type": "design_only_screen_without_render_entry", "screens": design_only})

    data = {
        "meta": {
            "generatedAt": datetime.now().isoformat(timespec="seconds"),
            "fileId": FILE_ID,
            "fileUrl": FILE_URL,
            "logicalCanvas": [LOGICAL_W, LOGICAL_H],
            "dpr": DPR_SCALE,
            "dprCanvas": [DPR_W, DPR_H],
            "artEntryCount": len(art_entries),
            "screenCount": len(screens),
            "sources": [
                "src/system/ArtManifest.js",
                "src/system/ArtLayer.js",
                "src/system/RenderSystem.js",
                "src/game/Game.js",
                "config/*.json",
                ".playwright-cli/artcap/_read_main9.jsonl",
                ".playwright-cli/artcap/_read_extra11.jsonl",
                ".playwright-cli/artcap/_read_modal9.jsonl",
                ".playwright-cli/artcap/_path2sha.json",
            ],
            "rules": {
                "dprScale": "x/y/width/height/fontSize/cornerRadius = code value * 3",
                "imagePlacement": "non-fullscreen images use source pixel size 1:1; full-screen backgrounds cover 1290x2796",
            },
        },
        "screens": screens,
        "assetIndex": asset_index,
        "modalBases": modal_base,
        "warnings": warnings,
    }

    bridge_path = OUT / "ardot_code_bridge.json"
    bridge_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    summary = {
        "generatedAt": data["meta"]["generatedAt"],
        "artEntryCount": len(art_entries),
        "screenCount": len(screens),
        "totalArdotNodeCount": sum(s["ardot"]["nodeCount"] for s in screens.values()),
        "totalArdotImageNodeCount": sum(s["ardot"]["imageNodeCount"] for s in screens.values()),
        "totalArdotTextNodeCount": sum(s["ardot"]["textNodeCount"] for s in screens.values()),
        "matchedKeyCount": sum(s["bridge"]["matchedKeyCount"] for s in screens.values()),
        "screens": {
            key: {
                "name": s["name"],
                "rootNodeId": s["ardot"]["rootNodeId"],
                "canvas": s["ardot"]["canvas"],
                "codeArtKeys": s["code"]["artKeyCount"],
                "ardotImageNodes": s["ardot"]["imageNodeCount"],
                "ardotTextNodes": s["ardot"]["textNodeCount"],
                "matchedKeys": s["bridge"]["matchedKeyCount"],
            }
            for key, s in screens.items()
        },
        "unmatchedArdotHashes": unmatched_hashes,
        "warnings": warnings,
    }
    (OUT / "bridge-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    print("bridge:", bridge_path)
    print("screens:", summary["screenCount"], "art entries:", summary["artEntryCount"])
    print("nodes:", summary["totalArdotNodeCount"], "images:", summary["totalArdotImageNodeCount"])
    print("matched keys:", summary["matchedKeyCount"])


if __name__ == "__main__":
    main()
