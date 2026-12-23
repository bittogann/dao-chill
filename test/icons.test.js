// Bộ icon SVG: mọi emoji còn trong giao diện phải có icon thay thế, và icon phải hợp lệ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { EMOJI, ICONS } from '../public/js/ui/iconData.js';

const ROOT = new URL('..', import.meta.url).pathname;
const SCAN = ['public', 'shared', 'server'];
const EMOJI_RX = /(?:\p{Extended_Pictographic}|[\u2713\u2715\u27A4])(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;
const key = (s) => s.replace(/\uFE0F/g, '');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(js|html|css)$/.test(name)) out.push(path);
  }
  return out;
}

test('mọi emoji trong mã nguồn giao diện đều có icon', () => {
  const missing = new Map();
  for (const dir of SCAN) {
    for (const file of walk(join(ROOT, dir))) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (/console\.(log|warn|error)/.test(line)) return; // Chữ trên terminal, không phải giao diện
        for (const [raw] of line.matchAll(EMOJI_RX)) {
          if (raw.codePointAt(0) < 0x2000) continue;
          if (!EMOJI[raw] && !EMOJI[key(raw)]) missing.set(`${raw} ${file.replace(ROOT, '')}:${i + 1}`, raw);
        }
      });
    }
  }
  assert.deepEqual([...missing.keys()], [], 'Thiếu icon cho emoji');
});

test('mọi emoji ánh xạ tới một icon có thật', () => {
  for (const [emoji, value] of Object.entries(EMOJI)) {
    const name = Array.isArray(value) ? value[0] : value;
    assert.ok(ICONS[name], `${emoji} -> ${name} không tồn tại`);
  }
});

test('mọi :token: dùng trong dữ liệu trỏ tới icon có thật', () => {
  for (const dir of ['shared', 'public']) {
    for (const file of walk(join(ROOT, dir))) {
      const text = readFileSync(file, 'utf8');
      for (const [, name] of text.matchAll(/icon: '(?:[^']*\s)?:([a-z][a-z_]*):(?:\s[^']*)?'/g)) {
        assert.ok(ICONS[name], `:${name}: trong ${file.replace(ROOT, '')} không có icon`);
      }
    }
  }
});

test('icon hợp lệ: có màu nhấn, SVG cân thẻ, không script, đúng lưới 24x24', () => {
  for (const [name, [color, svg]] of Object.entries(ICONS)) {
    assert.match(color, /^#[0-9a-f]{6}$/i, name);
    assert.ok(svg.length > 8, name);
    assert.doesNotMatch(svg, /<script|on\w+=|href=/i, name);
    const opens = (svg.match(/<(path|circle|ellipse|rect|g)\b/g) || []).length;
    const selfClosed = (svg.match(/\/>/g) || []).length + (svg.match(/<\/g>/g) || []).length;
    assert.ok(selfClosed >= opens, `${name}: thẻ không cân`);
    for (const m of svg.matchAll(/\b(?:cx|cy|x|y)="(-?[\d.]+)"/g)) assert.ok(Number(m[1]) >= 0 && Number(m[1]) <= 24, `${name}: ${m[0]} ngoài lưới`);
  }
});
