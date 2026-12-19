// Перетаскивание с зажатием: зажали блок → он «поднимается», тянем выше/ниже.
// Отпустили между блоками — перестановка; поверх другого блока — объединение (суперсет).
// Пока идёт перетаскивание, контейнер получает класс .reordering — карточки сворачиваются до заголовков.
import { uid, vibrate } from './util.js';

const HOLD_MS = 380;
const SLOP = 9;          // сдвиг пальца, после которого это уже прокрутка, а не зажатие
const NO_START = 'input, textarea, select, label, .tick, .fail, [data-noreorder]';

export function enableReorder(container, { item, scroller, onMove, onMerge }) {
  let arm = null;        // { timer, x0, y0, el }
  let drag = null;       // состояние активного перетаскивания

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
    arm.timer = setTimeout(() => activate(), HOLD_MS);
  }

  function cancelArm() {
    if (!arm) return;
    clearTimeout(arm.timer);
    arm.el.classList.remove('arming');
    arm = null;
  }

  function activate() {
    const { el, x, y } = arm;
    cancelArm();
    const list = items();
    const from = list.indexOf(el);
    if (from < 0 || list.length < 2) return;
    const r0 = el.getBoundingClientRect();
    const grab = y - r0.top;
    document.activeElement && document.activeElement.blur && document.activeElement.blur();
    container.classList.add('reordering');
    el.classList.add('lifted');
    // после сворачивания ставим поднятый блок под палец
    let r = el.getBoundingClientRect();
    const g = Math.min(grab, r.height / 2);
    sc().scrollTop += r.top - (y - g);
    r = el.getBoundingClientRect();
    // снимок положений (в координатах документа): по нему считаем, куда бросать, — без дрожания
    const s0 = scTop();
    const snap = list.map((x) => { const q = x.getBoundingClientRect(); return { top: q.top + s0, bottom: q.bottom + s0 }; });
    const gap = Math.max(0, (snap[1].top - snap[0].bottom)) || 10;
    drag = { el, list, from, g, x, y, baseTop: r.top, scroll0: s0, snap, h: r.height + gap, target: null, raf: 0 };
    vibrate(12);
    update();
    loop();
  }

  function update() {
    const d = drag;
    const now = scTop();
    d.el.style.transform = `translateY(${d.y - d.g - (d.baseTop - (now - d.scroll0))}px) scale(1.03)`;
    // где палец относительно остальных блоков, как будто поднятого нет
    const yd = d.y + now;
    let to = d.list.length, merge = -1;
    for (let i = 0; i < d.list.length; i++) {
      if (i === d.from) continue;
      const sh = i > d.from ? -d.h : 0;
      const top = d.snap[i].top + sh, bottom = d.snap[i].bottom + sh;
      const edge = Math.min((bottom - top) * 0.26, 22);
      if (yd < top + edge) { to = i; break; }
      if (yd <= bottom - edge) { merge = i; break; }
    }
    d.target = merge >= 0 ? { type: 'merge', onto: merge }
      : to === d.from || to === d.from + 1 ? null : { type: 'move', to };
    // остальные блоки раздвигаются, освобождая место
    d.list.forEach((x, i) => {
      if (i === d.from) return;
      const shift = (i > d.from ? -d.h : 0) + (merge < 0 && i >= to ? d.h : 0);
      x.style.transform = shift ? `translateY(${shift}px)` : '';
      x.classList.toggle('drop-merge', i === merge);
    });
  }

  // автопрокрутка у краёв
  function loop() {
    if (!drag) return;
    const s = sc();
    const top = scroller ? scroller.getBoundingClientRect().top : 0;
    const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
    const zone = 80;
    let v = 0;
    if (drag.y < top + zone) v = -Math.ceil((top + zone - drag.y) / 6);
    else if (drag.y > bottom - zone) v = Math.ceil((drag.y - (bottom - zone)) / 6);
    if (v) { const before = s.scrollTop; s.scrollTop += v; if (s.scrollTop !== before) update(); }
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
    drag.x = p.clientX; drag.y = p.clientY;
    update();
  }

  function end(e) {
    cancelArm();
    if (!drag) return;
    e && e.stopPropagation();
    const { el, from, target, raf, list } = drag;
    cancelAnimationFrame(raf);
    drag = null;
    el.classList.remove('lifted');
    list.forEach((x) => { x.style.transform = ''; x.classList.remove('drop-merge'); });
    container.classList.remove('reordering');
    // клик, который браузер пришлёт после отпускания, гасим
    const kill = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', kill, true);
    setTimeout(() => window.removeEventListener('click', kill, true), 50);
    if (!target) return;
    vibrate(8);
    if (target.type === 'merge') onMerge(from, target.onto);
    else onMove(from, target.to);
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

// ---------- Логика суперсетов над массивом упражнений с полем ss ----------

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

// Перестановка: to — позиция вставки в исходном массиве (0..length)
export function moveItem(list, from, to) {
  const [it] = list.splice(from, 1);
  if (to > from) to--;
  list.splice(to, 0, it);
  const prev = list[to - 1], next = list[to + 1];
  if (prev && next && prev.ss && prev.ss === next.ss) it.ss = prev.ss;      // вставили внутрь суперсета
  else if (!(it.ss && ((prev && prev.ss === it.ss) || (next && next.ss === it.ss)))) it.ss = null; // вынесли из него
  return normalizeSS(list);
}

// Объединение: перетащенное становится в конец суперсета того, на кого его бросили
export function mergeItem(list, from, onto) {
  const it = list[from], target = list[onto];
  if (!target.ss || target.ss === it.ss) {
    // своя группа или новая пара: заводим id заново, чтобы не прихватить старых соседей
    const old = target.ss, nid = uid();
    list.forEach((x) => { if (old && x.ss === old && x !== it) x.ss = nid; });
    target.ss = nid;
  }
  list.splice(from, 1);
  let end = list.indexOf(target);
  while (end + 1 < list.length && list[end + 1].ss === target.ss) end++;
  list.splice(end + 1, 0, it);
  it.ss = target.ss;
  return normalizeSS(list);
}
