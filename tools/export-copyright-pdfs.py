#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 docs/申报/软著/ 下的软著申报材料导出为 PDF（与 .md/.html 同源，可复跑）。

用法：
    python3 tools/export-copyright-pdfs.py
    python3 tools/export-copyright-pdfs.py --only 01,02

产出（与源文件同目录）：
    软著-01-申请表填报信息.pdf
    软著-02-软件说明书.pdf
    软著-03-源代码提交说明.pdf
    占地之王V1.0-源程序.pdf

依赖：Python 标准库 + markdown（仅 .md 转换）；PDF 由本机 Microsoft Edge 无头打印生成。
设计原则：源 .md/.html 是唯一事实源，本脚本只读不改；截图内嵌为 data URI，
         避免 file:// 相对路径在打印时丢失。
"""

from __future__ import annotations

import argparse
import base64
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "docs" / "申报" / "软著"

# Windows 常见安装路径；也接受 PATH 中的 msedge
EDGE_CANDIDATES = [
    Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
    Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
]

JOBS = [
    ("01", "软著-01-申请表填报信息.md", "软著-01-申请表填报信息.pdf"),
    ("02", "软著-02-软件说明书.md", "软著-02-软件说明书.pdf"),
    ("03", "软著-03-源代码提交说明.md", "软著-03-源代码提交说明.pdf"),
    ("src", "占地之王V1.0-源程序.html", "占地之王V1.0-源程序.pdf"),
]

PRINT_CSS = """
@page { size: A4; margin: 16mm 15mm 17mm; }
html, body { font-family: "Microsoft YaHei", "SimSun", sans-serif; }
body { margin: 0; color: #1f2937; font-size: 10.5pt; line-height: 1.65; }
h1 { font-size: 20pt; color: #12263f; border-bottom: 2px solid #12263f;
     padding-bottom: 6px; margin: 0 0 18px; }
h2 { font-size: 15pt; color: #1e3a5f; margin: 20px 0 8px;
     page-break-after: avoid; break-after: avoid; }
h3 { font-size: 12pt; color: #1e3a5f; margin: 14px 0 6px;
     page-break-after: avoid; break-after: avoid; }
p, li { orphans: 3; widows: 3; }
table { border-collapse: collapse; width: 100%; font-size: 9pt;
        page-break-inside: avoid; break-inside: avoid; }
th, td { border: 1px solid #cbd5e1; padding: 5px 7px; vertical-align: top; }
th { background: #eef2f7; font-weight: 600; }
tr:nth-child(even) td { background: #fafbfc; }
pre { background: #f8fafc; border: 1px solid #e2e8f0; padding: 8px 10px;
      white-space: pre-wrap; word-break: break-all; font-size: 9pt;
      page-break-inside: avoid; break-inside: avoid; }
code { font-family: Consolas, "Microsoft YaHei", monospace; }
blockquote { border-left: 4px solid #94a3b8; background: #f8fafc;
             margin: 8px 0; padding: 6px 10px; color: #475569; }
img { max-width: 100%; height: auto; page-break-inside: avoid; break-inside: avoid; }
hr { border: 0; border-top: 1px solid #e2e8f0; margin: 18px 0; }
"""


def find_edge() -> Path:
    for p in EDGE_CANDIDATES:
        if p.exists():
            return p
    found = shutil.which("msedge")
    if found:
        return Path(found)
    sys.exit("未找到 Microsoft Edge，无法导出 PDF")


def embed_images(html: str, base_dir: Path) -> str:
    """把本地图片 src 内嵌为 data URI，避免打印时相对路径失效。"""
    def repl(m: re.Match) -> str:
        src = m.group(1)
        if src.startswith(("http://", "https://", "data:", "blob:")):
            return m.group(0)
        path = (base_dir / src).resolve()
        if not path.exists():
            print(f"  [WARN] 图片不存在，保留原路径: {src}", file=sys.stderr)
            return m.group(0)
        ext = path.suffix.lower()
        mime = {".png": "image/png", ".jpg": "image/jpeg",
                ".jpeg": "image/jpeg", ".gif": "image/gif"}.get(ext, "image/png")
        b64 = base64.b64encode(path.read_bytes()).decode("ascii")
        return f'src="data:{mime};base64,{b64}"'
    return re.sub(r'src="([^"]+)"', repl, html)


def md_to_html(md_path: Path) -> str:
    import markdown
    body = markdown.markdown(
        md_path.read_text(encoding="utf-8"),
        extensions=["tables", "fenced_code", "sane_lists"],
    )
    body = embed_images(body, md_path.parent)
    return (
        '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">'
        f"<title>{md_path.stem}</title><style>{PRINT_CSS}</style></head>"
        f"<body>{body}</body></html>"
    )


def pdf_page_count(path: Path) -> int:
    """无需第三方库，粗数 PDF 页对象数量。"""
    try:
        data = path.read_bytes()
    except OSError:
        return 0
    return len(re.findall(rb"/Type\s*/Page(?![s])", data))


def print_pdf(edge: Path, html_path: Path, pdf_path: Path, profile: Path) -> None:
    cmd = [
        str(edge),
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--no-pdf-header-footer",
        f"--user-data-dir={profile}",
        f"--print-to-pdf={pdf_path}",
        html_path.as_uri(),
    ]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if r.returncode != 0:
        tail = (r.stderr or "")[-1200:]
        raise RuntimeError(f"Edge 打印失败 (exit {r.returncode}): {tail}")
    if not pdf_path.exists() or pdf_path.stat().st_size < 2048:
        raise RuntimeError("PDF 未生成或文件过小")


def main() -> None:
    ap = argparse.ArgumentParser(description="导出软著申报材料 PDF")
    ap.add_argument("--only", help="只导出指定编号，逗号分隔，如 01,02")
    args = ap.parse_args()
    only = set(args.only.split(",")) if args.only else None

    edge = find_edge()
    print(f"[INFO] Edge: {edge}")

    for key, src_name, pdf_name in JOBS:
        if only and key not in only:
            continue
        src = SRC_DIR / src_name
        if not src.exists():
            print(f"[SKIP] 源文件不存在: {src}")
            continue
        out = SRC_DIR / pdf_name

        with tempfile.TemporaryDirectory(prefix="kotoc-copyright-pdf-") as td:
            td_path = Path(td)
            profile = td_path / "profile"
            if key == "src":
                html_path = src
            else:
                html_path = td_path / (src.stem + ".html")
                html_path.write_text(md_to_html(src), encoding="utf-8")
            print(f"[RUN ] {src_name} -> {pdf_name}")
            print_pdf(edge, html_path, out, profile)

        pages = pdf_page_count(out)
        print(f"[OK  ] {pdf_name}  {out.stat().st_size:,} bytes, {pages} 页")


if __name__ == "__main__":
    main()
