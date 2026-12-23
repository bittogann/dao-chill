// Mọi dữ liệu từ client đều không đáng tin: làm sạch tại đây trước khi dùng.
import {
  ANIMATIONS, CHAT, DEFAULT_APPEARANCE, EMOTES, NICKNAME, PALETTES,
} from '../shared/config.js';

// Ký tự điều khiển và ký tự đảo chiều chữ (dùng để giả mạo tên/tin nhắn).
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F​‎‏‪-‮⁠⁦-⁩﻿]/g;
const STACKED_MARKS = /(\p{M}{2})\p{M}+/gu; // Chặn chữ "zalgo"

function cleanText(input, maxLength) {
  if (typeof input !== 'string') return '';
  const text = input
    .slice(0, maxLength * 4)
    .normalize('NFC')
    .replace(CONTROL_CHARS, ' ')
    .replace(STACKED_MARKS, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  // Cắt theo code point để không làm vỡ emoji.
  return Array.from(text).slice(0, maxLength).join('').trim();
}

export function sanitizeNickname(input) {
  const allowed = typeof input === 'string'
    ? input.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} _.-]/gu, '')
    : '';
  const name = cleanText(allowed, NICKNAME.MAX);
  if (Array.from(name).length >= NICKNAME.MIN) return name;
  return `Khách ${Math.floor(1000 + Math.random() * 9000)}`;
}

/** Trả về text thô. Client PHẢI hiển thị bằng textContent, không dùng innerHTML. */
export function sanitizeChat(input) {
  return cleanText(input, CHAT.MAX_LENGTH);
}

/** Ghi chú báo cáo: dài hơn tin chat một chút. */
export function sanitizeNote(input) {
  return cleanText(input, 200);
}

export function sanitizeAppearance(input) {
  const result = { ...DEFAULT_APPEARANCE };
  for (const part of Object.keys(PALETTES)) {
    const color = input?.[part];
    if (PALETTES[part].includes(color)) result[part] = color;
  }
  return result;
}

export function parseMove(input) {
  if (!input || typeof input !== 'object') return null;
  const { x, y, z, ry, anim } = input;
  if (![x, y, z, ry].every(Number.isFinite)) return null;
  return {
    x, y, z,
    ry: Math.atan2(Math.sin(ry), Math.cos(ry)), // Chuẩn hóa về [-PI, PI]
    anim: ANIMATIONS.includes(anim) ? anim : 'idle',
  };
}

export function isValidEmote(type) {
  return typeof type === 'string' && Object.hasOwn(EMOTES, type) && !EMOTES[type].pair;
}
