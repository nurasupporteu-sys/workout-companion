import { isEn } from './i18n.js';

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
export function mondayOf(v) {
  const d = typeof v === 'string' ? parseKey(v) : new Date(v);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return todayKey(d);
}
export function weekLabel(mon) {
  const cur = mondayOf(todayKey());
  if (mon === cur) return 'Эта неделя';
  if (mon === shiftKey(cur, -7)) return 'Прошлая неделя';
  const a = parseKey(mon), b = parseKey(shiftKey(mon, 6));
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}`
    : `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
}
export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
}
export function hoursMin(sec) {
  const all = Math.round(sec / 60), h = Math.floor(all / 60), m = all % 60;
  return h ? `${h} ч ${m} мин` : `${m} мин`;
}

// Число из строки: принимает и запятую, и точку
export function num(v) {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v ?? '').replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(n) ? n : 0;
}
export function r0(n) { return Math.round(n); }
export function r1(n) { return Math.round(n * 10) / 10; }
export function fmt1(n) { return isEn ? String(r1(n)) : String(r1(n)).replace('.', ','); }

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

// Уведомление едет за пальцем: вверх — смахнуть, вниз — слегка тянется и возвращается
function toastSwipe(el) {
  let id = null, y0 = 0, dy = 0, t0 = 0, moved = false;
  el.addEventListener('pointerdown', (e) => {
    if (id !== null || !el.classList.contains('show')) return;
    id = e.pointerId; y0 = e.clientY; dy = 0; t0 = e.timeStamp; moved = false;
    clearTimeout(el._t);   // пока держат палец, само не исчезает
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    dy = e.clientY - y0;
    if (!moved) {
      if (Math.abs(dy) < 6) return;
      moved = true;
      el.classList.add('drag');
      try { el.setPointerCapture(id); } catch {}
    }
    el.style.transform = `translate(-50%, ${dy < 0 ? dy : dy * .2}px)`;
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    const speed = dy / Math.max(1, e.timeStamp - t0);   // px/мс
    el.classList.remove('drag');
    el.style.transform = '';
    if (moved && e.type === 'pointerup' && (dy < -28 || (dy < -8 && speed < -.3))) el.classList.remove('show');
    else el._t = setTimeout(() => el.classList.remove('show'), el._ms || 2500);
    if (moved) setTimeout(() => { moved = false; }, 0);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  // смахнули, начав с кнопки, — это не нажатие на неё
  el.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}

export function toast(text, ms = 2200, { action, onAction } = {}) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
    toastSwipe(el);
  }
  el.textContent = text;
  el.classList.toggle('has-act', !!action);
  if (action) {
    const b = document.createElement('button');
    b.className = 'toast-act';
    b.textContent = action;
    b.addEventListener('click', () => { clearTimeout(el._t); el.classList.remove('show'); onAction && onAction(); }, { once: true });
    el.appendChild(b);
  }
  el._ms = ms;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), ms);
}

// Нижняя шторка (модальное окно). Возвращает элемент содержимого и функцию закрытия.
// guard — есть ли несохранённые правки: тогда свайп и нажатие мимо сначала спрашивают
export function sheet(html, { onClose, tall, guard } = {}) {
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
  let asking = false;
  const dismiss = async () => {
    if (!guard || !guard()) return close();
    if (asking) return;
    asking = true;
    const yes = await confirmSheet('Закрыть без сохранения? Изменения пропадут.', 'Не сохранять');
    asking = false;
    if (yes) close();
  };
  wrap.querySelector('.sheet-bg').addEventListener('click', dismiss);
  wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  swipeToClose(wrap, dismiss, () => !!guard && guard());
  return { el: wrap.querySelector('.sheet-body'), close };
}

// Свайп вниз закрывает шторку. Тянуть можно за «ручку» сверху
// или за любое место, если содержимое прокручено до самого верха.
function swipeToClose(wrap, close, dirty) {
  const sh = wrap.querySelector('.sheet');
  const body = wrap.querySelector('.sheet-body');
  const bg = wrap.querySelector('.sheet-bg');
  let y0 = 0, t0 = 0, dy = 0, fromGrab = false, canDrag = false, dragging = false;

  sh.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    y0 = e.touches[0].clientY; t0 = Date.now(); dy = 0; dragging = false;
    fromGrab = !!e.target.closest('.sheet-grab');
    // в поле ввода или в видео сканера свайп не перехватываем
    canDrag = fromGrab || (body.scrollTop <= 0 && !e.target.closest('textarea, video, select'));
  }, { passive: true });

  sh.addEventListener('touchmove', (e) => {
    if (!canDrag) return;
    dy = e.touches[0].clientY - y0;
    if (!dragging) {
      if (dy > 8 && (fromGrab || body.scrollTop <= 0)) {
        dragging = true;
        sh.classList.add('dragging');
        document.activeElement && document.activeElement.blur && document.activeElement.blur();
      } else if (dy < -4 && !fromGrab) {
        canDrag = false; // пользователь прокручивает содержимое вверх
        return;
      } else return;
    }
    e.preventDefault();
    const d = Math.max(0, dy - 8);
    sh.style.transform = `translateY(calc(var(--cdiff, 0px) + ${d}px))`;
    bg.style.opacity = String(Math.max(0, 1 - d / 500));
  }, { passive: false });

  const end = () => {
    if (!dragging) return;
    dragging = false;
    sh.classList.remove('dragging');
    const v = dy / Math.max(1, Date.now() - t0); // пикселей в мс
    if (dy > 130 || (v > 0.55 && dy > 40)) {
      const back = dirty();       // есть правки — шторка возвращается и спрашивает
      sh.style.transform = back ? '' : 'translateY(110%)';
      bg.style.opacity = back ? '' : '0';
      close();
    } else {
      sh.style.transform = '';
      bg.style.opacity = '';
    }
  };
  sh.addEventListener('touchend', end);
  sh.addEventListener('touchcancel', end);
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

// Выбор из нескольких вариантов: [[значение, подпись, класс кнопки]]; закрыли — null
export function choose(text, options) {
  return new Promise((resolve) => {
    let val = null;
    const s = sheet(`<p class="confirm-text">${esc(text)}</p>
      ${options.map(([, label, cls], i) => `<button class="btn ${cls || 'ghost'} block" data-pick="${i}">${esc(label)}</button>`).join('')}
      <button class="btn ghost block" data-close>Отмена</button>`, { onClose: () => resolve(val) });
    s.el.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { val = options[+b.dataset.pick][0]; s.close(); }));
  });
}

// JSON из сети с ограничением по времени. Ошибка сервера — исключение, 404 — null
export async function fetchJson(url, ms = 12000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

// Масштабирует картинку или кадр видео на canvas и возвращает JPEG data URL
export function drawScaled(src, w, h, maxSide, quality = 0.85) {
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('Не удалось прочитать файл'));
    r.readAsDataURL(blob);
  });
}

// Сжимает фото перед отправкой в Gemini: длинная сторона до maxSide, JPEG
export function fileToJpegBase64(file, maxSide = 1400) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dataUrl = drawScaled(img, img.width, img.height, maxSide, 0.85);
      URL.revokeObjectURL(url);
      resolve(dataUrl.split(',')[1]);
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
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

// Сегментированный переключатель с капсулой, которая переезжает к выбранному пункту (как в нижнем меню)
export function segPill(root) {
  root.querySelectorAll('.seg').forEach((seg) => {
    if (seg.querySelector('.seg-pill')) return;
    const pill = document.createElement('span');
    pill.className = 'seg-pill'; pill.setAttribute('aria-hidden', 'true');
    seg.prepend(pill); seg.classList.add('has-pill');
    const move = (instant) => {
      const on = seg.querySelector('button.on');
      if (!on) return;
      if (instant) pill.style.transition = 'none';
      pill.style.width = on.offsetWidth + 'px';
      pill.style.transform = `translateX(${on.offsetLeft}px)`;
      if (instant) { void pill.offsetWidth; pill.style.transition = ''; }
    };
    move(true);
    requestAnimationFrame(() => move(true));
    new MutationObserver(() => move(false)).observe(seg, { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
}

// ---------- Свайп влево по строке: короткий — показать «Удалить», длинный — сразу удалить ----------
// Разметка: <div class="swipe-row"><button class="swipe-del" data-sdel>…</button><… class="sw-item">…</…></div>
const SW_OPEN = 84;
function closeSwipes(except) {
  document.querySelectorAll('.swipe-row.sw-open').forEach((r) => { if (r !== except) setSwipe(r, 0, true); });
}
function setSwipe(row, x, anim) {
  const e = row.querySelector('.sw-item');
  row.classList.toggle('sw-anim', !!anim);
  e.style.transform = x ? `translateX(${-x}px)` : '';
  row.style.setProperty('--sw', x + 'px');
  row.classList.toggle('sw-open', x >= SW_OPEN - 1);
  row.classList.toggle('sw-full', x > row.offsetWidth * 0.5);
}
// Нажатие на строку сразу после свайпа или при открытой кнопке только закрывает её
export function swipeBusy(item) {
  const row = item.closest('.swipe-row');
  if (!row) return false;
  if (row.classList.contains('sw-open') || item._swiped) { item._swiped = false; closeSwipes(); return true; }
  return false;
}
function swipeOut(row, onDelete) {
  if (row.classList.contains('sw-gone')) return;
  const e = row.querySelector('.sw-item');
  vibrate(18);
  row.classList.add('sw-anim', 'sw-gone');
  row.style.setProperty('--sw', row.offsetWidth + 'px');
  e.style.transform = `translateX(${-row.offsetWidth}px)`;
  row.style.height = row.offsetHeight + 'px';
  requestAnimationFrame(() => requestAnimationFrame(() => { row.style.height = '0px'; }));
  setTimeout(onDelete, 380);
}
export function bindSwipe(row, onDelete) {
  const item = row.querySelector('.sw-item');
  let x0 = 0, y0 = 0, base = 0, dx = 0, dir = null;
  row.addEventListener('touchstart', (ev) => {
    const t = ev.touches[0];
    x0 = t.clientX; y0 = t.clientY; dir = null; dx = 0;
    base = row.classList.contains('sw-open') ? SW_OPEN : 0;
    closeSwipes(row);
  }, { passive: true });
  row.addEventListener('touchmove', (ev) => {
    const t = ev.touches[0];
    const mx = t.clientX - x0, my = t.clientY - y0;
    if (!dir) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      dir = Math.abs(mx) > Math.abs(my) ? 'h' : 'v';
    }
    if (dir !== 'h') return;
    ev.preventDefault();
    row.classList.add('sw-drag');
    dx = Math.max(0, base - mx);
    const wasFull = row.classList.contains('sw-full');
    setSwipe(row, dx, false);
    if (!wasFull && row.classList.contains('sw-full')) vibrate(10);
  }, { passive: false });
  const end = () => {
    row.classList.remove('sw-drag');
    if (dir !== 'h') return;
    item._swiped = true;
    setTimeout(() => { item._swiped = false; }, 400);
    if (dx > row.offsetWidth * 0.5) return swipeOut(row, onDelete);
    setSwipe(row, dx > SW_OPEN * 0.55 ? SW_OPEN : 0, true);
  };
  row.addEventListener('touchend', end);
  row.addEventListener('touchcancel', end);
  row.querySelector('[data-sdel]').addEventListener('click', () => swipeOut(row, onDelete));
}
