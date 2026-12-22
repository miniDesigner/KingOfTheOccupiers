#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""按 JSON 清单把本地素材 PUT 到 register_assets 签发的 uploadUrl。
用法: python put_assets.py <manifest.json>
manifest: [{"file": "assets/xxx.png", "put": "<uploadUrl>"}, ...]
"""
import json
import subprocess
import sys
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


def main():
    manifest = json.load(open(sys.argv[1], encoding='utf-8'))
    ok = 0
    for item in manifest:
        f = os.path.join(ROOT, item['file'])
        if not os.path.exists(f):
            print('MISSING', item['file'])
            continue
        r = subprocess.run(
            ['curl', '-s', '-o', os.devnull, '-w', '%{http_code}',
             '-X', 'PUT', item['put'],
             '-H', 'Content-Type: image/png',
             '--data-binary', '@' + f],
            capture_output=True, text=True)
        code = r.stdout.strip()
        print(code, item['file'])
        if code == '200':
            ok += 1
    print('OK %d/%d' % (ok, len(manifest)))


if __name__ == '__main__':
    main()
