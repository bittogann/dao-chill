// Bộ lọc từ tục tiếng Việt và tiếng Anh: che bằng dấu * chứ không chặn cả tin nhắn.
// Danh sách ngắn, ưu tiên ít nhầm: các từ dễ trùng từ bình thường (như "các", "lon", "cock" trong "cocktail")
// chỉ bị che khi là cả một từ đứng riêng. Hãy bổ sung từ của riêng bạn bằng tệp BLOCKLIST_FILE (mỗi dòng một từ).
import { readFileSync } from 'node:fs';

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };

// Từ tiếng Việt viết có dấu: so khớp theo dấu để không nhầm "cặc" với "các", "đĩ" với "đi".
const VI_ACCENTED = ['địt', 'đụ', 'đéo', 'lồn', 'cặc', 'buồi', 'đĩ', 'đm', 'đcm', 'đkm', 'đmm', 'đjt', 'đcmm'];
// Viết tắt và chuỗi không dấu hiếm khi trùng từ bình thường.
const VI_PLAIN = ['dmm', 'dcm', 'dkm', 'dcmm', 'vcl', 'vkl', 'clm', 'cmm', 'djt', 'ditme', 'ditmemay', 'concac', 'conchocon', 'loncac'];
// Tiếng Anh: tìm trong từ (cho phép kéo dài chữ như "fuuuck").
const EN_INSIDE = ['fuck', 'shit', 'bitch', 'cunt', 'nigger', 'nigga', 'faggot', 'asshole', 'whore', 'pussy', 'retard', 'dickhead', 'cocksucker', 'bastard'];
// Tiếng Anh: chỉ khi là cả từ.
const EN_WHOLE = ['fuk', 'fck', 'fvck', 'dick', 'cock', 'tits', 'slut', 'kys', 'ass', 'arse', 'twat', 'fag', 'wank'];
// Từ vô tội dính chuỗi trên (nấm "shiitake" của game, v.v.).
const SAFE = new Set(['shiitake', 'shitake', 'bassist', 'assist', 'assassin', 'passion', 'class', 'classic', 'mass', 'pass', 'bass', 'glass', 'grass', 'brass', 'cassette', 'scunthorpe', 'cocktail', 'peacock', 'hancock', 'dickens', 'dickson']);

const squeeze = (s, keep) => s.replace(/(.)\1+/gu, (run, ch) => ch.repeat(Math.min(run.length, keep)));
const strip = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const fold = (s) => Array.from(strip(s).toLowerCase(), (ch) => LEET[ch] ?? ch).join('');
const stretchy = (word) => new RegExp(Array.from(word, (ch) => `${ch}+`).join(''), 'u');
const TOKEN = /[\p{L}\p{M}\p{N}@$]+/gu;

export function createFilter({ extra = [] } = {}) {
  const accented = new Set(VI_ACCENTED.map((w) => squeeze(w.normalize('NFC'), 1)));
  const plain = new Set(VI_PLAIN);
  const whole = new Set(EN_WHOLE);
  const inside = EN_INSIDE.map((w) => ({ word: w, pattern: stretchy(w) }));
  for (const raw of extra) {
    const word = raw.trim().toLowerCase().normalize('NFC');
    if (!word || word.startsWith('#')) continue;
    if (/[^\u0000-\u007f]/u.test(word)) accented.add(squeeze(word, 1));
    else if (word.length >= 5) inside.push({ word, pattern: stretchy(word) });
    else whole.add(word);
  }

  function bad(token) {
    const viView = squeeze(token.normalize('NFC').toLowerCase(), 1);
    if (accented.has(viView)) return true;
    const folded = fold(token);
    if (SAFE.has(squeeze(folded, 1)) || SAFE.has(folded)) return false;
    if (plain.has(squeeze(folded, 2)) || plain.has(folded)) return true;
    if (whole.has(squeeze(folded, 2)) || whole.has(folded)) return true;
    return inside.some(({ pattern }) => pattern.test(folded));
  }

  /** @returns {{ text: string, flagged: boolean }} */
  function clean(input) {
    const text = String(input ?? '');
    const tokens = [...text.matchAll(TOKEN)].map((m) => ({ s: m[0], start: m.index, end: m.index + m[0].length }));
    const masks = [];
    tokens.forEach((t) => { if (bad(t.s)) masks.push([t.start, t.end]); });
    // "f u c k", "s.h.i.t": ghép các chữ đứng lẻ liền nhau
    for (let i = 0; i < tokens.length; i += 1) {
      let j = i;
      while (j < tokens.length && Array.from(tokens[j].s).length === 1 && /^[\p{L}\p{N}]$/u.test(tokens[j].s)) j += 1;
      if (j - i < 3) continue;
      for (let a = i; a < j; a += 1) {
        for (let b = a + 3; b <= Math.min(j, a + 10); b += 1) {
          if (bad(tokens.slice(a, b).map((t) => t.s).join(''))) masks.push([tokens[a].start, tokens[b - 1].end]);
        }
      }
      i = j;
    }
    if (!masks.length) return { text, flagged: false };
    const hidden = new Set();
    for (const [from, to] of masks) for (let k = from; k < to; k += 1) hidden.add(k);
    let out = '';
    for (let k = 0; k < text.length; k += 1) {
      if (!hidden.has(k)) out += text[k];
      else if (!/[\uDC00-\uDFFF]/.test(text[k])) out += '*';
    }
    return { text: out, flagged: true };
  }

  return { clean, isBad: (text) => clean(text).flagged };
}

export function loadFilter(file) {
  let extra = [];
  if (file) {
    try { extra = readFileSync(file, 'utf8').split(/\r?\n/); } catch (error) { console.warn(`Không đọc được danh sách từ cấm ${file}:`, error.message); }
  }
  return createFilter({ extra });
}
