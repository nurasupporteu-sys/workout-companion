// Перетаскивание с зажатием: зажали блок → он плавно «поднимается», тянем выше/ниже, соседи разъезжаются.
// Только перестановка (суперсеты собираются кнопкой). Внутрь чужого суперсета блок не встаёт —
// только до или после группы. Пока идёт перетаскивание, контейнер получает класс .reordering —
// карточки сворачиваются до заголовков. Все скачки раскладки сглажены приёмом FLIP.
import { uid, vibrate } from './util.js';

const HOLD_MS = 380;
const SLOP = 9;          // сдвиг пальца, после которого это уже прокрутка, а не зажатие
const NO_START = 'input, textarea, select, label, .tick, .fail, [data-noreorder]';
const EASE = 'cubic-bezier(.22, .9, .3, 1)';

// Плавно переводит блоки из прежних положений (before: top в пикселях экрана) в новые
function flip(els, before, ms = 320) {
  els.forEach((x, i) => {
    if (before[i] == null) return;
    const d = before[i] - x.getBoundingClientRect().top;
    x.style.transition = 'none';
    x.style.transform = d ? `translateY(${d}px)` : '';
  });
  void document.body.offsetHeight; // зафиксировать стартовое положение
  els.forEach((x) => {
    x.style.transition = `transform ${ms}ms ${EASE}`;
    x.style.transform = '';
  });
  setTimeout(() => els.forEach((x) => { if (!x.classList.contains('lifted')) x.style.transition = ''; }), ms + 40);
}

export function enableReorder(container, { item, scroller, onMove }) {
  let arm = null;        // зажатие, ещё не ставшее перетаскиванием
  let drag = null;       // активное перетаскивание

  const sc = () => scroller || document.scrollingElement;
  const scTop = () => sc().scrollTop;
  const items = () => [...container.querySelectorAll(item)];
  const point = (e) => (e.touches ? e.touches[0] || e.changedTouches[0] : e);

  function start(e) {
    if (drag || (e.touches && e.touches.length > 1) || (e.button !== undefined && e.button !== 0)) return;
    const el = e.target.closest(item);
    if (!el || !container.contains(el) || e.target.closest(NO_START)) return;
    const p = point(e);
    cancelArm();
    arm = { el, x0: p.clientX, y0: p.clientY, x: p.clientX, y: p.clientY };
    el.classList.add('arming');
    arm.timer = setTimeout(activate, HOLD_MS);
  }

  function cancelArm() {
    if (!arm) return;
    clearTimeout(arm.timer);
    arm.el.classList.remove('arming');
    arm = null;
  }

  function activate() {
    const { el, y } = arm;
    cancelArm();
    const list = items();
    const from = list.indexOf(el);
    if (from < 0 || list.length < 2) return;
    document.activeElement && document.activeElement.blur && document.activeElement.blur();

    const before = list.map((x) => x.getBoundingClientRect().top);
    const grab = y - before[from];
    container.classList.add('reordering');
    // после сворачивания ставим поднятый блок под палец
    let r = el.getBoundingClientRect();
    const g = Math.min(grab, r.height / 2);
    sc().scrollTop += r.top - (y - g);
    r = el.getBoundingClientRect();

    // снимок раскладки (координаты документа): по нему считаем место — без дрожания
    const s0 = scTop();
    const snap = list.map((x) => { const q = x.getBoundingClientRect(); return { top: q.top + s0, bottom: q.bottom + s0 }; });
    const gap = Math.max(0, snap[1].top - snap[0].bottom) || 10;
    const ss = list.map((x) => x.dataset.ss || '');

    drag = { el, list, from, g, y, baseTop: r.top, scroll0: s0, snap, ss, h: r.height + gap, to: null, raf: 0 };

    // соседи плавно съезжаются из прежних мест, сам блок плавно поднимается
    flip(list.filter((x) => x !== el), before.filter((_, i) => i !== from), 300);
    el.classList.remove('arming');
    el.style.transition = 'none';
    el.style.transform = `translateY(${before[from] - r.top}px)`;
    void el.offsetHeight;
    el.style.transition = `transform 200ms ${EASE}, scale 200ms ${EASE}, box-shadow 200ms ease`;
    el.classList.add('lifted');
    drag.lifting = Date.now() + 200;
    vibrate(12);
    update();
    loop();
  }

  // Позиция вставки 0..n по исходным индексам; внутрь чужого суперсета — нельзя
  function slotFor(yd) {
    const d = drag;
    const n = d.list.length;
    let to = n;
    for (let i = 0; i < n; i++) {
      if (i === d.from) continue;
      const sh = i > d.from ? -d.h : 0;
      if (yd < (d.snap[i].top + d.snap[i].bottom) / 2 + sh) { to = i; break; }
    }
    const idx = (k, dir) => { while (k >= 0 && k < n && k === d.from) k += dir; return k >= 0 && k < n ? k : -1; };
    const p = idx(to - 1, -1), nx = idx(to, 1);
    const own = d.ss[d.from];
    if (p >= 0 && nx >= 0 && d.ss[p] && d.ss[p] === d.ss[nx] && d.ss[p] !== own) {
      // ближайшая граница группы: начало или конец
      let a = p; while (a - 1 >= 0 && (a - 1 === d.from || d.ss[a - 1] === d.ss[p])) a--;
      if (a === d.from) a++;
      let b = nx; while (b + 1 < n && (b + 1 === d.from || d.ss[b + 1] === d.ss[p])) b++;
      if (b === d.from) b--;
      const mid = (d.snap[a].top + d.snap[b].bottom) / 2 + (a > d.from ? -d.h : 0);
      to = yd < mid ? a : b + 1;
    }
    return to;
  }

  function update() {
    const d = drag;
    const now = scTop();
    const lift = d.lifting && Date.now() < d.lifting;
    if (!lift && d.lifting) { d.lifting = 0; d.el.style.transition = `scale 200ms ${EASE}, box-shadow 200ms ease`; }
    d.el.style.transform = `translateY(${d.y - d.g - (d.baseTop - (now - d.scroll0))}px)`;
    const to = slotFor(d.y + now);
    if (to === d.to) return;
    d.to = to;
    d.list.forEach((x, i) => {
      if (i === d.from) return;
      const shift = (i > d.from ? -d.h : 0) + (i >= to ? d.h : 0);
      x.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  }

  // один кадр — одно обновление; плюс автопрокрутка у краёв
  function loop() {
    if (!drag) return;
    const s = sc();
    const top = scroller ? scroller.getBoundingClientRect().top : 0;
    const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
    const zone = 80;
    let v = 0;
    if (drag.y < top + zone) v = -Math.ceil((top + zone - drag.y) / 7);
    else if (drag.y > bottom - zone) v = Math.ceil((drag.y - (bottom - zone)) / 7);
    if (v) s.scrollTop += v;
    update();
    drag.raf = requestAnimationFrame(loop);
  }

  function move(e) {
    const p = point(e);
    if (arm) {
      arm.x = p.clientX; arm.y = p.clientY;
      if (Math.hypot(p.clientX - arm.x0, p.clientY - arm.y0) > SLOP) cancelArm();
      return;
    }
    if (!drag) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();            // чтобы не сработал свайп, закрывающий окно
    drag.y = p.clientY;
  }

  function end(e) {
    cancelArm();
    if (!drag) return;
    e && e.stopPropagation();
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.raf);
    // клик, который браузер пришлёт после отпускания, гасим
    const kill = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', kill, true);
    setTimeout(() => window.removeEventListener('click', kill, true), 60);

    const to = d.to == null || d.to === d.from || d.to === d.from + 1 ? null : d.to;
    // где блоки видны сейчас (с учётом сдвигов) — в новом порядке
    const order = d.list.map((_, i) => i);
    if (to != null) { order.splice(d.from, 1); order.splice(to > d.from ? to - 1 : to, 0, d.from); }
    const seen = d.list.map((x) => x.getBoundingClientRect().top);
    const before = order.map((i) => seen[i]);
    const newPos = order.indexOf(d.from);

    d.list.forEach((x) => { x.style.transition = 'none'; x.style.transform = ''; });
    d.el.classList.remove('lifted');
    container.classList.remove('reordering');
    if (to != null) { vibrate(8); onMove(d.from, to); }

    // после перерисовки: держим брошенный блок на месте пальца и плавно раскладываем остальные
    const fresh = [...document.querySelectorAll(item)].filter((x) => x.isConnected);
    const list = fresh.length === d.list.length ? fresh : d.list;
    const target = list[newPos];
    if (target) sc().scrollTop += target.getBoundingClientRect().top - before[newPos];
    flip(list, before, 340);
    if (target) {
      target.classList.add('settling');
      setTimeout(() => target.classList.remove('settling'), 360);
    }
  }

  container.addEventListener('touchstart', start, { passive: true });
  container.addEventListener('touchmove', move, { passive: false });
  container.addEventListener('touchend', end);
  container.addEventListener('touchcancel', end);
  container.addEventListener('mousedown', start);
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);
  container.addEventListener('contextmenu', (e) => { if (arm || drag) e.preventDefault(); });
  // снимаем оконные слушатели, когда контейнер исчезает из документа
  const gc = setInterval(() => {
    if (container.isConnected) return;
    clearInterval(gc);
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', end);
  }, 2000);
}

// ---------- Суперсеты в массиве упражнений с полем ss ----------

// Группа должна идти подряд; одиночки — не суперсет; разорванная группа делится на две
export function normalizeSS(list) {
  const seen = new Set();
  for (let i = 0; i < list.length;) {
    const id = list[i].ss;
    if (!id) { i++; continue; }
    let j = i;
    while (j + 1 < list.length && list[j + 1].ss === id) j++;
    if (j === i) list[i].ss = null;
    else if (seen.has(id)) { const nid = uid(); for (let k = i; k <= j; k++) list[k].ss = nid; }
    else seen.add(id);
    i = j + 1;
  }
  return list;
}

// Перестановка: to — позиция вставки в исходном массиве (0..length).
// Блок остаётся в своём суперсете, только если встал рядом с его участником.
export function moveItem(list, from, to) {
  const [it] = list.splice(from, 1);
  if (to > from) to--;
  list.splice(to, 0, it);
  const prev = list[to - 1], next = list[to + 1];
  if (!(it.ss && ((prev && prev.ss === it.ss) || (next && next.ss === it.ss)))) it.ss = null;
  return normalizeSS(list);
}
