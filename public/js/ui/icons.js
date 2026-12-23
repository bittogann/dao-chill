// Biến mọi emoji trong giao diện thành icon SVG cùng một phong cách.
// - Tự chạy khi nạp: quét trang hiện có rồi theo dõi mọi chữ mới được thêm vào (toast, nút, cửa hàng...).
// - Vùng chứa nội dung của người chơi (chat, tên) gắn data-raw để giữ nguyên chữ họ gõ.
// - Canvas: drawIcon(ctx, tên, x, y, cỡ).
import { ICONS, EMOJI } from './iconData.js';

const FE0F = /\uFE0F/g;
const keyOf = (s) => s.replace(FE0F, '');

const byEmoji = new Map(Object.entries(EMOJI).map(([e, v]) => [keyOf(e), Array.isArray(v) ? v : [v, null]]));
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const emojiAlt = [...byEmoji.keys()].sort((a, b) => b.length - a.length).map(escapeRx).join('|');
const tokenAlt = Object.keys(ICONS).join('|');
const MATCH = new RegExp(`(${emojiAlt})\\uFE0F?|:(${tokenAlt}):`, 'gu');

// ---- Bảng màu: từ một màu nhấn suy ra màu sáng (chuyển sắc) và màu viền đậm cùng tông ----
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
export function palette(accent) {
  const c = /^#[0-9a-f]{6}$/i.test(accent) ? rgb(accent) : [120, 130, 150];
  return { main: mix(c, c, 0), light: mix(c, [255, 255, 255], 0.5), line: mix(c, [38, 26, 62], 0.64) };
}

const CSS = `
.ic{display:inline-block;position:relative;width:1.2em;height:1.2em;vertical-align:-.24em;flex:none;line-height:1}
.ic svg{display:block;width:100%;height:100%;overflow:visible}
.ic svg *{fill:none;stroke:var(--o);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.ic svg .a{fill:var(--g)}
.ic svg .f{fill:var(--c)}
.ic svg .d{fill:var(--o);stroke:none}
.ic svg .w{fill:#fff}
.ic svg .s{fill:#ffd9b4}
.ic svg .h{stroke:#fff;stroke-opacity:.85;stroke-width:1.5}
.ic svg .k{stroke:var(--c)}
.ic svg .t{stroke-width:2.3}
.ic-t{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
`;

let gradientSeq = 0;
function markup(name, light, main) {
  const def = ICONS[name];
  if (!def) return '';
  const id = `ig${++gradientSeq}`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${main}"/></linearGradient></defs>${def[1].replace(/class="a"/g, `class="a" style="fill:url(#${id})"`)}</svg>`;
}

/** Tạo phần tử icon. `text` là chữ gốc, giữ ẩn để textContent không mất. */
export function iconNode(name, { color, text = '' } = {}) {
  const def = ICONS[name];
  const span = document.createElement('span');
  span.className = 'ic';
  span.dataset.ic = name;
  const pal = palette(color || def?.[0]);
  span.style.setProperty('--c', pal.main);
  span.style.setProperty('--o', pal.line);
  span.innerHTML = markup(name, pal.light, pal.main); // nội dung SVG là hằng số trong iconData.js
  if (text) {
    const hidden = document.createElement('span');
    hidden.className = 'ic-t';
    hidden.textContent = text;
    span.append(hidden);
  }
  return span;
}

const SKIP = 'script,style,textarea,input,select,option,.ic,[data-raw]';

function convertText(node) {
  const text = node.nodeValue;
  if (!text || text.length > 4000) return;
  MATCH.lastIndex = 0;
  if (!MATCH.test(text)) return;
  if (node.parentElement?.closest(SKIP)) return;
  MATCH.lastIndex = 0;
  const frag = document.createDocumentFragment();
  let last = 0;
  let m;
  while ((m = MATCH.exec(text))) {
    if (m.index > last) frag.append(text.slice(last, m.index));
    if (m[1] !== undefined) {
      const [name, color] = byEmoji.get(m[1]);
      frag.append(iconNode(name, { color, text: m[0] }));
    } else frag.append(iconNode(m[2]));
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  node.replaceWith(frag);
}

/** Đổi mọi emoji dưới `root` thành icon. */
export function iconize(root = document.body) {
  if (!root) return;
  if (root.nodeType === 3) return convertText(root);
  if (root.nodeType !== 1 || root.closest?.(SKIP)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(convertText);
}

/** Bỏ emoji khỏi thuộc tính chỉ chứa được chữ (tooltip, placeholder). */
const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
const ATTR_RX = new RegExp(`\\s*(?:${emojiAlt})\\uFE0F?\\s*`, 'gu');
export function cleanAttributes(root = document.body) {
  if (!root?.querySelectorAll) return;
  const list = root.matches?.('[title],[placeholder],[aria-label],[alt]') ? [root] : [];
  list.push(...root.querySelectorAll('[title],[placeholder],[aria-label],[alt]'));
  for (const el of list) {
    for (const attr of ATTRS) {
      const v = el.getAttribute(attr);
      if (v && /[^\u0000-\u2000]/u.test(v)) {
        const clean = v.replace(ATTR_RX, ' ').replace(/\s+/g, ' ').trim();
        if (clean !== v) el.setAttribute(attr, clean);
      }
    }
  }
}

// ---- Canvas -------------------------------------------------------------------------
const images = new Map();
/** Ảnh của một icon (nạp bất đồng bộ, có cache). Trả về null nếu chưa sẵn sàng. */
export function iconImage(name, tint) {
  const def = ICONS[name];
  if (!def) return null;
  const key = `${name}|${tint ?? ''}`;
  let entry = images.get(key);
  if (!entry) {
    const pal = palette(tint || def[0]);
    const style = `*{fill:none;stroke:${pal.line};stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}`
      + `.a{fill:url(#g)}.f{fill:${pal.main}}.d{fill:${pal.line};stroke:none}.w{fill:#fff}.s{fill:#ffd9b4}`
      + `.h{stroke:#fff;stroke-opacity:.85;stroke-width:1.5}.k{stroke:${pal.main}}.t{stroke-width:2.3}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="96" height="96"><style>${style}</style>`
      + `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal.light}"/><stop offset="1" stop-color="${pal.main}"/></linearGradient></defs>${def[1]}</svg>`;
    const image = new Image();
    entry = { image, ready: false };
    image.onload = () => { entry.ready = true; };
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    images.set(key, entry);
  }
  return entry.ready ? entry.image : null;
}

/** Vẽ icon vào canvas, tâm (x, y), cạnh `size` px. Trả về false nếu ảnh chưa nạp xong. */
export function drawIcon(ctx, name, x, y, size, tint) {
  const image = iconImage(name, tint);
  if (!image) return false;
  ctx.drawImage(image, x - size / 2, y - size / 2, size, size);
  return true;
}

/** Tên icon ứng với một emoji (hoặc :token:), null nếu chưa có. */
export function iconNameOf(text) {
  const t = keyOf(String(text ?? ''));
  const hit = byEmoji.get(t);
  if (hit) return hit[0];
  const token = /^:([a-z][a-z_]*):$/.exec(t);
  return token && ICONS[token[1]] ? token[1] : null;
}

/** Nạp sẵn icon để lần vẽ đầu không bị trống. */
export function preloadIcons(names, tint) { names.forEach((n) => iconImage(n, tint)); }

// ---- Tự chạy ------------------------------------------------------------------------
function start() {
  if (typeof document === 'undefined' || document.documentElement.dataset.icons) return;
  document.documentElement.dataset.icons = '1';
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  iconize(document.body);
  cleanAttributes(document.body);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') { convertText(r.target); continue; }
      for (const node of r.addedNodes) {
        if (node.nodeType === 3) convertText(node);
        else if (node.nodeType === 1) { iconize(node); cleanAttributes(node); }
      }
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
if (typeof document !== 'undefined') {
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
}
