// Вкладка «Питание»: дневник, поиск продуктов, фото этикетки, штрих-код, оценка через Gemini.
import { state, save } from './store.js';
import { icon } from './icons.js';
import { BASE_FOODS } from './foods.js';
import { tr, trName } from './i18n.js';
import { streakButton, openStreak } from './streak.js';
import * as G from './gemini.js';
import {
  esc, uid, todayKey, parseKey, shiftKey, prettyDate, shortDate, num, r0, r1, fmt1,
  sheet, toast, fetchJson, pickPhoto, fileToJpegBase64, drawScaled, vibrate, bindSwipe, swipeBusy, segPill,
} from './util.js';

export const MEALS = [
  ['breakfast', 'Завтрак'],
  ['lunch', 'Обед'],
  ['dinner', 'Ужин'],
  ['snack', 'Перекус'],
];
// «Яйцо куриное (1 шт ≈ 55 г)» теперь просто «Яйцо куриное»: иначе вчерашнее яйцо не совпадёт с сегодняшним
for (const list of Object.values(state.diary)) for (const e of list) if (e.name === 'Яйцо куриное (1 шт ≈ 55 г)') e.name = 'Яйцо куриное';

const mealName = (k) => (MEALS.find((m) => m[0] === k) || [, ''])[1];

let day = todayKey();
let root = null;

// ---------- Подсчёт ----------
// Всё хранится на 100 г: значение × граммы / 100
export function calc(food, g) {
  const k = g / 100;
  return { kcal: food.kcal * k, p: food.p * k, f: food.f * k, c: food.c * k };
}
export function dayTotals(key) {
  const t = { kcal: 0, p: 0, f: 0, c: 0 };
  for (const e of state.diary[key] || []) {
    t.kcal += e.kcal; t.p += e.p; t.f += e.f; t.c += e.c;
  }
  return t;
}
export function addEntryOn(dateKey, meal, food, g, extra = {}) {
  const v = calc(food, g);
  const e = { id: uid(), meal, foodId: food.id, name: food.name, g, ...v, t: Date.now(), ...(food.src === 'ai' ? { approx: true } : {}), ...extra };
  (state.diary[dateKey] ||= []).push(e);
  save();
  return e;
}
function addEntry(meal, food, g, u) {
  return addEntryOn(day, meal, food, g, sizeData(u));
}

// ---------- Размер: штука или порция ----------
// Граммы — всегда основа расчёта. Размер { g: вес, k: 'pc' | 'por' } — способ их ввести. Он лежит в продукте
// (unitG, unitK; порция с упаковки — servingG), у встроенной базы — в настройках (0 — убран),
// а в записи — только если её ввели штуками или порциями.
const size = (g, k) => (num(g) > 0 ? { g: num(g), k: k === 'por' ? 'por' : 'pc' } : null);
export function unitOf(food) {
  if (!food) return null;
  const own = (state.settings.pieceG || {})[food.id];
  if (own != null) return typeof own === 'object' ? size(own.g, own.k) : size(own);
  return size(food.unitG, food.unitK) || size(food.servingG, 'por');
}
export const sizeOf = (e) => size(e.unitG, e.unitK);
export const sizeData = (u) => (u ? { unitG: u.g, unitK: u.k } : {});
export function setSize(food, u) {
  if (BASE_FOODS.some((f) => f.id === food.id)) (state.settings.pieceG ||= {})[food.id] = u ? { g: u.g, k: u.k } : 0;
  else for (const f of new Set([food, state.foods[food.id] || food])) {
    delete f.unitG; delete f.unitK; delete f.servingG;
    Object.assign(f, sizeData(u));
    if (f.recipe) delete f.recipe.pieces;       // иначе рецепт при сохранении вернул бы прежний вес
  }
  save();
}
const near = (n, step) => Math.abs(n / step - Math.round(n / step)) * step < 0.006;
export function pieces(g, u) {
  const n = u ? g / u.g : 0;
  return n > 0 && (near(n, .1) || near(n, .25)) ? r2(n) : 0;       // «1,37 шт» не показываем — тогда только граммы
}
const r2 = (n) => Math.round(n * 100) / 100;
const dec = (n) => (tr('шт') === 'шт' ? String(r2(n)).replace('.', ',') : String(r2(n)));
function unitWord(n, k) {
  if (k !== 'por') return 'шт';
  const a = n % 10, b = n % 100;
  return !Number.isInteger(n) ? 'порции' : a === 1 && b !== 11 ? 'порция' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'порции' : 'порций';
}
const countText = (g, u) => { const n = pieces(g, u); return n ? `${dec(n)} ${unitWord(n, u.k)}` : ''; };
export function portion(g, u) {
  const n = countText(g, u);
  return (n ? n + ' · ' : '') + `${r0(g)} г`;
}
export const sizeText = (u) => `1 ${unitWord(1, u.k)} — ${dec(u.g)} г`;
// В разметке строк размер хранится текстом «55:pc»
const sizeStr = (u) => (u ? `${u.g}:${u.k}` : '');
const sizeParse = (t) => { const [g, k] = String(t || '').split(':'); return size(g, k); };
// Количество по умолчанию: прошлое, одна штука или порция, иначе 100 г
function defPortion(food, g, u) {
  if (g) return { g, u: u || null };
  const one = unitOf(food);
  // мелочь вроде пельменей по одной не предлагаем, но если размер указали вы сами — предлагаем его
  return one && (one.g >= 30 || one.k === 'por' || state.foods[food.id]) ? { g: one.g, u: one } : { g: 100, u: null };
}

// Поля размера: «штука или порция», сколько их и сколько они весят. Есть в форме продукта и в меню «Размер порции»
function sizeFields(u, title) {
  const k = u ? u.k : 'pc';
  return `<div class="field size-box">${title ? `<span>${title}</span>` : ''}
    <div class="seg sm" data-sizek><button type="button" data-v="pc" class="${k === 'pc' ? 'on' : ''}">Штука</button><button type="button" data-v="por" class="${k === 'por' ? 'on' : ''}">Порция</button></div>
    <div class="pc-set"><input data-pn inputmode="decimal" value="1" aria-label="Количество"><span data-pw></span>
      <input data-pg inputmode="decimal" value="${u ? dec(u.g) : ''}" placeholder="—" aria-label="Сколько они весят, г"><span>г</span></div>
    <small class="pc-hint" data-ph></small></div>`;
}
// Возвращает функцию: размер, null (не указан) или undefined (указан не до конца — подсказка уже показана)
function wireSize(el) {
  const $ = (q) => el.querySelector(q), pn = $('[data-pn]'), pg = $('[data-pg]');
  const kind = () => $('[data-sizek] .on').dataset.v;
  const get = () => (num(pn.value) > 0 && num(pg.value) > 0 ? size(r2(num(pg.value) / num(pn.value)), kind()) : null);
  const upd = () => {
    const u = get();
    $('[data-pw]').textContent = kind() === 'por' ? 'порц. весят' : 'шт весят';
    $('[data-ph]').textContent = u && num(pn.value) !== 1 ? sizeText(u) : 'Можно сразу всю упаковку: 10 и 500 г';
  };
  [pn, pg].forEach((x) => { x.addEventListener('input', upd); x.addEventListener('focus', () => x.select()); });
  el.querySelectorAll('[data-sizek] button').forEach((b) => b.addEventListener('click', () => {
    el.querySelectorAll('[data-sizek] button').forEach((x) => x.classList.toggle('on', x === b));
    b.dispatchEvent(new Event('input', { bubbles: true }));      // форма считается изменённой
    upd();
  }));
  upd(); segPill(el);
  return () => {
    const u = get();
    if (u) return u;
    if (!pg.value.trim() && (num(pn.value) === 1 || !pn.value.trim())) return null;
    toast('Укажите и количество, и вес');
    return undefined;
  };
}
// Отдельное меню «Размер порции»: onDone получает новый размер или null
function sizeSheet(name, u, onDone) {
  const s = sheet(`
    <h2>Размер порции</h2>
    <p class="muted small" data-notr>${esc(name)}</p>
    ${sizeFields(u)}
    <button class="btn primary block" data-ok>Сохранить</button>
    ${u ? '<button class="btn danger-text block" data-none>Убрать размер</button>' : ''}`);
  const get = wireSize(s.el);
  s.el.querySelector('[data-ok]').addEventListener('click', () => {
    const v = get();
    if (v === undefined) return;
    if (!v && !u) return toast('Укажите вес');
    s.close(); onDone(v);
  });
  const none = s.el.querySelector('[data-none]');
  none && none.addEventListener('click', () => { s.close(); onDone(null); });
}

// ---------- Продукты ----------
function allFoods() {
  return [...Object.values(state.foods), ...BASE_FOODS];
}
export function foodById(id) {
  return state.foods[id] || BASE_FOODS.find((f) => f.id === id);
}
export function saveFood(data) {
  const id = data.id || 'u:' + uid();
  const food = {
    id, name: data.name.trim() || 'Без названия',
    kcal: r1(num(data.kcal)), p: r1(num(data.p)), f: r1(num(data.f)), c: r1(num(data.c)),
    src: data.src || 'user',
  };
  if (data.barcode) food.barcode = data.barcode;
  if (num(data.unitG) > 0) Object.assign(food, { unitG: r2(num(data.unitG)), unitK: data.unitK === 'por' ? 'por' : 'pc' });
  else if (num(data.servingG) > 0) food.servingG = num(data.servingG);
  if (data.recipe) food.recipe = data.recipe;
  state.foods[id] = food;
  save();
  return food;
}
const norm = (s) => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function searchFoods(q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored = [];
  for (const f of allFoods()) {
    const name = norm(f.name), hay = name + ' ' + norm(f.alt || '') + ' ' + norm(trName(f.name));
    if (!words.every((w) => hay.includes(w))) continue;
    let s = f.src === 'base' ? 0 : 10;               // свои продукты выше
    if (name.startsWith(words[0])) s += 5;
    if (name.includes(words[0])) s += 2;
    scored.push([s, f]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, 40).map((x) => x[1]);
}
// Недавние продукты; с meal — только те, что ели именно в этот приём пищи
function recentFoods(meal) {
  const seen = new Set(), out = [];
  const days = Object.keys(state.diary).sort().reverse().slice(0, 30);
  for (const d of days) {
    for (const e of [...state.diary[d]].reverse()) {
      if (meal && e.meal !== meal) continue;
      let f = foodById(e.foodId);
      // оценки Gemini в базе не лежат — собираем их прямо из записи
      if (!f && e.approx) f = Object.values(state.foods).find((x) => x.name === e.name);
      if (!f && e.approx && e.g > 0) f = { ...sizeData(sizeOf(e)), id: 'ai:' + e.name, name: e.name, src: 'ai', kcal: e.kcal / e.g * 100, p: e.p / e.g * 100, f: e.f / e.g * 100, c: e.c / e.g * 100 };
      const k = f ? f.id : e.foodId;
      if (seen.has(k)) continue;
      seen.add(k);
      if (f) {
        // прошлое количество — по нынешнему размеру: вес штуки могли поправить, а сам размер убрать
        const was = sizeOf(e), now = unitOf(f), same = was && now && was.k === now.k;
        out.push({ food: f, lastG: same ? e.g / was.g * now.g : e.g, lastU: same ? now : null });
      }
      if (out.length >= 15) return out;
    }
  }
  return out;
}

// ---------- Плавные изменения дневника ----------
// Экран перерисовывается целиком, поэтому запоминаем, что было видно, и после перерисовки
// показываем разницу: новые строки раскрываются, удалённые схлопываются, цифры и кольцо доезжают.
let shownDay = null;
const EASE = 'cubic-bezier(.32, .72, 0, 1)';
const CLOSED = { height: '0px', marginTop: '0px', borderTopWidth: '0px' };
const NUMS = '.ring-text b, .kcal-line b, .macro-top b, .meal-sum b';
// у каждой цифры постоянный адрес: приём пищи (или сводка) + номер внутри него
function numbers() {
  const out = new Map();
  [root.querySelector('.summary'), ...root.querySelectorAll('.meal')].forEach((box) =>
    box && box.querySelectorAll(NUMS).forEach((b, i) => out.set(`${box.dataset.meal || ''}|${i}`, b)));
  return out;
}
const firstNum = (el) => parseInt((/\d+/.exec(el.textContent) || [0])[0], 10);
function snapshot() {
  if (!root || shownDay !== day || !root.offsetHeight || !root.querySelector('.summary')) return null;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  return {
    rows: [...root.querySelectorAll('.meal')].flatMap((m) => [...m.querySelectorAll('.swipe-row[data-sw]')].map((row) => (
      { row, meal: m.dataset.meal, id: row.dataset.sw, h: row.offsetHeight, gone: row.classList.contains('sw-gone') }))),
    nums: new Map([...numbers()].map(([k, b]) => [k, firstNum(b)])),
    ring: getComputedStyle(root.querySelector('.ring-fg')).strokeDashoffset,
    side: root.querySelector('.ring-text span').textContent,
    bars: [...root.querySelectorAll('.macro .bar i')].map((i) => i.offsetWidth),
  };
}
function animateFrom(old) {
  // если закрывается шторка — ждём, пока она откроет дневник
  const delay = document.querySelector('.sheet-wrap') ? 200 : 0;
  const run = (el, frames, duration, wait = 0) => el.animate(frames, { duration, delay: delay + wait, easing: EASE, fill: 'backwards' });
  const key = (meal, id) => `${meal}|${id}`;
  const was = new Set(old.rows.map((r) => key(r.meal, r.id)));
  const now = new Map();
  root.querySelectorAll('.meal').forEach((m) => m.querySelectorAll('.swipe-row[data-sw]').forEach((row) => now.set(key(m.dataset.meal, row.dataset.sw), row)));

  let n = 0;
  now.forEach((row, k) => {
    if (was.has(k)) return;
    const wait = Math.min(n++, 6) * 50;
    run(row, [CLOSED, { height: row.offsetHeight + 'px' }], 420, wait);
    run(row.querySelector('.entry'), [{ opacity: 0, transform: 'translateY(-10px) scale(.94)' }, { opacity: 1, transform: 'none' }], 480, wait + 60);
  });
  old.rows.forEach((r, i) => {
    if (r.gone || now.has(key(r.meal, r.id))) return;   // смахнутая строка уже схлопнулась сама
    const box = root.querySelector(`.meal[data-meal="${r.meal}"] .meal-body > div`);
    const next = old.rows.slice(i + 1).find((x) => x.meal === r.meal && now.has(key(x.meal, x.id)));
    const ghost = r.row.cloneNode(true);
    ghost.classList.add('ghost');
    ghost.removeAttribute('data-sw'); ghost.setAttribute('aria-hidden', 'true');
    ghost.querySelector('.entry').removeAttribute('data-entry');
    box.insertBefore(ghost, next ? now.get(key(next.meal, next.id)) : null);
    run(ghost.querySelector('.entry'), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-28px) scale(.94)' }], 260).finished
      .then((a) => { a.effect.target.style.opacity = 0; }, () => {});
    const a = run(ghost, [{ height: r.h + 'px' }, CLOSED], 380, 70);
    a.onfinish = a.oncancel = () => ghost.remove();
  });

  const ring = root.querySelector('.ring-fg'), to = getComputedStyle(ring).strokeDashoffset;
  if (to !== old.ring) run(ring, [{ strokeDashoffset: old.ring }, { strokeDashoffset: to }], 700);
  root.querySelectorAll('.macro .bar i').forEach((b, i) => {
    if (b.offsetWidth !== old.bars[i]) run(b, [{ width: old.bars[i] + 'px' }, { width: b.offsetWidth + 'px' }], 700);
  });

  const tween = [];
  numbers().forEach((b, k) => {
    // подпись до перерисовки уже переведена, новая — ещё нет: сравниваем переведённые
    if (k === '|0' && tr(root.querySelector('.ring-text span').textContent) !== tr(old.side)) return;   // «осталось» ↔ «сверх нормы»
    const from = old.nums.get(k) || 0, end = firstNum(b);
    if (from !== end) tween.push({ b, from, end, text: tr(b.textContent) });
  });
  if (!tween.length) return;
  const draw = (p) => tween.forEach((t) => { t.b.textContent = p < 1 ? t.text.replace(/\d+/, Math.round(t.from + (t.end - t.from) * p)) : t.text; });
  const t0 = performance.now() + delay;
  const step = (t) => {
    if (!tween[0].b.isConnected) return;
    const p = Math.max(0, Math.min(1, (t - t0) / 600));
    draw(1 - (1 - p) ** 3);
    if (p < 1) requestAnimationFrame(step);
  };
  draw(0);
  requestAnimationFrame(step);
}

// ---------- Экран ----------
export function render(el) {
  // дневник могли ещё не открывать (запуск с другой вкладки, фото еды из «Ещё»)
  root = el || root || document.querySelector('.view[data-view="food"]');
  const old = snapshot();
  const goal = state.profile;
  const t = dayTotals(day);
  const left = goal.kcal - t.kcal;
  const pct = Math.min(1, t.kcal / (goal.kcal || 1));
  const C = 2 * Math.PI * 52;
  const entries = state.diary[day] || [];

  const bar = (label, val, target, cls) => `
    <div class="macro">
      <div class="macro-top"><span>${label}</span><span><b>${r0(val)}</b> / ${r0(target)} г</span></div>
      <div class="bar"><i class="${cls}" style="width:${Math.min(100, (val / (target || 1)) * 100)}%"></i></div>
    </div>`;

  root.innerHTML = `
    <header class="top island-hdr">
      <button class="icon-btn" data-day="-1" aria-label="Предыдущий день">${icon('chevL')}</button>
      ${streakButton()}
      <h1 class="day-title" data-today>${prettyDate(day)}</h1>
      <button class="icon-btn" data-cal aria-label="Выбрать день в календаре">
        <svg class="cal-ico" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>
      </button>
      <button class="icon-btn" data-day="1" aria-label="Следующий день">${icon('chevR')}</button>
    </header>

    <section class="card summary">
      <div class="ring">
        <svg viewBox="0 0 120 120">
          <circle cx="60" cy="60" r="52" class="ring-bg"/>
          <circle cx="60" cy="60" r="52" class="ring-fg ${left < 0 ? 'over' : ''}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}" transform="rotate(-90 60 60)"/>
        </svg>
        <div class="ring-text"><b>${r0(Math.abs(left))}</b><span>${left >= 0 ? 'осталось' : 'сверх нормы'}</span></div>
      </div>
      <div class="summary-side">
        <div class="kcal-line"><b>${r0(t.kcal)}</b> из ${r0(goal.kcal)} ккал</div>
        ${bar('Белки', t.p, goal.p, 'p')}
        ${bar('Жиры', t.f, goal.f, 'f')}
        ${bar('Углеводы', t.c, goal.c, 'c')}
      </div>
    </section>

    ${MEALS.map(([k, label]) => {
      const list = entries.filter((e) => e.meal === k);
      const sum = list.reduce((a, e) => a + e.kcal, 0);
      const mp = list.reduce((a, e) => a + e.p, 0), mf = list.reduce((a, e) => a + e.f, 0), mc = list.reduce((a, e) => a + e.c, 0);
      const folded = !!(state.settings.mealsFolded || {})[k];
      return `<section class="card meal${folded ? ' folded' : ''}${list.length ? '' : ' empty'}" data-meal="${k}">
        <div class="meal-head"><button class="meal-fold" data-fold="${k}" aria-expanded="${!folded}"><h2>${label}</h2>${list.length ? `<span class="fold-chev">${icon('chevR')}</span>` : ''}</button><span class="muted meal-sum">${list.length ? `<b>${r0(sum)} ккал</b><small>Б: <b class="mp">${r0(mp)}</b> · Ж: <b class="mf">${r0(mf)}</b> · У: <b class="mc">${r0(mc)}</b></small>` : ''}</span>
          <button class="add-btn" data-add="${k}" aria-label="Добавить в ${label}">+</button></div>
        <div class="meal-body"><div>
        ${list.map((e) => `<div class="swipe-row" data-sw="${e.id}"><button class="swipe-del" data-sdel tabindex="-1" aria-label="Удалить">${icon('trash')}</button><button class="entry sw-item" data-entry="${e.id}">
            <span class="entry-name">${esc(e.name)}${e.approx ? ' <em class="tag">≈</em>' : ''}
              <small class="entry-macros"><span>Б: <b class="mp">${fmt1(e.p)}</b></span><span>Ж: <b class="mf">${fmt1(e.f)}</b></span><span>У: <b class="mc">${fmt1(e.c)}</b></span></small></span>
            <span class="entry-g">${countText(e.g, sizeOf(e)) ? `${countText(e.g, sizeOf(e))}<small>${r0(e.g)} г</small>` : `${r0(e.g)} г`}</span>
            <span class="entry-k">${r0(e.kcal)}</span>
          </button></div>`).join('')}
        </div></div>
      </section>`;
    }).join('')}

    <section class="card">
      <h2>Неделя</h2>
      ${weekChart()}
    </section>`;

  root.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => {
    day = shiftKey(day, +b.dataset.day); render();
  }));
  root.querySelector('[data-today]').addEventListener('click', () => { day = todayKey(); render(); });
  root.querySelector('[data-cal]').addEventListener('click', openCalendar);
  root.querySelector('[data-streak]').addEventListener('click', openStreak);
  root.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
    openAdd(b.dataset.add);
  }));
  // Свернуть/развернуть приём пищи (запоминается)
  root.querySelectorAll('[data-fold]').forEach((b) => b.addEventListener('click', () => {
    const sec = b.closest('.meal');
    if (sec.classList.contains('empty')) return;
    setFold(b.dataset.fold, !sec.classList.contains('folded'));
  }));
  function setFold(k, on) {
    const f = (state.settings.mealsFolded ||= {});
    if (!!f[k] === on) return;
    f[k] = on; save();
    const sec = root.querySelector(`.meal[data-meal="${k}"]`);
    sec.classList.toggle('folded', on);
    sec.querySelector('[data-fold]').setAttribute('aria-expanded', String(!on));
  }
  root.querySelectorAll('[data-entry]').forEach((b) => b.addEventListener('click', (ev) => {
    if (swipeBusy(b)) { ev.preventDefault(); return; }
    openEntry(b.dataset.entry);
  }));
  root.querySelectorAll('.swipe-row').forEach((row) => bindSwipe(row, () => deleteEntry(row.dataset.sw)));
  shownDay = day;
  if (old) animateFrom(old);
}

function weekChart() {
  const days = Array.from({ length: 7 }, (_, i) => shiftKey(day, i - 6));
  const vals = days.map((d) => dayTotals(d).kcal);
  const goal = state.profile.kcal || 1;
  const max = Math.max(goal * 1.15, ...vals);
  const filled = vals.filter((v) => v > 0);
  const avg = filled.length ? filled.reduce((a, b) => a + b, 0) / filled.length : 0;
  const H = 110, W = 300, bw = 28, gap = (W - bw * 7) / 6;
  const gy = H - (goal / max) * H;
  return `<svg class="week" viewBox="0 0 ${W} ${H + 20}">
    ${vals.map((v, i) => {
      const h = (v / max) * H;
      return `<rect x="${i * (bw + gap)}" y="${H - h}" width="${bw}" height="${h}" rx="5" class="${v > goal * 1.05 ? 'over' : v >= goal * 0.9 ? 'ok' : 'under'}"/>
        <text x="${i * (bw + gap) + bw / 2}" y="${H + 15}" text-anchor="middle">${shortDate(days[i])}</text>`;
    }).join('')}
    <line x1="0" x2="${W}" y1="${gy}" y2="${gy}" class="goal-line"/>
  </svg>
  <p class="muted small">Средне за дни с записями: <b>${r0(avg)}</b> ккал · цель ${r0(goal)}</p>`;
}

// ---------- Запись: изменить / удалить ----------
// Что было в этом приёме пищи накануне, кроме того, что сегодня уже записано
function yesterdayMeal(meal) {
  const of = (k) => (state.diary[k] || []).filter((e) => e.meal === meal);
  const now = of(day);
  // сначала вычитаем точные совпадения, потом — то же самое с другой порцией
  const minus = (list, same) => list.filter((e) => {
    const i = now.findIndex((x) => same(x, e));
    if (i >= 0) now.splice(i, 1);
    return i < 0;
  });
  return minus(minus(of(shiftKey(day, -1)), (x, e) => x.name === e.name && x.g === e.g), (x, e) => x.name === e.name);
}
// Та же запись с другой порцией
function withGrams(e, { g, u }) {
  if (!(e.g > 0)) return e;
  const k = g / e.g;
  return { ...e, g, unitG: u ? u.g : undefined, unitK: u ? u.k : undefined, kcal: e.kcal * k, p: e.p * k, f: e.f * k, c: e.c * k };
}
// Копирует выбранные вчерашние записи в открытый день
function repeatEntries(items) {
  (state.diary[day] ||= []).push(...items.map((e) => ({ ...e, id: uid(), t: Date.now() })));
  save();
}

// Свайп влево по еде: удаление с возможностью отменить
function deleteEntry(id) {
  const d = day, list = state.diary[d] || [];
  const idx = list.findIndex((x) => x.id === id);
  if (idx < 0) return render();
  const removed = list[idx];
  state.diary[d] = list.filter((x) => x.id !== id);
  save(); render();
  toast(`Удалено: ${removed.name}`, 5000, {
    action: 'Отменить',
    onAction: () => {
      const cur = state.diary[d] || [];
      if (cur.some((x) => x.id === id)) return;
      cur.splice(Math.min(idx, cur.length), 0, removed);
      state.diary[d] = cur; save(); render();
    },
  });
}

function openEntry(id) {
  const list = state.diary[day] || [];
  const e = list.find((x) => x.id === id);
  if (!e) return;
  // считаем от самой записи, а не от продукта: его могли с тех пор поправить, а история меняться не должна
  const food = foodById(e.foodId);
  const per100 = { ...(e.g > 0
    ? { kcal: (e.kcal / e.g) * 100, p: (e.p / e.g) * 100, f: (e.f / e.g) * 100, c: (e.c / e.g) * 100 }
    : food ? { kcal: food.kcal, p: food.p, f: food.f, c: food.c } : { kcal: 0, p: 0, f: 0, c: 0 }) };
  const s = sheet(`
    ${amountHead(e.name)}
    <label class="field"><span>Приём пищи</span>
      <select data-meal>${MEALS.map(([k, l]) => `<option value="${k}" ${k === e.meal ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </label>
    <button class="btn primary block" data-save>Сохранить</button>
    <button class="btn danger-text block" data-del>Удалить запись</button>`);
  const amount = wireAmount(s.el, { name: e.name, food: per100, target: food, g: e.g, u: sizeOf(e) });
  s.el.querySelector('[data-save]').addEventListener('click', () => {
    const a = amount();
    if (!a) return;
    delete e.unitG; delete e.unitK;
    Object.assign(e, sizeData(a.u));
    const { g } = a;
    Object.assign(e, { g, meal: s.el.querySelector('[data-meal]').value }, calc(per100, g));
    save(); s.close(); render();
  });
  s.el.querySelector('[data-del]').addEventListener('click', () => {
    s.close(); deleteEntry(id);
  });
}

// Заголовок с «⋯» (размер порции) и ввод количества с живым пересчётом: граммами, а если размер известен —
// ещё и штуками или порциями. food — КБЖУ на 100 г, target — продукт, чей размер меняет «⋯» (null — только эта запись)
const amountHead = (name) => `<div class="amt-head"><h2>${esc(name)}</h2><button class="icon-btn sm" data-size aria-label="Размер порции">${icon('more')}</button></div><div data-amount></div>`;
function wireAmount(el, { name, food, target, g, u, onSize }) {
  const box = el.querySelector('[data-amount]');
  const $ = (q) => box.querySelector(q);
  let one = u || unitOf(target || food), byOne = !!u, grams = g;
  const draw = () => {
    box.innerHTML = `
      <p class="muted small">На 100 г: ${r0(food.kcal)} ккал · Б: ${fmt1(food.p)} · Ж: ${fmt1(food.f)} · У: ${fmt1(food.c)}</p>
      ${one ? `<div class="seg sm" data-amt><button data-v="g" class="${byOne ? '' : 'on'}">Граммы</button><button data-v="one" class="${byOne ? 'on' : ''}">${one.k === 'por' ? 'Порции' : 'Штуки'}</button></div>` : ''}
      <div data-box="g" ${byOne ? 'hidden' : ''}>
        <label class="field big"><span>Сколько съели, г</span>
          <input data-g type="text" inputmode="decimal" value="${r1(grams)}" autocomplete="off"></label>
        <div class="chips">${[50, 100, 150, 200, 250, 300].map((c) => `<button class="chip" data-chip="${c}">${c} г</button>`).join('')}</div>
      </div>
      ${one ? `<div data-box="one" ${byOne ? '' : 'hidden'}>
        <div class="field big"><span>${one.k === 'por' ? 'Сколько съели порций' : 'Сколько съели, шт'}</span>
          <div class="st-row"><button class="st-btn" data-pcstep="-1" aria-label="Меньше">−</button>
            <input data-n type="text" inputmode="decimal" value="${byOne ? dec(grams / one.g) : 1}" autocomplete="off" aria-label="Количество">
            <button class="st-btn" data-pcstep="1" aria-label="Больше">+</button></div></div>
        <p class="pc-more">${sizeText(one)}</p>
      </div>` : ''}
      <div class="calc-out" data-out></div>`;
    const inp = $('[data-g]'), n = $('[data-n]');
    const upd = () => {
      grams = byOne ? num(n.value) * one.g : num(inp.value);
      const v = calc(food, grams);
      $('[data-out]').innerHTML = `<b>${r0(v.kcal)}</b> ккал ${byOne ? `<span>${r0(grams)} г</span>` : ''}<span>Б: ${fmt1(v.p)}</span><span>Ж: ${fmt1(v.f)}</span><span>У: ${fmt1(v.c)}</span>`;
    };
    [inp, n].forEach((x) => { if (x) { x.addEventListener('input', upd); x.addEventListener('focus', () => x.select()); } });
    box.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => { inp.value = b.dataset.chip; upd(); }));
    box.querySelectorAll('[data-pcstep]').forEach((b) => b.addEventListener('click', () => {
      const v = num(n.value), up = +b.dataset.pcstep > 0;
      // ½ → 1 → 2 → 3…; ниже половины кнопкой не опускаемся
      n.value = dec(up ? (v < 1 ? (v < .5 ? .5 : 1) : v + 1) : (v > 1 ? Math.max(1, v - 1) : .5));
      vibrate(10); upd();
    }));
    box.querySelectorAll('[data-amt] button').forEach((b) => b.addEventListener('click', () => {
      const to = b.dataset.v === 'one';
      if (to === byOne) return;
      if (to) n.value = dec(Math.max(.5, Math.round(num(inp.value) / one.g * 2) / 2));
      else if (grams > 0) inp.value = r1(grams);
      byOne = to;
      box.querySelectorAll('[data-amt] button').forEach((x) => x.classList.toggle('on', x === b));
      box.querySelectorAll('[data-box]').forEach((x) => { x.hidden = (x.dataset.box === 'one') !== byOne; });
      upd();
    }));
    upd(); segPill(box);
  };
  draw();
  el.querySelector('[data-size]').addEventListener('click', () => sizeSheet(name, one, (v) => {
    if (target) { setSize(target, v); onSize && onSize(); }
    // введённое число штук сохраняется; граммы — тоже, а стандартные 100 г заменяются одной штукой
    if (!v) byOne = false;
    else if (byOne) grams = (num($('[data-n]').value) || 1) * v.g;
    else if (pieces(grams, v) || grams === 100) { byOne = true; grams = pieces(grams, v) ? grams : v.g; }
    one = v;
    draw();
    toast(v ? 'Размер сохранён' : 'Размер убран');
  }));
  // { g, u } или null (тогда уже показано, чего не хватает)
  return () => {
    if (grams > 0) return { g: grams, u: byOne ? one : null };
    toast(byOne ? 'Введите количество' : 'Введите граммы');
    return null;
  };
}

// Шторка «сколько граммов», затем запись в дневник
function askAmount(meal, food, g0, u0) {
  const { g, u } = defPortion(food, g0, u0);
  const s = sheet(`
    ${amountHead(food.name)}
    <button class="btn primary block" data-ok>Добавить в «${mealName(meal)}»</button>`);
  const amount = wireAmount(s.el, { name: food.name, food, target: food, g, u });
  s.el.querySelector('[data-ok]').addEventListener('click', () => {
    const a = amount();
    if (!a) return;
    const d = day, e = addEntry(meal, food, a.g, a.u);
    vibrate(); s.close(); render(); toastAdded('Добавлено', d, [e.id]);
  });
}
// «Добавлено» с кнопкой «Отменить»
function toastAdded(text, d, ids, onUndo) {
  const added = new Set(ids);
  toast(text, 5000, {
    action: 'Отменить',
    onAction: () => { state.diary[d] = (state.diary[d] || []).filter((e) => !added.has(e.id)); onUndo && onUndo(); save(); render(); },
  });
}

// ---------- Добавление ----------
// Универсальный выбор продукта (используется и для рецептов)
const aiCache = new Map();    // оценки Gemini из «Недавних»
const offCache = new Map();   // продукты, найденные в Open Food Facts, до сохранения в базу

export function pickFood({ title, onPick, allowTools = true, meal, multi, repeat }) {
  // multi — режим отметок: «+» и выбор граммов только отмечают продукт, добавление — одной кнопкой внизу
  const sel = new Map();        // id → { food, g, u }
  let committed = false;
  const yest = repeat ? repeat.items : [], many = yest.length > 1;
  const repSel = new Set();     // id отмеченных записей из «Как вчера»
  const repG = new Map();       // id → изменённая порция
  const repNow = (e) => (repG.has(e.id) ? withGrams(e, repG.get(e.id)) : e);
  const repItems = () => yest.filter((e) => repSel.has(e.id)).map(repNow);
  const kcalOf = (list) => list.reduce((a, e) => a + e.kcal, 0);
  const count = () => sel.size + repSel.size;
  const s = sheet(`
    <h2>${esc(title)}</h2>
    <input class="search" data-q type="search" placeholder="Поиск продукта" autocomplete="off">
    ${allowTools ? `<div class="tools">
      <button class="tool" data-tool="label"><span class="mi" style="--c:#ff9f0a"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M8.5 9h7M8.5 12h7M8.5 15h4"/></svg></span>Фото этикетки</button>
      <button class="tool" data-tool="barcode"><span class="mi" style="--c:#0a84ff"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M8 8.5v7M10.5 8.5v7M13 8.5v7M16 8.5v7"/></svg></span>Штрих-код</button>
      <button class="tool" data-tool="custom"><span class="mi" style="--c:#34c759"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 5.5l3 3L9 18H6v-3z"/><path d="M13.5 7.5l3 3"/></svg></span>Свой продукт</button>
      <button class="tool" data-tool="text"><span class="mi" style="--c:#bf5af2"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5l1.6 4.4L18 10.5l-4.4 1.6L12 16.5l-1.6-4.4L6 10.5l4.4-1.6z"/><path d="M18 15.5v3.5M16.25 17.25h3.5"/></svg></span>Описать</button>
    </div>` : ''}
    ${yest.length ? `<div class="repeat-box" data-rep>
      <div class="rep-head">
        <button class="rep-main" data-repopen ${many ? 'aria-expanded="false"' : ''}>
          <span class="mi" style="--c:#30b0c7"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12a7 7 0 1 0 2.2-5.1L5 9"/><path d="M5 4.8V9h4.2"/><path d="M12 8.5V12l2.4 1.6"/></svg></span>
          <span class="rep-txt"><b>Как вчера${many ? icon('chevR') : ''}</b><small data-notr data-repnames>${esc(yest.map((e) => e.name).join(', '))}</small></span>
          <span class="rep-k" data-repk></span>
        </button>
        <button class="qa-btn" data-repall aria-label="Отметить всё">${icon('plus', 'qa-plus')}${icon('check', 'qa-check')}</button>
      </div>
      ${many ? `<div class="rep-body"><div>${yest.map((e) => `<div class="rep-item" data-repitem="${e.id}">
        <button class="rep-pick" data-reppick tabindex="-1"><span class="rep-txt"><b data-notr>${esc(e.name)}</b><small data-repinfo></small></span></button>
        <button class="qa-btn" data-repqa aria-pressed="false" aria-label="Отметить" tabindex="-1">${icon('plus', 'qa-plus')}${icon('check', 'qa-check')}</button></div>`).join('')}</div></div>` : ''}
    </div>` : ''}
    ${multi ? `<div class="mini-bar" data-minibar hidden><button class="btn primary block" data-commit></button></div>` : ''}
    <div data-list class="food-list"></div>
    ${multi ? `<div class="qa-bar" data-qabar hidden><button class="btn primary block" data-commit></button></div>` : ''}`, {
    tall: true,
    onClose: () => { if (multi && count() && !committed) toast('Отметки сброшены'); },
  });
  const list = s.el.querySelector('[data-list]');
  const q = s.el.querySelector('[data-q]');
  const mini = compactSheet(s.el, list, q, () => updBar());
  const getFood = (id) => foodById(id) || offCache.get(id) || aiCache.get(id);

  const row = (f, g, u) => `<button class="food-row" data-id="${esc(f.id)}" ${g ? `data-lastg="${g}" data-lastu="${sizeStr(u)}"` : ''}>
      <span class="fr-name">${esc(f.name)}${f.src === 'recipe' ? ' <em class="tag">рецепт</em>' : f.src === 'ai' ? ' <em class="tag">≈</em>' : f.src !== 'base' ? ' <em class="tag">моё</em>' : ''}</span>
      <span class="fr-meta">${r0(f.kcal)} ккал · Б: ${fmt1(f.p)} Ж: ${fmt1(f.f)} У: ${fmt1(f.c)}${g ? ` · было ${portion(g, u)}` : ''}</span>
    </button>`;
  // Строка с «+»: отметить продукт (порция — прошлая, порция с упаковки или 100 г)
  const qaRow = (f, g0, u0) => {
    const { g, u } = sel.get(f.id) || defPortion(f, g0, u0), on = sel.has(f.id), v = calc(f, g);
    return `<div class="food-row has-qa${on ? ' sel' : ''}" data-row="${esc(f.id)}">
      <button class="fr-main" data-id="${esc(f.id)}" data-lastg="${g}" data-lastu="${sizeStr(u)}">
        <span class="fr-name">${esc(f.name)}${f.src === 'recipe' ? ' <em class="tag">рецепт</em>' : f.src === 'off' ? ' <em class="tag">OFF</em>' : f.src === 'ai' ? ' <em class="tag">≈</em>' : f.src !== 'base' ? ' <em class="tag">моё</em>' : ''}</span>
        <span class="fr-meta"><b class="qa-g">${portion(g, u)}</b> · ${r0(v.kcal)} ккал · Б: ${fmt1(v.p)} Ж: ${fmt1(v.f)} У: ${fmt1(v.c)}</span>
      </button>
      <button class="qa-btn${on ? ' ok' : ''}" data-qa="${esc(f.id)}" data-g="${g}" data-u="${sizeStr(u)}" aria-label="Отметить ${portion(g, u)}">${icon('plus', 'qa-plus')}${icon('check', 'qa-check')}</button>
    </div>`;
  };
  const R = multi ? qaRow : row;

  const updBar = () => {
    if (!multi) return;
    // в мини-меню «Добавить» стоит сразу под «Как вчера», в раскрытом — прилипает к низу
    const small = mini.compact();
    const bar = s.el.querySelector(small ? '[data-minibar]' : '[data-qabar]');
    s.el.querySelector(small ? '[data-qabar]' : '[data-minibar]').hidden = true;
    const kcal = [...sel.values()].reduce((a, x) => a + calc(x.food, x.g).kcal, 0) +
      kcalOf(repItems());
    const show = count() > 0;
    if (show && bar.hidden) { bar.hidden = false; bar.classList.remove('in'); void bar.offsetWidth; bar.classList.add('in'); }
    if (!show) bar.hidden = true;
    bar.querySelector('[data-commit]').innerHTML = `Добавить ${count()} · ${r0(kcal)} ккал`;
    mini.fit();
  };
  // перерисовать все строки этого продукта (он может быть и в «Недавних», и в поиске)
  const redrawRow = (id, pop) => {
    s.el.querySelectorAll(`[data-row="${CSS.escape(id)}"]`).forEach((el) => {
      const f = getFood(id);
      const tmp = document.createElement('div');
      const last = el.querySelector('[data-lastg]').dataset;
      tmp.innerHTML = qaRow(f, num(last.lastg), sizeParse(last.lastu));
      const n = tmp.firstElementChild;
      el.replaceWith(n);
      if (pop) n.querySelector('.qa-btn').classList.add('pop');
      // подсветка плавно включается/выключается и дальше просто горит
      const was = el.classList.contains('sel');
      if (was !== n.classList.contains('sel')) {
        const b = n.querySelector('.qa-btn');
        n.classList.toggle('sel', was); b.classList.toggle('ok', was); void n.offsetWidth;
        n.classList.toggle('sel', !was); b.classList.toggle('ok', !was);
      }
    });
    updBar();
  };
  const toggle = (f, g, u) => {
    if (sel.has(f.id)) sel.delete(f.id); else sel.set(f.id, { food: f, g, u });
    vibrate(10);
    redrawRow(f.id, true);
  };
  // Нажатие на сам продукт: граммы → «Отметить» (в обычном режиме — сразу onPick)
  const askMark = (f, g, u) => {
    const on = sel.get(f.id);
    askGrams(f, f, on || defPortion(f, g, u), !!on,
      (a) => { sel.set(f.id, { food: f, ...a }); redrawRow(f.id, true); },
      () => { sel.delete(f.id); redrawRow(f.id, false); });
  };
  // Порция записи из «Как вчера»: считаем от самой записи, она может отличаться от продукта в базе
  const askRepeat = (e) => {
    if (!(e.g > 0)) return repToggle(e.id);
    const k = 100 / e.g, food = foodById(e.foodId);
    askGrams({ name: e.name, kcal: e.kcal * k, p: e.p * k, f: e.f * k, c: e.c * k }, food, { g: repNow(e).g, u: sizeOf(repNow(e)) }, repSel.has(e.id),
      (a) => { repG.set(e.id, a); repSel.add(e.id); drawRep(); },
      () => { repSel.delete(e.id); drawRep(); });
  };
  const askGrams = (f, target, { g, u }, on, onOk, onUnmark) => {
    const a = sheet(`
      ${amountHead(f.name)}
      <button class="btn primary block" data-ok>${on ? 'Сохранить' : 'Добавить'}</button>
      ${on ? '<button class="btn danger-text block" data-unmark>Убрать отметку</button>' : ''}`);
    const amount = wireAmount(a.el, { name: f.name, food: f, target, g, u, onSize: () => foodById(target.id) && draw() });
    a.el.querySelector('[data-ok]').addEventListener('click', () => {
      const v = amount();
      if (!v) return;
      vibrate(10); a.close(); onOk(v);
    });
    const un = a.el.querySelector('[data-unmark]');
    un && un.addEventListener('click', () => { a.close(); onUnmark(); });
  };
  const commit = () => {
    const n = count();
    if (!n) return 0;
    if (repSel.size) { repeat.add(repItems()); repSel.clear(); }
    for (const { food, g, u } of sel.values()) multi.add(food.src === 'off' && !foodById(food.id) ? saveFood(food) : food, g, u);
    sel.clear(); committed = true;
    return n;
  };

  const draw = () => {
    const text = q.value.trim();
    if (!text) {
      const rec = recentFoods(meal);
      rec.forEach((r) => r.food.src === 'ai' && aiCache.set(r.food.id, r.food));
      const mine = Object.values(state.foods).filter((f) => !rec.some((r) => r.food.id === f.id)).slice(0, 30);
      list.innerHTML = (rec.length ? `<h3>Недавние${multi ? '<small>«+» — отметить, затем добавить всё разом</small>' : ''}</h3>${rec.map((r) => R(r.food, r.lastG, r.lastU)).join('')}` : '') +
        (mine.length ? `<h3>Мои продукты</h3>${mine.map((f) => R(f)).join('')}` : '') +
        (!rec.length && !mine.length ? '<p class="muted center">Начните вводить название. В базе есть основные продукты; чего нет — сфоткайте этикетку.</p>' : '');
    } else {
      const res = searchFoods(text);
      list.innerHTML = (res.length ? res.map((f) => R(f)).join('') : '<p class="muted center">В базе не нашлось.</p>') +
        `<button class="btn ghost block" data-off>Искать «${esc(text)}» в Open Food Facts</button>`;
      list.querySelector('[data-off]').addEventListener('click', () => searchOFF(text, list, R, () => list.isConnected && q.value.trim() === text));
    }
  };
  list.addEventListener('click', (ev) => {
    const qa = ev.target.closest('[data-qa]');
    if (qa) { const f = getFood(qa.dataset.qa); f && toggle(f, num(qa.dataset.g), sizeParse(qa.dataset.u)); return; }
    const b = ev.target.closest('[data-id]');
    if (!b) return;
    const f = getFood(b.dataset.id);
    if (!f) return;
    const g = b.dataset.lastg ? num(b.dataset.lastg) : null, u = sizeParse(b.dataset.lastu);
    if (multi) return askMark(f, g, u);
    s.close();
    onPick(f.src === 'off' && !foodById(f.id) ? saveFood(f) : f, g, u);
  });
  q.addEventListener('input', draw);
  // «Как вчера»: «+» отмечает всё, нажатие на строку раскрывает список. В списке «+» отмечает один продукт,
  // нажатие на сам продукт — выбор порции, как у обычной еды
  let drawRep = () => {}, repToggle = () => {};
  const rep = s.el.querySelector('[data-rep]');
  if (rep) {
    const setOk = (b, on, pop) => {
      b.classList.toggle('ok', on);
      if (pop) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
    };
    drawRep = () => {
      const n = repSel.size, all = n === yest.length;
      rep.classList.toggle('sel', all);   // весь блок зелёный, только когда отмечено всё
      const ab = rep.querySelector('[data-repall]');
      setOk(ab, all, ab.classList.contains('ok') !== all);
      rep.querySelector('[data-repk]').textContent = n && !all ? `${n} из ${yest.length}` : `${r0(kcalOf(yest.map(repNow)))} ккал`;
      if (!many) rep.querySelector('[data-repnames]').textContent = `${yest[0].name} · ${tr(portion(repNow(yest[0]).g, sizeOf(repNow(yest[0]))))}`;
      rep.querySelectorAll('[data-repitem]').forEach((it) => {
        const on = repSel.has(it.dataset.repitem), e = repNow(yest.find((x) => x.id === it.dataset.repitem));
        it.querySelector('[data-repinfo]').innerHTML = `<b class="qa-g">${portion(e.g, sizeOf(e))}</b> · ${r0(e.kcal)} ккал`;
        if (it.classList.contains('sel') === on) return;
        it.classList.toggle('sel', on);
        const b = it.querySelector('.qa-btn');
        b.setAttribute('aria-pressed', on); setOk(b, on, true);
      });
      updBar();
    };
    const markAll = () => {
      const all = repSel.size === yest.length;
      yest.forEach((e) => (all ? repSel.delete(e.id) : repSel.add(e.id)));
      vibrate(10); drawRep();
    };
    rep.querySelector('[data-repall]').addEventListener('click', markAll);
    rep.querySelector('[data-repopen]').addEventListener('click', (ev) => {
      if (!many) return askRepeat(yest[0]);
      const open = rep.classList.toggle('open');
      ev.currentTarget.setAttribute('aria-expanded', open);
      rep.querySelectorAll('.rep-item button').forEach((b) => (b.tabIndex = open ? 0 : -1));
      mini.expand();
    });
    repToggle = (id) => {
      if (!repSel.delete(id)) repSel.add(id);
      vibrate(10); drawRep();
    };
    rep.querySelectorAll('[data-repitem]').forEach((it) => {
      const id = it.dataset.repitem;
      it.querySelector('[data-repqa]').addEventListener('click', () => repToggle(id));
      it.querySelector('[data-reppick]').addEventListener('click', () => askRepeat(yest.find((e) => e.id === id)));
    });
    drawRep();
  }
  if (multi) s.el.querySelectorAll('[data-commit]').forEach((b) => b.addEventListener('click', () => {
    const n = commit();
    s.close();
    multi.done(n);
  }));
  s.el.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => {
    const n = multi ? commit() : 0;
    s.close();
    if (n) multi.done(n);
    ({ label: () => labelFlow(onPick), barcode: () => barcodeFlow(onPick), custom: () => customFood({ onSaved: onPick }), text: () => textFlow(meal) })[b.dataset.tool]();
  }));
  draw();
}

function openAdd(meal) {
  const d = day, before = new Set((state.diary[d] || []).map((e) => e.id));
  pickFood({
    title: 'Добавить: ' + mealName(meal), meal, onPick: (f, g, u) => askAmount(meal, f, g, u),
    repeat: { items: yesterdayMeal(meal), add: repeatEntries },
    multi: {
      add: (f, g, u) => addEntry(meal, f, g, u),
      done: (n) => {
        const added = (state.diary[d] || []).filter((e) => !before.has(e.id)).map((e) => e.id);
        render(); vibrate();
        toastAdded(`Добавлено в «${mealName(meal)}»: ${n}`, d, added);
      },
    },
  });
}

// Шторка сначала невысокая (заголовок, поиск, кнопки). Первое нажатие на поиск или свайп вверх
// только раскрывают её на весь экран — клавиатура появляется при следующем нажатии на поиск.
function compactSheet(body, list, q, onExpand) {
  const sh = body.closest('.sheet');
  let compact = true;
  const pad = parseFloat(getComputedStyle(body).paddingBottom) || 20;
  // видно всё, что стоит выше списка; вызывается снова, когда там появляется или исчезает кнопка «Добавить»
  const fit = () => {
    if (compact) sh.style.setProperty('--cdiff', Math.max(0, sh.offsetHeight - Math.round(list.offsetTop + pad + 4)) + 'px');
  };
  fit();
  sh.classList.add('cx', 'compact');
  const expand = () => {
    if (!compact) return;
    compact = false;
    sh.classList.remove('compact');
    sh.style.setProperty('--cdiff', '0px');
    onExpand && onExpand();
  };
  // нажатие на поиск в компактном виде: не даём полю получить фокус (без клавиатуры), только раскрываем
  const tapSearch = (e) => { if (!compact) return; e.preventDefault(); q.blur(); expand(); };
  q.addEventListener('touchstart', tapSearch, { passive: false });
  q.addEventListener('mousedown', tapSearch);
  q.addEventListener('focus', () => { if (compact) { q.blur(); expand(); } });
  let y0 = null;
  sh.addEventListener('touchstart', (e) => { y0 = compact ? e.touches[0].clientY : null; }, { passive: true });
  sh.addEventListener('touchmove', (e) => { if (y0 != null && e.touches[0].clientY - y0 < -24) { y0 = null; expand(); } }, { passive: true });
  return { expand, fit, compact: () => compact };
}

// Форма своего продукта (на 100 г)
export function customFood({ data = {}, onSaved, title = 'Свой продукт', note = '' }) {
  const s = sheet(`
    <h2>${esc(title)}</h2>
    ${note ? `<p class="muted small">${esc(note)}</p>` : ''}
    <label class="field"><span>Название</span><input data-f="name" value="${esc(data.name || '')}" placeholder="Напр. Protein jogurt Pilos"></label>
    <p class="muted small">Значения на 100 г</p>
    <div class="grid4">
      <label class="field"><span>Ккал</span><input data-f="kcal" inputmode="decimal" value="${data.kcal != null ? r1(data.kcal) : ''}"></label>
      <label class="field"><span>Белки</span><input data-f="p" inputmode="decimal" value="${data.p != null ? r1(data.p) : ''}"></label>
      <label class="field"><span>Жиры</span><input data-f="f" inputmode="decimal" value="${data.f != null ? r1(data.f) : ''}"></label>
      <label class="field"><span>Углев.</span><input data-f="c" inputmode="decimal" value="${data.c != null ? r1(data.c) : ''}"></label>
    </div>
    ${sizeFields(unitOf(data), 'Штука или порция (необязательно)')}
    <p class="hint" data-check></p>
    <button class="btn primary block" data-save>Сохранить продукт</button>
    <button class="btn ghost block" data-close>Отмена</button>`, { guard: () => dirty });
  let dirty = false;
  s.el.addEventListener('input', () => { dirty = true; });
  const get = (k) => s.el.querySelector(`[data-f="${k}"]`).value;
  const getSize = wireSize(s.el);
  // Проверка: 4·Б + 9·Ж + 4·У должно быть близко к калориям — ловит ошибки распознавания
  const check = () => {
    const est = 4 * num(get('p')) + 9 * num(get('f')) + 4 * num(get('c'));
    const k = num(get('kcal'));
    const el = s.el.querySelector('[data-check]');
    el.textContent = k && est && Math.abs(est - k) / k > 0.2
      ? `Проверьте цифры: по БЖУ выходит ≈${r0(est)} ккал, а указано ${r0(k)}.` : '';
  };
  s.el.querySelectorAll('[data-f]').forEach((i) => i.addEventListener('input', check));
  check();
  s.el.querySelector('[data-save]').addEventListener('click', () => {
    if (!get('name').trim()) return toast('Введите название');
    if (num(get('kcal')) <= 0 && num(get('p')) + num(get('f')) + num(get('c')) <= 0) return toast('Введите КБЖУ');
    const u = getSize();
    if (u === undefined) return;
    const f = saveFood({ ...data, name: get('name'), kcal: get('kcal'), p: get('p'), f: get('f'), c: get('c'), servingG: null, unitG: null, ...sizeData(u),
      // цифры оценки поправили вручную — это уже не «≈»
      src: data.src === 'ai' && ['kcal', 'p', 'f', 'c'].some((k) => num(get(k)) !== r1(num(data[k]))) ? 'user' : data.src || 'user' });
    s.close();
    toast('Продукт сохранён в базу');
    onSaved && onSaved(f);
  });
}

// Фото этикетки -> проверка цифр -> граммы
// Камера прямо в приложении: снимок этикетки → base64 JPEG (или null, если закрыли)
// Камера прямо в приложении: этикетка (с рамкой) или фото еды. Возвращает JPEG base64 или null.
function capturePhoto({ title = 'Фото этикетки', hint = 'Таблица КБЖУ целиком в рамке, без бликов', frame = true, max = 1600 } = {}) {
  return new Promise((resolve) => {
    let stream = null, done = false;
    const finish = (v) => { if (done) return; done = true; stream && stream.getTracks().forEach((t) => t.stop()); resolve(v); };
    const s = sheet(`
      <h2>${esc(title)}</h2>
      <div class="scanner label-cam"><video playsinline muted autoplay></video>${frame ? '<div class="label-frame"></div>' : ''}<div class="cam-flash"></div></div>
      <p class="muted small center" data-status>${esc(hint)}</p>
      <div class="cam-bar">
        <button class="btn ghost sm" data-gallery>${icon('image')} Галерея</button>
        <button class="shutter" data-shot aria-label="Сделать снимок"></button>
        <button class="btn ghost sm" data-torch hidden>Фонарик</button>
      </div>`, { onClose: () => finish(null) });
    const video = s.el.querySelector('video');
    const status = s.el.querySelector('[data-status]');
    s.el.querySelector('[data-gallery]').addEventListener('click', async () => {
      const file = await pickPhoto();
      if (!file) return;
      try { finish(await fileToJpegBase64(file, max)); s.close(); }
      catch (e) { toast(e.message, 3500); }
    });
    s.el.querySelector('[data-shot]').addEventListener('click', () => {
      if (!stream || !video.videoWidth) return;
      vibrate(20);
      s.el.querySelector('.cam-flash').classList.add('go');
      const b64 = drawScaled(video, video.videoWidth, video.videoHeight, max, 0.9).split(',')[1];
      setTimeout(() => { finish(b64); s.close(); }, 180);
    });
    (navigator.mediaDevices ? navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }) : Promise.reject(new Error('нет доступа')))
      .then((st) => {
        if (done) return st.getTracks().forEach((t) => t.stop());
        stream = st;
        video.srcObject = st;
        video.play().catch(() => {});
        const track = st.getVideoTracks()[0];
        const caps = track.getCapabilities ? track.getCapabilities() : {};
        if (caps.torch) {
          const b = s.el.querySelector('[data-torch]');
          let on = false;
          b.hidden = false;
          b.addEventListener('click', () => { on = !on; track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); b.classList.toggle('on', on); });
        }
      })
      .catch((e) => { status.textContent = 'Камера недоступна: ' + (e.message || e) + '. Выберите фото из галереи.'; });
  });
}

// Окно ожидания с «Отмена». closed() — пользователь закрыл его, результат уже не нужен
function waiting(text) {
  let done = false, gone = false;
  const s = sheet(`<div class="loading"><div class="spinner"></div><p>${text}</p></div><button class="btn ghost block" data-close>Отмена</button>`,
    { onClose: () => { if (!done) gone = true; } });
  return { close: () => { done = true; s.close(); }, closed: () => gone };
}
const retryToast = (e, again) => toast(e.message, 8000, { action: 'Повторить', onAction: again });

async function labelFlow(onPick, barcode) {
  if (!G.hasKey()) return toast('Сначала добавьте ключ Gemini в «Ещё» → «Настройки»', 3500);
  const b64 = await capturePhoto();
  if (b64) readLabel(b64, onPick, barcode);
}
async function readLabel(b64, onPick, barcode) {
  const wait = waiting('Читаю этикетку…');
  try {
    const r = await G.readLabel(b64);
    if (wait.closed()) return;
    wait.close();
    customFood({
      title: 'Проверьте цифры',
      note: 'Распознано с фото. Сверьте с упаковкой и поправьте, если нужно.',
      data: { ...r, src: 'label', barcode },
      onSaved: onPick,
    });
  } catch (e) {
    if (wait.closed()) return;
    wait.close();
    retryToast(e, () => readLabel(b64, onPick, barcode));
  }
}

// ---------- Штрих-код ----------
let zxingLoaded = null;
function loadZXing() {
  return zxingLoaded ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'vendor/zxing.min.js';
    s.onload = () => res(window.ZXing);
    s.onerror = () => { zxingLoaded = null; s.remove(); rej(new Error('Не удалось загрузить сканер')); };
    document.head.appendChild(s);
  });
}
async function barcodeFlow(onPick) {
  let reader = null, closed = false;
  const s = sheet(`
    <h2>Штрих-код</h2>
    <div class="scanner"><video playsinline muted></video><div class="scan-line"></div></div>
    <p class="muted small center" data-status>Наведите камеру на штрих-код</p>
    <div class="row">
      <input data-code inputmode="numeric" placeholder="или введите цифры" autocomplete="off">
      <button class="btn primary" data-find>Найти</button>
    </div>`, { onClose: () => { closed = true; reader && reader.reset(); } });
  const found = (code) => {
    if (reader) reader.reset();
    s.close();
    lookupBarcode(code, onPick);
  };
  s.el.querySelector('[data-find]').addEventListener('click', () => {
    const code = s.el.querySelector('[data-code]').value.replace(/\D/g, '');
    if (code.length >= 6) found(code);
  });
  try {
    const ZX = await loadZXing();
    if (closed) return;
    const hints = new Map();
    hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.EAN_13, ZX.BarcodeFormat.EAN_8, ZX.BarcodeFormat.UPC_A, ZX.BarcodeFormat.UPC_E]);
    reader = new ZX.BrowserMultiFormatReader(hints, 300);
    let done = false;
    await reader.decodeFromConstraints(
      { video: { facingMode: 'environment', width: { ideal: 1280 } } },
      s.el.querySelector('video'),
      (result) => {
        if (result && !done && !closed) { done = true; vibrate(40); found(result.getText()); }
      });
    if (closed) reader.reset();
  } catch (e) {
    if (!closed) s.el.querySelector('[data-status]').textContent = 'Камера недоступна: ' + (e.message || e) + '. Введите цифры вручную.';
  }
}

async function lookupBarcode(code, onPick) {
  const mine = Object.values(state.foods).find((f) => f.barcode === code);
  if (mine) return onPick(mine);
  const wait = waiting('Ищу продукт…');
  try {
    const data = await fetchJson(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_cs,product_name_uk,brands,nutriments,serving_quantity`) || {};
    if (wait.closed()) return;
    wait.close();
    const p = data.product;
    const n = p && p.nutriments;
    if (data.status === 1 && n && (n['energy-kcal_100g'] != null || n.energy_100g != null)) {
      const name = [p.product_name_cs || p.product_name_uk || p.product_name, p.brands && p.brands.split(',')[0]].filter(Boolean).join(' · ');
      customFood({
        title: 'Найдено в Open Food Facts',
        note: 'Данные вносят пользователи — сверьте с упаковкой.',
        data: {
          name, barcode: code, src: 'off',
          kcal: n['energy-kcal_100g'] ?? n.energy_100g / 4.184,
          p: n.proteins_100g ?? 0, f: n.fat_100g ?? 0, c: n.carbohydrates_100g ?? 0,
          servingG: p.serving_quantity ? num(p.serving_quantity) : null,
        },
        onSaved: onPick,
      });
    } else {
      notFound(code, onPick);
    }
  } catch {
    if (wait.closed()) return;
    wait.close();
    notFound(code, onPick, 'Open Food Facts сейчас не отвечает.', true);
  }
}
function notFound(code, onPick, why = 'Этого штрих-кода нет в базах.', again = false) {
  const s = sheet(`<h2>${again ? 'Нет ответа' : 'Не найдено'}</h2><p class="muted">${why} Сфоткайте таблицу КБЖУ — продукт сохранится вместе со штрих-кодом, и в следующий раз найдётся сразу.</p>
    ${again ? '<button class="btn primary block" data-again>Попробовать ещё раз</button>' : ''}
    <button class="btn ${again ? 'ghost' : 'primary'} block" data-photo>${icon('camera')} Сфоткать этикетку</button>
    <button class="btn ghost block" data-manual>Ввести вручную</button>`);
  again && s.el.querySelector('[data-again]').addEventListener('click', () => { s.close(); lookupBarcode(code, onPick); });
  s.el.querySelector('[data-photo]').addEventListener('click', () => { s.close(); labelFlow(onPick, code); });
  s.el.querySelector('[data-manual]').addEventListener('click', () => { s.close(); customFood({ data: { barcode: code }, onSaved: onPick }); });
}

async function searchOFF(text, list, row, isFresh) {
  list.innerHTML = '<div class="loading"><div class="spinner"></div><p>Ищу в Open Food Facts…</p></div>';
  try {
    const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(text)}&search_simple=1&json=1&page_size=25&fields=code,product_name,brands,nutriments,serving_quantity`;
    const data = await fetchJson(url) || {};
    if (!isFresh()) return;
    const items = (data.products || []).filter((p) => p.product_name && p.nutriments && p.nutriments['energy-kcal_100g'] != null);
    if (!items.length) { list.innerHTML = '<p class="muted center">Ничего не нашлось. Попробуйте фото этикетки.</p>'; return; }
    list.innerHTML = '<p class="muted small">Данные вносят пользователи — сверяйте с упаковкой.</p>';
    for (const p of items) {
      const n = p.nutriments;
      const f = {
        id: 'off:' + p.code, name: [p.product_name, p.brands && p.brands.split(',')[0]].filter(Boolean).join(' · '),
        kcal: n['energy-kcal_100g'], p: n.proteins_100g || 0, f: n.fat_100g || 0, c: n.carbohydrates_100g || 0,
        src: 'off', barcode: p.code, servingG: p.serving_quantity ? num(p.serving_quantity) : null,
      };
      offCache.set(f.id, f);
      list.insertAdjacentHTML('beforeend', row(f));
    }
  } catch {
    if (isFresh()) list.innerHTML = '<p class="muted center">Open Food Facts сейчас не отвечает.</p>';
  }
}

// ---------- Оценка через Gemini (текст или фото) ----------
function textFlow(meal, before = '') {
  if (!G.hasKey()) return toast('Сначала добавьте ключ Gemini в «Ещё» → «Настройки»', 3500);
  const s = sheet(`
    <h2>Описать, что съели</h2>
    <p class="muted small">Gemini оценит КБЖУ приблизительно. Пример: «борщ тарелка, 2 куска хлеба, сметана ложка».</p>
    <textarea data-t rows="3" placeholder="Что и сколько съели">${esc(before)}</textarea>
    <button class="btn primary block" data-go>Оценить</button>`);
  s.el.querySelector('[data-go]').addEventListener('click', async () => {
    const text = s.el.querySelector('[data-t]').value.trim();
    if (!text) return;
    s.close();
    runEstimate(meal, () => G.estimateText(text), false, () => textFlow(meal, text));
  });
}

export async function photoFlow(meal = 'lunch') {
  if (!G.hasKey()) return toast('Сначала добавьте ключ Gemini в «Ещё» → «Настройки»', 3500);
  const b64 = await capturePhoto({ title: 'Фото еды', hint: 'Вся тарелка в кадре, лучше сверху и при хорошем свете', frame: false, max: 1024 });
  if (!b64) return;
  day = todayKey();
  runEstimate(meal, async () => G.estimatePhoto(b64), true);
}

// again — что открыть при сбое: описание возвращается в поле, фото спрашивается заново
async function runEstimate(meal, fn, chooseMeal, again = null) {
  const d = day;       // день, в который добавляем, — даже если дневник тем временем перелистнут
  const wait = waiting('Gemini считает…');
  let items;
  try {
    items = await fn();
    if (wait.closed()) return;
    wait.close();
  } catch (e) {
    if (wait.closed()) return;
    wait.close();
    if (again) { again(); return toast(e.message, 4000); }
    return retryToast(e, () => { day = d; runEstimate(meal, fn, chooseMeal); });
  }
  if (!items.length) { again && again(); return toast('Не удалось ничего распознать'); }
  // Размер для базы: штука, а если Gemini не посчитал штуками — вся порция
  const baseSize = (r) => (r.u ? size(r.u, 'pc') : size(r.g, 'por'));
  // u — вес штуки (если Gemini посчитал штуками), pc — вводим штуками; base — сохранить ли в свои продукты
  const same = (a, b) => norm(a).trim() === norm(b).trim();
  const rows = items.map((it) => {
    const g = num(it.g) || 100, n = num(it.n);
    const u = n > 0 && n <= 100 ? r1(g / n) : 0;
    return {
      name: String(it.name || 'Без названия'), g: u ? u * n : g, u, pc: !!u, on: true, base: false,
      has: Object.values(state.foods).some((f) => same(f.name, String(it.name || ''))),
      per: { kcal: (num(it.kcal) / g) * 100, p: (num(it.p) / g) * 100, f: (num(it.f) / g) * 100, c: (num(it.c) / g) * 100 },
    };
  });
  const s = sheet(`
    <h2>Оценка Gemini</h2>
    <p class="muted small">Это приблизительно. Поправьте количество, если знаете точнее — КБЖУ пересчитается.</p>
    ${chooseMeal ? `<label class="field"><span>Приём пищи</span><select data-meal>${MEALS.map(([k, l]) => `<option value="${k}" ${k === meal ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
    <div class="est-list">${rows.map((r, i) => `
      <div class="est" data-row="${i}">
        <input type="checkbox" checked data-i="${i}" aria-label="${esc(r.name)}">
        <div class="est-name"><span data-notr>${esc(r.name)}</span><small data-k="${i}"></small>
          ${r.has ? '<small class="est-has">Уже в базе</small>' : `<button class="est-base" data-base="${i}" aria-pressed="false">${icon('plus', 'qa-plus')}${icon('check', 'qa-check')}<span data-bt="${i}">В базу</span></button>`}</div>
        <input class="est-g" data-g="${i}" inputmode="decimal" aria-label="Количество">
        ${r.u ? `<button class="est-u" data-unit="${i}" aria-label="Граммы или штуки"></button>` : '<span class="est-u">г</span>'}
      </div>`).join('')}</div>
    <div class="calc-out" data-total></div>
    <button class="btn primary block" data-ok>Добавить в дневник</button>`);
  const $ = (q) => s.el.querySelector(q);
  const field = (r, i) => {
    $(`[data-g="${i}"]`).value = r.pc ? dec(r.g / r.u) : r0(r.g);
    const b = $(`[data-unit="${i}"]`);
    if (b) b.textContent = r.pc ? 'шт' : 'г';
  };
  const upd = () => {
    const t = { kcal: 0, p: 0, f: 0, c: 0 };
    rows.forEach((r, i) => {
      const v = calc(r.per, r.g);
      $(`[data-k="${i}"]`).textContent = `${r.pc ? `${r0(r.g)} г · ` : ''}${r0(v.kcal)} ккал · Б: ${r0(v.p)} Ж: ${r0(v.f)} У: ${r0(v.c)}`;
      $(`[data-row="${i}"]`).classList.toggle('off', !r.on);
      if (!r.has) $(`[data-bt="${i}"]`).textContent = r.base && r.g > 0 ? `В базу: ${baseSize(r).k === 'por' ? 'порция' : 'штука'} ${r0(baseSize(r).g)} г` : 'В базу';
      if (r.on) for (const k in t) t[k] += v[k];
    });
    $('[data-total]').innerHTML = `Итого <b>${r0(t.kcal)}</b> ккал <span>Б: ${r0(t.p)}</span><span>Ж: ${r0(t.f)}</span><span>У: ${r0(t.c)}</span>`;
  };
  rows.forEach((r, i) => {
    field(r, i);
    const inp = $(`[data-g="${i}"]`);
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('input', () => { r.g = num(inp.value) * (r.pc ? r.u : 1); upd(); });
    $(`[data-i="${i}"]`).addEventListener('change', (e) => { r.on = e.target.checked; upd(); });
    r.u && $(`[data-unit="${i}"]`).addEventListener('click', () => { r.pc = !r.pc; vibrate(10); field(r, i); upd(); });
    const b = $(`[data-base="${i}"]`);
    b && b.addEventListener('click', () => {
      r.base = !r.base; vibrate(10);
      b.classList.toggle('on', r.base); b.setAttribute('aria-pressed', r.base); upd();
    });
  });
  upd();
  $('[data-ok]').addEventListener('click', () => {
    const m = chooseMeal ? $('[data-meal]').value : meal;
    const take = rows.filter((r) => r.on && r.g > 0);
    if (!take.length) return toast('Отметьте хотя бы одно блюдо и укажите количество');
    const saved = [];
    const ids = take.map((r) => {
      let food = { id: 'ai', name: r.name, ...r.per };
      if (r.base) { food = saveFood({ name: r.name, ...r.per, ...sizeData(baseSize(r)), src: 'ai' }); saved.push(food.id); }
      return addEntryOn(d, m, food, r.g, { approx: true, ...(r.pc ? sizeData(size(r.u, 'pc')) : {}) }).id;
    });
    s.close(); render();
    toastAdded(saved.length ? `Добавлено (≈), в базу: ${saved.length}` : 'Добавлено (≈)', d, ids, () => saved.forEach((id) => delete state.foods[id]));
  });
}

// ---------- Календарь: быстрый переход к любому дню ----------
const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
function openCalendar() {
  const sel = parseKey(day);
  let y = sel.getFullYear(), m = sel.getMonth();
  const s = sheet('');
  const draw = () => {
    const first = new Date(y, m, 1);
    const offset = (first.getDay() + 6) % 7; // неделя с понедельника
    const days = new Date(y, m + 1, 0).getDate();
    const today = todayKey(), goal = state.profile.kcal || 1;
    let cells = '';
    for (let i = 0; i < offset; i++) cells += '<span></span>';
    for (let d = 1; d <= days; d++) {
      const k = todayKey(new Date(y, m, d));
      const kcal = dayTotals(k).kcal;
      const mark = kcal > 0 ? (kcal > goal * 1.05 ? 'over' : kcal >= goal * 0.9 ? 'ok' : 'under') : '';
      cells += `<button class="cal-day ${k === day ? 'sel' : ''} ${k === today ? 'today' : ''}" data-k="${k}">${d}${mark ? `<i class="${mark}"></i>` : ''}</button>`;
    }
    s.el.innerHTML = `
      <div class="cal-head">
        <button class="icon-btn sm" data-m="-1" aria-label="Предыдущий месяц">${icon('chevL')}</button>
        <h2>${MONTHS_NOM[m]} ${y}</h2>
        <button class="icon-btn sm" data-m="1" aria-label="Следующий месяц">${icon('chevR')}</button>
      </div>
      <div class="cal-grid cal-wd">${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
      <p class="muted small cal-legend"><i class="ok"></i> в норме <i class="under"></i> меньше нормы <i class="over"></i> больше нормы</p>
      <button class="btn ghost block" data-k="${today}">Сегодня</button>`;
    s.el.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => {
      m += +b.dataset.m;
      if (m < 0) { m = 11; y--; } else if (m > 11) { m = 0; y++; }
      draw();
    }));
    s.el.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => {
      day = b.dataset.k; s.close(); render();
    }));
  };
  draw();
}
export function goToday() { day = todayKey(); }
