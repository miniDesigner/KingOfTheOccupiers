// 字体族名一致性守护（2026-12-19 微信 PC 端字体不对修复）
// 根因：title.ttf 的 name table 里族名不一致——
//   nameID 1(Family)=SourceHanSansSC、4(Full)=SourceHanSansSC Bold、6(PostScript)=SourceHanSansSC-Bold。
//   不同平台 wx.loadFont 读取不同 nameID：真机/IDE 读到 nameID 1 命中渲染层硬编码 "SourceHanSansSC"，
//   微信 PC 端读到 nameID 4/6（带空格/连字符）→ 硬编码族名命中不了 → 回退系统默认字体。
// 修复：把字体所有族名相关 nameID(1/3/4/6/17) 统一为单一单词 SourceHanSansSC（社区验证有效方案）。
// 本测试零外部依赖，直接解析 TTF 二进制 name table，守护族名一致性 + 字形数据不丢失。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FONT = path.join(ROOT, 'fonts/title.ttf');
const BACKUP = path.join(ROOT, '.workbuddy/backup/font-20261219/title.ttf.orig');
const EXPECT_FAMILY = 'SourceHanSansSC';

console.log('=== 字体族名一致性守护 ===');

/** 解析 TTF 的 name table，返回 { nameID: Set<string> } */
function parseNameTable(buf) {
  const numTables = buf.readUInt16BE(4);
  const tables = {};
  for (let i = 0; i < numTables; i++) {
    const off = 12 + i * 16;
    const tag = buf.toString('ascii', off, off + 4);
    const offset = buf.readUInt32BE(off + 8);
    const length = buf.readUInt32BE(off + 12);
    tables[tag] = { offset, length };
  }
  assert.ok(tables.name, '字体含 name table');
  const nameOff = tables.name.offset;
  const format = buf.readUInt16BE(nameOff);
  const count = buf.readUInt16BE(nameOff + 2);
  const stringOffset = buf.readUInt16BE(nameOff + 4);
  const result = {};
  for (let i = 0; i < count; i++) {
    const recOff = nameOff + 6 + i * 12;
    const platformID = buf.readUInt16BE(recOff);
    const encodingID = buf.readUInt16BE(recOff + 2);
    const languageID = buf.readUInt16BE(recOff + 4);
    const nameID = buf.readUInt16BE(recOff + 6);
    const length = buf.readUInt16BE(recOff + 8);
    const stringOff = buf.readUInt16BE(recOff + 10);
    const start = nameOff + stringOffset + stringOff;
    let value;
    // platform 3 (Windows) 为 UTF-16BE；platform 1 (Mac) 为 MacRoman
    if (platformID === 3) {
      const bytes = buf.subarray(start, start + length);
      let s = '';
      for (let j = 0; j + 1 < bytes.length; j += 2) s += String.fromCharCode(bytes.readUInt16BE(j));
      value = s;
    } else {
      value = buf.toString('latin1', start, start + length);
    }
    if (!result[nameID]) result[nameID] = new Set();
    result[nameID].add(value);
  }
  return result;
}

const buf = fs.readFileSync(FONT);
const names = parseNameTable(buf);

// 1. 所有族名相关 nameID 均为单一单词 SourceHanSansSC（无空格、无连字符）
for (const nid of [1, 3, 4, 6, 17]) {
  const vals = names[nid];
  assert.ok(vals, `字体含 nameID ${nid}`);
  assert.deepEqual([...vals], [EXPECT_FAMILY],
    `nameID ${nid} 族名统一为 ${EXPECT_FAMILY}（实际: ${[...vals].join(', ')}）`);
}
console.log('  ✓ nameID 1/3/4/6/17 全部为单一单词 SourceHanSansSC');

// 2. 不得出现带空格/连字符的旧族名——这是 PC 端命中不了硬编码族名的根因
for (const nid of [1, 3, 4, 6, 17]) {
  for (const v of names[nid]) {
    assert.ok(!v.includes(' ') && !v.includes('-'),
      `nameID ${nid} 族名无空格/连字符（${v}）`);
  }
}
console.log('  ✓ 无 "SourceHanSansSC Bold" / "SourceHanSansSC-Bold" 等变体族名');

// 3. nameID 2 保留字重风格 Regular（非族名，不应被统一）
assert.ok(names[2] && names[2].has('Regular'), 'nameID 2 字重风格保留 Regular');
console.log('  ✓ nameID 2 字重风格 Regular 保留');

// 4. 字形数据不丢失：若备份存在，对比 numGlyphs 与 glyf 表长度
function tableInfo(b, tag) {
  const n = b.readUInt16BE(4);
  for (let i = 0; i < n; i++) {
    const off = 12 + i * 16;
    if (b.toString('ascii', off, off + 4) === tag) {
      return { offset: b.readUInt32BE(off + 8), length: b.readUInt32BE(off + 12) };
    }
  }
  return null;
}
const maxp = tableInfo(buf, 'maxp');
const glyphCountNew = buf.readUInt16BE(maxp.offset + 4);
// 2026-12-29：从同源 SourceHanSansSC-Bold.otf 补齐 14 个缺字（含备案文案 粤/摩/司），2170 → 2184
assert.equal(glyphCountNew, 2184, '字体含 2184 个字形（原 2170 + 补全 14，字形未丢失）');
if (fs.existsSync(BACKUP)) {
  const orig = fs.readFileSync(BACKUP);
  const maxpOrig = tableInfo(orig, 'maxp');
  const glyphCountOrig = orig.readUInt16BE(maxpOrig.offset + 4);
  assert.equal(glyphCountOrig, 2170, '原始备份为 2170 字形');
  const glyfNew = tableInfo(buf, 'glyf');
  const glyfOrig = tableInfo(orig, 'glyf');
  assert.ok(glyfNew.length >= glyfOrig.length, 'glyf 表长度不小于原始备份');
  assert.deepEqual(buf.subarray(glyfNew.offset, glyfNew.offset + glyfOrig.length),
    orig.subarray(glyfOrig.offset, glyfOrig.offset + glyfOrig.length),
    'glyf 前 2170 个原始字形字节与备份完全一致（新字形追加在末尾）');
  console.log('  ✓ 字形数据（原 2170 字形字节不变 + 补全 14 字形 = 2184）');
} else {
  console.log('  ℹ 原始备份不存在，跳过字形字节对比（仅校验 numGlyphs=2184）');
}

/** 解析 cmap format 4，返回已覆盖的 Unicode 码位集合 */
function parseCmap4(b) {
  const cmap = tableInfo(b, 'cmap');
  const n = b.readUInt16BE(cmap.offset + 2);
  let sub = null;
  for (let i = 0; i < n; i++) {
    const rec = cmap.offset + 4 + i * 8;
    const off = cmap.offset + b.readUInt32BE(rec + 4);
    if (b.readUInt16BE(off) === 4) { sub = off; break; }
  }
  assert.ok(sub, 'cmap format 4 子表存在');
  const segCount = b.readUInt16BE(sub + 6) / 2;
  const endOff = sub + 14;
  const startOff = endOff + segCount * 2 + 2;
  const deltaOff = startOff + segCount * 2;
  const rangeOff = deltaOff + segCount * 2;
  const set = new Set();
  for (let i = 0; i < segCount; i++) {
    const start = b.readUInt16BE(startOff + i * 2);
    const end = b.readUInt16BE(endOff + i * 2);
    const delta = b.readInt16BE(deltaOff + i * 2);
    const range = b.readUInt16BE(rangeOff + i * 2);
    if (start === 0xFFFF) continue;
    for (let cp = start; cp <= end; cp++) {
      let gid;
      if (range === 0) gid = (cp + delta) & 0xFFFF;
      else {
        const gOff = rangeOff + i * 2 + range + (cp - start) * 2;
        gid = b.readUInt16BE(gOff);
        if (gid) gid = (gid + delta) & 0xFFFF;
      }
      if (gid) set.add(cp);
    }
  }
  return set;
}
const cmapCps = parseCmap4(buf);
assert.ok(cmapCps.size >= 1769, `cmap 覆盖至少 1769 字符（实际 ${cmapCps.size}）`);
for (const [ch, cp] of [['粤', 0x7CA4], ['摩', 0x6469], ['司', 0x53F8]]) {
  assert.ok(cmapCps.has(cp), `字体子集包含备案文案字符「${ch}」`);
}
console.log('  ✓ cmap 覆盖 1769 字符，含 2026-12-29 补全的 粤/摩/司');

console.log('✓ 字体族名一致性全部通过');
console.log('全部字体族名断言通过');
