export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function todayKey(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function parseKey(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function shiftKey(k, days) {
  const d = parseKey(k);
  d.setDate(d.getDate() + days);
  return todayKey(d);
}
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
export function prettyDate(k) {
  const t = todayKey();
  if (k === t) return 'Сегодня';
  if (k === shiftKey(t, -1)) return 'Вчера';
  if (k === shiftKey(t, 1)) return 'Завтра';
  const d = parseKey(k);
  return `${WD[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
export function shortDate(k) {
  const d = parseKey(k);
  return `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Число из строки: принимает и запятую, и точку
export function num(v) {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v ?? '').replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(n) ? n : 0;
}
export function r0(n) { return Math.round(n); }
export function r1(n) { return Math.round(n * 10) / 10; }
export function fmt1(n) { return String(r1(n)).replace('.', ','); }

// Время: "20" -> 1200 сек, "20:30" -> 1230, "1:05:00" -> 3900
export function parseDuration(s) {
  const parts = String(s || '').trim().split(':').map((x) => num(x));
  if (!parts.length || parts.some((x) => x < 0)) return 0;
  if (parts.length === 1) return parts[0] * 60;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}
// Темп "4:30" -> 270 сек/км; "4.5" -> 270
export function parsePace(s) {
  const str = String(s || '').trim();
  if (str.includes(':')) {
    const [m, sec] = str.split(':').map((x) => num(x));
    return m * 60 + sec;
  }
  return num(str) * 60;
}
export function fmtDuration(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const z = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${z(m)}:${z(s)}` : `${m}:${z(s)}`;
}
export function fmtPace(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  sec = Math.round(sec);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export function vibrate(ms = 15) {
  try { navigator.vibrate && navigator.vibrate(ms); } catch {}
}

export function toast(text, ms = 2200) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), ms);
}

// Нижняя шторка (модальное окно). Возвращает элемент содержимого и функцию закрытия.
export function sheet(html, { onClose, tall } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheet${tall ? ' tall' : ''}" role="dialog"><div class="sheet-grab"></div><div class="sheet-body">${html}</div></div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('noscroll');
  requestAnimationFrame(() => wrap.classList.add('open'));
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    wrap.classList.remove('open');
    setTimeout(() => {
      wrap.remove();
      if (!document.querySelector('.sheet-wrap')) document.body.classList.remove('noscroll');
    }, 250);
    onClose && onClose();
  };
  wrap.querySelector('.sheet-bg').addEventListener('click', close);
  wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  return { el: wrap.querySelector('.sheet-body'), close };
}

export function confirmSheet(text, okText = 'Удалить') {
  return new Promise((resolve) => {
    let answered = false;
    const s = sheet(`<p class="confirm-text">${esc(text)}</p>
      <button class="btn danger block" data-ok>${esc(okText)}</button>
      <button class="btn ghost block" data-close>Отмена</button>`, { onClose: () => !answered && resolve(false) });
    s.el.querySelector('[data-ok]').addEventListener('click', () => { answered = true; resolve(true); s.close(); });
  });
}

// Сжимает фото перед отправкой в Gemini: длинная сторона до maxSide, JPEG
export function fileToJpegBase64(file, maxSide = 1400) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось прочитать фото')); };
    img.src = url;
  });
}

// Открывает камеру/галерею и возвращает выбранный файл
export function pickPhoto() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', () => resolve(input.files[0] || null));
    input.click();
  });
}
