#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""扫描全量素材在源码中的真实引用点，输出 usage JSON（可复跑）。

数据源：
  - src/system/ArtManifest.js：ART_ENTRIES / ART_HOOKS / ART_PREFIXES / SCREEN_BG / RESULT_BG
  - src/**/*.js：字面量 key、ART_HOOKS.*、ART_PREFIXES.* 引用
  - src/system/ArtLayer.js：BIND_* 装饰组归属

输出：.workbuddy/artifacts/asset-usage-scan.json
用法：python3 tools/scan-asset-usage.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_JS = ROOT / 'src/system/ArtManifest.js'
OUT = ROOT / '.workbuddy/artifacts/asset-usage-scan.json'

FUNC_RE = re.compile(r'^\s*(?:export\s+)?(?:static\s+)?(?:async\s+)?(?:function\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{')
KEYWORDS = {'if', 'for', 'while', 'switch', 'catch', 'return', 'constructor', 'get', 'set'}


def parse_block(src: str, name: str):
    m = re.search(r'export const ' + name + r'\s*=\s*(\[.*?\]|\{.*?\});', src, re.S)
    return json.loads(m.group(1)) if m else None


def find_func(content: str, pos: int) -> str:
    """向前找最近的顶层方法/函数定义名。"""
    line_no = content.count('\n', 0, pos)
    lines = content.split('\n')
    for i in range(line_no, -1, -1):
        line = lines[i]
        # 模块级常量（白名单等）不是运行时使用点，停在最近的顶层 const 上
        if re.match(r'^(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*=', line):
            return '(module)'
        m = FUNC_RE.match(line)
        if m and m.group(1) not in KEYWORDS:
            return m.group(1)
    return '(module)'


def main():
    src = MANIFEST_JS.read_text(encoding='utf-8')
    entries = parse_block(src, 'ART_ENTRIES')
    hooks = parse_block(src, 'ART_HOOKS')
    prefixes = parse_block(src, 'ART_PREFIXES')
    screen_bg = parse_block(src, 'SCREEN_BG')
    result_bg = parse_block(src, 'RESULT_BG')

    # key -> hook 名
    hook_by_key = {v: k for k, v in hooks.items()}
    # key -> prefix 名（按最长前缀优先）
    prefix_items = sorted(prefixes.items(), key=lambda kv: -len(kv[1]))

    js_files = sorted((ROOT / 'src').rglob('*.js'))
    js_contents = {str(p.relative_to(ROOT)).replace('\\', '/'): p.read_text(encoding='utf-8') for p in js_files}

    # 解析 ArtLayer 的 BIND_* 组归属
    layer = js_contents.get('src/system/ArtLayer.js', '')
    bind_by_key = {}
    for m in re.finditer(r'const (BIND_[A-Z_]+)\s*=\s*\[(.*?)\];', layer, re.S):
        group = m.group(1)
        for km in re.finditer(r"'([^']+)'", m.group(2)):
            bind_by_key.setdefault(km.group(1), []).append(group)

    out_entries = []
    for e in entries:
        key = e['key']
        refs = []
        # 字面量 key 引用
        literal = re.compile(r"['\"]" + re.escape(key) + r"['\"]")
        for rel, content in js_contents.items():
            if rel == 'src/system/ArtManifest.js':
                continue  # 资源映射文件里的定义不算使用点
            for m in literal.finditer(content):
                refs.append({'file': rel, 'line': content.count('\n', 0, m.start()) + 1,
                             'func': find_func(content, m.start()), 'kind': 'literal'})
        # ART_HOOKS.<name> 引用
        hook = hook_by_key.get(key)
        if hook:
            hm = re.compile(r'ART_HOOKS\.' + re.escape(hook) + r'\b')
            for rel, content in js_contents.items():
                for m in hm.finditer(content):
                    refs.append({'file': rel, 'line': content.count('\n', 0, m.start()) + 1,
                                 'func': find_func(content, m.start()), 'kind': 'hook:' + hook})
        # ART_PREFIXES.<name> 引用
        prefix = None
        for pname, pval in prefix_items:
            if key.startswith(pval):
                prefix = pname
                break
        if prefix:
            pm = re.compile(r'ART_PREFIXES\.' + re.escape(prefix) + r'\b')
            for rel, content in js_contents.items():
                for m in pm.finditer(content):
                    refs.append({'file': rel, 'line': content.count('\n', 0, m.start()) + 1,
                                 'func': find_func(content, m.start()), 'kind': 'prefix:' + prefix})
        # 去重
        seen, uniq = set(), []
        for r in refs:
            sig = (r['file'], r['line'], r['kind'])
            if sig not in seen:
                seen.add(sig)
                uniq.append(r)
        out_entries.append({
            **e,
            'hook': hook,
            'prefix': prefix,
            'binds': bind_by_key.get(key, []),
            'screenBg': [k for k, v in (screen_bg or {}).items() if v == key],
            'resultBg': [k for k, v in (result_bg or {}).items() if v == key],
            'refs': uniq,
        })

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({'entries': out_entries}, ensure_ascii=False, indent=2), encoding='utf-8')

    zero = [e for e in out_entries if not e['refs'] and not e['binds'] and not e['screenBg'] and not e['resultBg']]
    print(f'[scan] {len(out_entries)} entries -> {OUT}')
    print(f'[scan] 有直接引用: {sum(1 for e in out_entries if e["refs"])}')
    print(f'[scan] 仅装饰层登记: {sum(1 for e in out_entries if not e["refs"] and e["binds"])}')
    print(f'[scan] 无任何引用: {len(zero)}')
    for e in zero[:40]:
        print('  zero:', e['key'], e['label'])


if __name__ == '__main__':
    main()
