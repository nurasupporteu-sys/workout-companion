// Вкладка «Силовые»: шаблоны (программа), активная тренировка, подходы, суперсеты, таймер отдыха.
import { state, save } from './store.js';
import { icon } from './icons.js';
import { trName } from './i18n.js';
import { BASE_EXERCISES, MUSCLE_GROUPS } from './exercises.js';
import {
  esc, uid, todayKey, parseKey, prettyDate, shortDate, mondayOf, weekLabel, plural, hoursMin,
  num, r0, r1, fmt1, sheet, confirmSheet, choose, toast, vibrate, fmtDuration, segPill, bindSwipe, swipeBusy,
} from './util.js';
import * as Timer from './timer.js';
import { enableReorder, moveItem, normalizeSS } from './reorder.js';

let root = null;
let tick = null;

// ---------- Упражнения ----------
export function allExercises() {
  return [...Object.values(state.exercises), ...BASE_EXERCISES];
}
export function exById(id) {
  return state.exercises[id] || BASE_EXERCISES.find((e) => e.id === id) || { id, name: '(удалённое упражнение)', group: 'Другое' };
}
const norm = (s) => s.toLowerCase().replace(/ё/g, 'е');

function pickExercise(onPick) {
  const s = sheet(`
    <h2>Упражнение</h2>
    <input class="search" data-q type="search" placeholder="Поиск" autocomplete="off">
    <button class="btn ghost block" data-new>+ Своё упражнение</button>
    <div data-list class="food-list"></div>`, { tall: true });
  const list = s.el.querySelector('[data-list]');
  const draw = () => {
    const q = norm(s.el.querySelector('[data-q]').value.trim());
    const items = allExercises().filter((e) => !q || norm(e.name).includes(q) || norm(trName(e.name)).includes(q));
    const groups = [...new Set([...MUSCLE_GROUPS, ...items.map((e) => e.group)])];
    list.innerHTML = groups.map((g) => {
      const xs = items.filter((e) => e.group === g);
      return xs.length ? `<h3>${esc(g)}</h3>` + xs.map((e) => `<button class="food-row" data-id="${esc(e.id)}"><span class="fr-name">${esc(e.name)}${e.src !== 'base' ? ' <em class="tag">моё</em>' : ''}</span></button>`).join('') : '';
    }).join('') || '<p class="muted center">Не найдено — добавьте своё.</p>';
  };
  s.el.querySelector('[data-q]').addEventListener('input', draw);
  list.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-id]');
    if (b) { s.close(); onPick(exById(b.dataset.id)); }
  });
  s.el.querySelector('[data-new]').addEventListener('click', () => {
    const name = s.el.querySelector('[data-q]').value.trim();
    s.close();
    newExercise(name, onPick);
  });
  draw();
}

function newExercise(name, onDone) {
  const s = sheet(`
    <h2>Новое упражнение</h2>
    <label class="field"><span>Название</span><input data-n value="${esc(name || '')}"></label>
    <label class="field"><span>Группа мышц</span><select data-g>${MUSCLE_GROUPS.map((g) => `<option>${g}</option>`).join('')}</select></label>
    <button class="btn primary block" data-ok>Сохранить</button>`);
  s.el.querySelector('[data-ok]').addEventListener('click', () => {
    const n = s.el.querySelector('[data-n]').value.trim();
    if (!n) return toast('Введите название');
    const existing = allExercises().find((e) => norm(e.name) === norm(n));
    const ex = existing || { id: 'ux:' + uid(), name: n, group: s.el.querySelector('[data-g]').value, src: 'user' };
    if (!existing) { state.exercises[ex.id] = ex; save(); }
    s.close();
    onDone && onDone(ex);
  });
}

// ---------- История и прогресс ----------
const finished = () => state.workouts.filter((w) => w.end).sort((a, b) => b.start - a.start);

function lastResult(exId, beforeTs = Infinity) {
  for (const w of finished()) {
    if (w.start >= beforeTs) continue;
    const ex = w.exercises.find((e) => e.exId === exId && e.sets.some((s) => s.done));
    if (ex) return { date: todayKey(new Date(w.start)), sets: ex.sets.filter((s) => s.done) };
  }
  return null;
}
// Лучший расчётный 1ПМ по упражнению до этой тренировки
function bestBefore(exId, beforeTs) {
  let best = 0;
  for (const w of finished()) if (w.start < beforeTs) for (const e of w.exercises) if (e.exId === exId) for (const s of e.sets) best = Math.max(best, e1rm(s.kg, s.reps));
  return best;
}
// «Прошлый раз» + подсказка, что делать сегодня
function prevBlock(e, prev) {
  const top = Math.max(...String(e.plan.reps || '').split(/[^\d]+/).filter(Boolean).map(Number), 0);
  const maxKg = Math.max(...prev.sets.map((s) => s.kg));
  const heavy = prev.sets.filter((s) => s.kg === maxKg);
  let tip = '';
  if (maxKg > 0) {
    const allHit = top ? heavy.every((s) => s.reps >= top) : false;
    const anyFail = heavy.some((s) => s.fail);
    if (allHit && !anyFail) tip = `${icon('up')} Все повторы взяты — попробуйте <b>${fmt1(maxKg + (maxKg >= 20 ? 2.5 : 1))} кг</b>`;
    else if (top) tip = `Цель — добрать до ${top} повт. с ${fmt1(maxKg)} кг`;
  }
  return `<div class="prev-box">
    <div class="prev-head"><span>Прошлый раз</span><span class="muted">${prettyDate(prev.date)}</span></div>
    <div class="prev-sets">${prev.sets.map((s) => `<span class="pset">${setStr(s)}</span>`).join('')}</div>
    ${tip ? `<p class="prev-tip">${tip}</p>` : ''}
  </div>`;
}
const e1rm = (kg, reps) => (reps <= 1 ? kg : kg * (1 + reps / 30)); // формула Эпли
const setStr = (s) => `${fmt1(s.kg)}×${s.reps}${s.fail ? '<sup>о</sup>' : ''}`;

function workoutVolume(w) {
  return w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).reduce((b, s) => b + s.kg * s.reps, 0), 0);
}

// ---------- Экран ----------
export const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const todayWd = () => (new Date().getDay() + 6) % 7;     // 0 — понедельник
// Дни недели шаблона. Пока не выбраны — берём из названия («Пн — Верх»), как было раньше
export function daysOf(t) {
  if (Array.isArray(t.days)) return WD.map((_, i) => i).filter((i) => t.days.includes(i));
  const i = WD.findIndex((d) => new RegExp(`^${d}(?![а-яё])`, 'i').test(t.name));
  return i < 0 ? [] : [i];
}
const daysText = (t) => { const d = daysOf(t); return d.length === 7 ? 'Каждый день' : d.map((i) => WD[i]).join(', '); };

let homeView = 'list';      // 'list' — тренировки, 'progress' — прогресс
let histFilter = 'all';     // 'all' или id шаблона
let weeksShown = 6;
const openW = new Set();    // раскрытые карточки истории

export function leave() {
  clearInterval(tick);
  tick = null;
}

export function render(el) {
  root = el || root;
  clearInterval(tick);
  if (state.activeWorkout) return renderActive();
  root.innerHTML = `
    <header class="top"><h1>Силовые</h1></header>
    <div class="seg gym-seg" data-gymview>
      <button data-v="list" class="${homeView === 'list' ? 'on' : ''}">Тренировки</button>
      <button data-v="progress" class="${homeView === 'progress' ? 'on' : ''}">Прогресс</button>
    </div>
    <div data-home>${homeView === 'list' ? listHtml() : progressHtml()}</div>`;
  segPill(root);
  root.querySelector('[data-gymview]').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-v]');
    if (!b || b.dataset.v === homeView) return;
    homeView = b.dataset.v;
    root.querySelectorAll('[data-gymview] button').forEach((x) => x.classList.toggle('on', x === b));
    const home = root.querySelector('[data-home]');
    home.innerHTML = homeView === 'list' ? listHtml() : progressHtml();
    home.classList.remove('home-in'); void home.offsetWidth; home.classList.add('home-in');
    bindHome();
  });
  bindHome();
}

function bindHome() {
  const on = (sel, fn) => root.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
  if (homeView === 'progress') {
    on('[data-pex]', (b) => showProgress(b.dataset.pex));
    on('[data-pickex]', () => pickExercise((ex) => showProgress(ex.id)));
    return;
  }
  bindWeek();
  on('[data-newtpl]', () => editTemplate());
  on('[data-empty]', () => startWorkout(null));
  on('.tpl [data-start]', (b) => startWorkout(b.dataset.start));
  on('[data-edit]', (b) => editTemplate(b.dataset.edit));
  segPill(root.querySelector('[data-hist]') || root);
  const chips = root.querySelector('[data-filter]');
  chips && chips.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-f]');
    if (!b || b.dataset.f === histFilter) return;
    histFilter = b.dataset.f; weeksShown = 6;
    chips.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    b.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    const body = root.querySelector('[data-weeks]');
    body.innerHTML = weeksHtml();
    body.classList.remove('home-in'); void body.offsetWidth; body.classList.add('home-in');
    bindWeeks();
  });
  bindWeeks();
}
function redrawHistory() {
  const body = root.querySelector('[data-weeks]');
  if (body) { body.innerHTML = weeksHtml(); bindWeeks(); }
}
// Удаление свайпом — с кнопкой «Отменить» в уведомлении
function deleteWorkout(id) {
  const w = state.workouts.find((x) => x.id === id);
  if (!w) return render();
  state.workouts = state.workouts.filter((x) => x.id !== id);
  openW.delete(id);
  save(); render();
  toast(`Удалено: ${w.name}`, 5000, {
    action: 'Отменить',
    onAction: () => {
      if (state.workouts.some((x) => x.id === id)) return;
      state.workouts.push(w); save(); render();
    },
  });
}
function bindWeeks() {
  root.querySelectorAll('[data-weeks] .swipe-row').forEach((row) => bindSwipe(row, () => deleteWorkout(row.dataset.sw)));
  root.querySelectorAll('[data-wt]').forEach((b) => b.addEventListener('click', (ev) => {
    if (swipeBusy(b.closest('.sw-item'))) { ev.preventDefault(); return; }
    const card = b.closest('.hw');
    const open = !card.classList.contains('open');
    card.classList.toggle('open', open);
    open ? openW.add(card.dataset.id) : openW.delete(card.dataset.id);
  }));
  root.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => showWorkout(b.dataset.w)));
  root.querySelectorAll('[data-more-weeks]').forEach((b) => b.addEventListener('click', () => { weeksShown += 6; redrawHistory(); }));
}

// ---------- Вкладка «Тренировки»: программа + история по неделям ----------
// ---------- План недели ----------
const WD_FULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const planned = (i) => state.templates.filter((t) => daysOf(t).includes(i));
const planDays = () => new Set(state.templates.flatMap(daysOf)).size;
// Коротко, чтобы поместилось под днём: «Пн — Верх» → «Верх», «День ног» → «ног»
function shortName(name) {
  const cut = name.replace(/^(пн|вт|ср|чт|пт|сб|вс|день\s*\d+)\s*[—–:.-]\s*/i, '').replace(/^день\s+(?=\D)/i, '').trim();
  return cut || name;
}
// Цель: число дней в плане, без плана — число шаблонов. Своя цель действует, пока план не поменяли
export function weekGoal() {
  const c = state.settings, plan = planDays();
  if (c.weekGoal && c.weekGoalFor == null) c.weekGoalFor = plan;
  if (c.weekGoal && c.weekGoalFor === plan) return c.weekGoal;
  return plan || Math.min(7, state.templates.length) || 3;
}
function weekDays() {
  const [y, m, d] = todayKey().split('-').map(Number), td = todayWd(), done = finished();
  return WD.map((_, i) => {
    const date = new Date(y, m - 1, d - td + i), key = todayKey(date);
    return { i, num: date.getDate(), key, plan: planned(i), done: done.filter((w) => todayKey(new Date(w.start)) === key) };
  });
}
const doneThisWeek = () => weekDays().reduce((n, d) => n + d.done.length, 0);
const goalSegs = (done, goal) => `<div class="wg-segs${done >= goal ? ' ok' : ''}">${Array.from({ length: goal }, (_, i) => `<i class="${i < done ? 'on' : ''}"></i>`).join('')}</div>`;

function goalHtml() {
  const goal = weekGoal(), done = doneThisWeek(), days = weekDays(), td = todayWd();
  const cell = (d) => {
    const what = d.done.length ? d.done[0].name : d.plan.length ? d.plan[0].name : '';
    const n = d.done.length || d.plan.length;
    const cls = d.done.length ? 'done' : d.plan.length ? (d.i < td ? 'missed' : 'plan') : 'rest';
    return `<button class="wp-day ${cls}${d.i === td ? ' today' : ''}" data-day-plan="${d.i}" aria-label="${WD_FULL[d.i]}">
      <span class="wp-wd">${WD[d.i]}</span>
      <span class="wp-dot">${d.done.length ? icon('check') : d.num}</span>
      <span class="wp-name" data-notr>${what ? esc(shortName(what)) + (n > 1 ? ` +${n - 1}` : '') : ''}</span></button>`;
  };
  return `<section class="card week-plan" data-week>
      <button class="wg-head" data-goal aria-label="Изменить цель на неделю"><b>План недели</b><span class="wg-n${done >= goal ? ' ok' : ''}"><strong>${done}</strong> из ${goal}</span>${icon('chevR')}</button>
      <div class="wp-days">${days.map(cell).join('')}</div>
      ${todayHtml(days, td)}
    </section>`;
}
// Строка под днями: что сегодня, а если отдых — что дальше
function todayHtml(days, td) {
  if (!state.templates.length) return '';
  if (!planDays()) return '<p class="wp-hint">Нажмите на день, чтобы назначить тренировку</p>';
  const d = days[td], doneIds = d.done.map((w) => w.templateId);
  const left = d.plan.filter((t) => !doneIds.includes(t.id));
  if (left.length) return left.map((t) => `<div class="wp-today"><span class="wp-text"><small>Сегодня</small><b data-notr>${esc(t.name)}</b></span>
      <button class="btn primary sm" data-start="${t.id}">Начать</button></div>`).join('');
  let next = null;
  for (let k = 1; k <= 7 && !next; k++) { const i = (td + k) % 7, p = planned(i)[0]; if (p) next = { k, i, p }; }
  return `<div class="wp-today"><span class="wp-text"><small>${d.done.length ? 'На сегодня всё' : 'Сегодня отдых'}</small>
      ${next ? `<span>Дальше: <span>${next.k === 1 ? 'Завтра' : WD_FULL[next.i]}</span> · <b data-notr>${esc(next.p.name)}</b></span>` : ''}</span></div>`;
}
function redrawWeek() {
  const card = root && root.querySelector('[data-week]');
  if (!card) return;
  card.outerHTML = goalHtml();
  bindWeek();
}
function bindWeek() {
  const card = root.querySelector('[data-week]');
  if (!card) return;
  card.querySelector('[data-goal]').addEventListener('click', editGoal);
  card.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => startWorkout(b.dataset.start)));
  card.querySelectorAll('[data-day-plan]').forEach((b) => b.addEventListener('click', () => editDay(+b.dataset.dayPlan)));
}
// Нажатие на день: какие тренировки в этот день. Сохраняется сразу
function editDay(i) {
  if (!state.templates.length) return toast('Сначала создайте шаблон тренировки', 3000);
  const s = sheet('', { onClose: () => root && !root.hidden && !state.activeWorkout && homeView === 'list' && render() });
  const draw = () => {
    const now = planned(i), day = weekDays()[i];
    s.el.innerHTML = `<h2>${WD_FULL[i]}</h2>
      <p class="muted small">Повторяется каждую неделю</p>
      <div class="dp-list">
        ${state.templates.map((t) => {
          const on = now.includes(t), other = daysOf(t).filter((k) => k !== i).map((k) => WD[k]).join(', ');
          return `<button class="dp-row${on ? ' on' : ''}" data-t="${t.id}" aria-pressed="${on}"><span class="dp-mark">${on ? icon('check') : ''}</span>
            <span class="dp-text"><b data-notr>${esc(t.name)}</b>${other ? `<small>ещё: ${other}</small>` : ''}</span></button>`;
        }).join('')}
        <button class="dp-row${now.length ? '' : ' on'}" data-rest aria-pressed="${!now.length}"><span class="dp-mark">${now.length ? '' : icon('check')}</span><span class="dp-text"><b>Отдых</b></span></button>
      </div>
      ${day.done.map((w) => `<button class="btn ghost block" data-open="${w.id}">Выполнено: <span data-notr>${esc(w.name)}</span></button>`).join('')}
      <button class="btn primary block" data-ok>Готово</button>`;
    const set = (t, on) => { t.days = WD.map((_, k) => k).filter((k) => (k === i ? on : daysOf(t).includes(k))); };
    const changed = () => { save(); vibrate(8); draw(); redrawWeek(); };
    s.el.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => {
      const t = state.templates.find((x) => x.id === b.dataset.t);
      set(t, !daysOf(t).includes(i)); changed();
    }));
    s.el.querySelector('[data-ok]').addEventListener('click', () => s.close());
    s.el.querySelector('[data-rest]').addEventListener('click', () => { planned(i).forEach((t) => set(t, false)); changed(); });
    s.el.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => { s.close(); showWorkout(b.dataset.open); }));
  };
  draw();
}
function editGoal() {
  const s = sheet(`<h2>Цель на неделю</h2><div class="wg-sheet">
    <div class="wg-step"><button class="st-btn" data-d="-1" aria-label="Меньше">−</button>
      <div><strong data-n></strong><span data-u></span></div>
      <button class="st-btn" data-d="1" aria-label="Больше">+</button></div>
    <div data-segs></div>
    <button class="btn primary block" data-close>Готово</button></div>`);
  const draw = () => {
    const n = weekGoal();
    s.el.querySelector('[data-n]').textContent = n;
    s.el.querySelector('[data-u]').textContent = plural(n, 'тренировка', 'тренировки', 'тренировок');
    s.el.querySelector('[data-segs]').innerHTML = goalSegs(doneThisWeek(), n);
    s.el.querySelector('[data-d="-1"]').disabled = n <= 1;
    s.el.querySelector('[data-d="1"]').disabled = n >= 7;
  };
  s.el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
    state.settings.weekGoal = Math.max(1, Math.min(7, weekGoal() + +b.dataset.d));
    state.settings.weekGoalFor = planDays();
    save(); vibrate(8); draw();
    redrawWeek();
  }));
  draw();
}

function listHtml() {
  return `
    ${goalHtml()}
    <section class="card">
      <h2>Программа</h2>
      ${state.templates.length ? state.templates.map((t) => `
        <div class="tpl">
          <div class="tpl-info" data-edit="${t.id}"><b>${esc(t.name)}</b>${daysOf(t).includes(todayWd()) ? ' <em class="tag today-tag">сегодня</em>' : ''}
            ${daysOf(t).length ? `<span class="tpl-days">${daysText(t)}</span>` : ''}
            <span class="muted small">${t.exercises.length} упр. · ${t.note ? esc(t.note.split('.')[0]) : t.exercises.map((e) => esc(exById(e.exId).name)).slice(0, 3).join(', ') + (t.exercises.length > 3 ? '…' : '')}</span></div>
          <button class="btn ${planDays() ? 'ghost' : 'primary'} sm" data-start="${t.id}">Начать</button>
        </div>`).join('') : '<p class="muted">Шаблонов пока нет. Создайте день программы — упражнения, подходы, повторы и отдых.</p>'}
      <div class="row">
        <button class="btn ghost" data-newtpl>+ Шаблон</button>
        <button class="btn ghost" data-empty>Пустая тренировка</button>
      </div>
    </section>
    <section data-hist>
      <h2 class="hist-title">История</h2>
      ${filterChips()}
      <div data-weeks>${weeksHtml()}</div>
    </section>`;
}

// Фильтр: «Все» + дни программы, которые встречаются в истории
function filterChips() {
  const hist = finished();
  if (!hist.length) return '';
  const ids = new Set(hist.map((w) => tplKey(w)));
  const opts = [['all', 'Все']];
  for (const t of state.templates) if (ids.has(t.id)) opts.push([t.id, t.name]);
  if (ids.has('other')) opts.push(['other', 'Другие']);
  if (opts.length < 3) return '';
  if (!opts.some(([k]) => k === histFilter)) histFilter = 'all';
  return `<div class="seg chips" data-filter>${opts.map(([k, n]) => `<button data-f="${esc(k)}" class="${k === histFilter ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>`;
}
function tplKey(w) {
  return w.templateId && state.templates.some((t) => t.id === w.templateId) ? w.templateId : 'other';
}

const tons = (kg) => `${fmt1(kg / 1000)} т`;

// Предыдущая тренировка того же дня программы — для сравнения тоннажа
function prevSame(w, hist) {
  const k = tplKey(w);
  if (k === 'other') return null;
  return hist.find((x) => x.start < w.start && x.templateId === w.templateId) || null;
}

function weeksHtml() {
  const all = finished();
  if (!all.length) return '<section class="card"><p class="muted">Здесь появятся завершённые тренировки.</p></section>';
  const hist = all.filter((w) => histFilter === 'all' || tplKey(w) === histFilter);
  const weeks = [];
  for (const w of hist) {
    const m = mondayOf(w.start);
    if (!weeks.length || weeks[weeks.length - 1].mon !== m) weeks.push({ mon: m, ws: [] });
    weeks[weeks.length - 1].ws.push(w);
  }
  const html = weeks.slice(0, weeksShown).map(({ mon, ws }) => {
    const vol = ws.reduce((a, w) => a + workoutVolume(w), 0);
    const dur = ws.reduce((a, w) => a + (w.end - w.start) / 1000, 0);
    const count = `${ws.length} ${plural(ws.length, 'тренировка', 'тренировки', 'тренировок')}`;
    return `<section class="card hweek">
      <div class="hweek-head"><h3>${weekLabel(mon)}</h3><span class="muted small">${count} · ${tons(vol)} · ${hoursMin(dur)}</span></div>
      ${ws.map((w) => workoutRow(w, all)).join('')}
    </section>`;
  }).join('');
  const more = weeks.length > weeksShown ? '<button class="btn ghost block" data-more-weeks>Показать ещё</button>' : '';
  return (html || '<section class="card"><p class="muted">Нет тренировок с этим фильтром.</p></section>') + more;
}

function workoutRow(w, all) {
  const vol = workoutVolume(w);
  const p = prevSame(w, all);
  let delta = '';
  if (p) {
    const pv = workoutVolume(p);
    const d = pv ? Math.round(((vol - pv) / pv) * 100) : 0;
    delta = d > 0 ? `<em class="delta up">↑ ${d}%</em>` : d < 0 ? `<em class="delta down">↓ ${-d}%</em>` : '<em class="delta">= 0%</em>';
  }
  const sets = w.exercises.reduce((a, e) => a + e.sets.length, 0);
  const open = openW.has(w.id);
  return `<div class="swipe-row" data-sw="${w.id}"><button class="swipe-del" data-sdel tabindex="-1" aria-label="Удалить">${icon('trash')}</button><div class="hw sw-item ${open ? 'open' : ''}" data-id="${w.id}">
    <button class="hw-row" data-wt>
      <span class="hw-name"><b>${esc(w.name)}</b><small>${prettyDate(todayKey(new Date(w.start)))} · ${fmtDuration((w.end - w.start) / 1000)} · ${sets} ${plural(sets, 'подход', 'подхода', 'подходов')}</small></span>
      <span class="hw-vol"><b>${tons(vol)}</b>${delta}</span>
      <span class="fold-chev">${icon('chevR')}</span>
    </button>
    <div class="hw-body"><div>
      ${w.exercises.map((e) => `<div class="hist-ex"><b>${esc(exById(e.exId).name)}</b><span>${e.sets.map(setStr).join(', ')}</span></div>`).join('')}
      <button class="btn ghost sm hw-more" data-w="${w.id}">Подробнее</button>
    </div></div>
  </div></div>`;
}

// ---------- Вкладка «Прогресс» ----------
function exStats(exId, hist = finished()) {
  const pts = hist.slice().reverse().map((w) => {
    const e = w.exercises.find((x) => x.exId === exId);
    if (!e || !e.sets.length) return null;
    const top = e.sets.reduce((a, s) => (e1rm(s.kg, s.reps) > e1rm(a.kg, a.reps) ? s : a));
    return {
      date: todayKey(new Date(w.start)), ts: w.start, sets: e.sets, top,
      best: Math.max(...e.sets.map((s) => e1rm(s.kg, s.reps))),
      max: Math.max(...e.sets.map((s) => s.kg)),
      vol: e.sets.reduce((a, s) => a + s.kg * s.reps, 0),
    };
  }).filter(Boolean);
  return pts;
}

function sparkline(vals) {
  if (vals.length < 2) return '<svg class="spark" viewBox="0 0 80 28"></svg>';
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const x = (i) => (i / (vals.length - 1)) * 76 + 2;
  const y = (v) => 25 - ((v - lo) / (hi - lo || 1)) * 22;
  const pts = vals.map((v, i) => `${r1(x(i))},${r1(y(v))}`).join(' ');
  return `<svg class="spark" viewBox="0 0 80 28"><polyline points="${pts}"/><circle cx="${r1(x(vals.length - 1))}" cy="${r1(y(vals[vals.length - 1]))}" r="2.6"/></svg>`;
}

function progressHtml() {
  const hist = finished();
  if (!hist.length) return `<section class="card"><p class="muted">Прогресс появится после первой завершённой тренировки.</p></section>`;
  const since = Date.now() - 30 * 864e5;
  const last30 = hist.filter((w) => w.start >= since);
  const ids = [];
  for (const w of hist) for (const e of w.exercises) if (e.sets.length && !ids.includes(e.exId)) ids.push(e.exId);
  const rows = ids.map((id) => ({ id, pts: exStats(id, hist) })).filter((r) => r.pts.length);
  // Рекорды за последние 30 дней — те, что побили всё, что было до них
  const fresh = [];
  for (const r of rows) {
    let prevBest = 0;
    for (const p of r.pts) {
      if (p.ts >= since && prevBest && p.best > prevBest + 0.01) fresh.push({ id: r.id, p });
      prevBest = Math.max(prevBest, p.best);
    }
  }
  const prs = fresh.sort((a, b) => b.p.ts - a.p.ts).filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i).slice(0, 5);
  return `
    <div class="stat-tiles">
      <div class="stat-tile"><b>${last30.length}</b><span>тренировок за 30 дней</span></div>
      <div class="stat-tile"><b>${tons(last30.reduce((a, w) => a + workoutVolume(w), 0))}</b><span>тоннаж за 30 дней</span></div>
      <div class="stat-tile"><b>${prs.length}</b><span>${plural(prs.length, 'рекорд', 'рекорда', 'рекордов')} за 30 дней</span></div>
    </div>
    ${prs.length ? `<section class="card">
      <h2 class="with-ico">${icon('trophy')} Новые рекорды</h2>
      ${prs.map(({ id, p }) => `<button class="pr-row" data-pex="${esc(id)}"><span class="grow"><b>${esc(exById(id).name)}</b><small class="muted">${prettyDate(p.date)}</small></span><span class="pr-val">${fmt1(p.top.kg)} кг × ${p.top.reps}</span></button>`).join('')}
    </section>` : ''}
    <section class="card">
      <h2>Упражнения</h2>
      <p class="muted small">Линия — расчётный максимум на 1 повтор по каждой тренировке. Нажмите, чтобы открыть график.</p>
      ${rows.map(({ id, pts }) => {
        const first = pts[0].best, lastP = pts[pts.length - 1], d = lastP.best - first;
        const best = pts.reduce((a, p) => (p.best > a.best ? p : a));
        return `<button class="pex-row" data-pex="${esc(id)}">
          <span class="pex-name"><b>${esc(exById(id).name)}</b><small class="muted">рекорд ${fmt1(best.top.kg)} кг × ${best.top.reps} · ${pts.length} ${plural(pts.length, 'тренировка', 'тренировки', 'тренировок')}</small></span>
          ${sparkline(pts.slice(-12).map((p) => p.best))}
          <span class="pex-d ${pts.length < 2 ? '' : d > 0.05 ? 'up' : d < -0.05 ? 'down' : ''}">${pts.length < 2 ? '—' : (d > 0 ? '+' : d < 0 ? '−' : '') + fmt1(Math.abs(d)) + ' кг'}</span>
        </button>`;
      }).join('')}
      <button class="btn ghost block" data-pickex>Найти упражнение</button>
    </section>`;
}

// ---------- Шаблоны ----------
// Название связки по числу упражнений: 2 — суперсет, 3 — мегасет, 4 — ультрасет, 5 и больше — гигасет
function setName(n) {
  return n >= 5 ? 'Гигасет' : n === 4 ? 'Ультрасет' : n === 3 ? 'Мегасет' : 'Суперсет';
}
function runSize(list, i) {
  const id = list[i].ss;
  if (!id) return 1;
  let a = i, b = i;
  while (a > 0 && list[a - 1].ss === id) a--;
  while (b < list.length - 1 && list[b + 1].ss === id) b++;
  return b - a + 1;
}

// Переключатель «Суперсет с предыдущим»: строка со значком-звеном, названием предыдущего упражнения и тумблером
function ssToggle(attr, on, prevName) {
  return `<label class="ss-toggle${on ? ' on' : ''}">
    <span class="ss-link">${icon('link')}</span>
    <span class="ss-text">${on ? 'В суперсете' : 'Суперсет'}<small>с предыдущим: ${esc(prevName)}</small></span>
    <input type="checkbox" class="switch sm" ${attr} ${on ? 'checked' : ''}>
  </label>`;
}

function editTemplate(id) {
  const orig = state.templates.find((t) => t.id === id);
  const t = orig ? JSON.parse(JSON.stringify(orig)) : { id: uid(), name: '', exercises: [] };
  t.restBetween ??= defaultRestBetween();
  t.days = daysOf(t);
  const was = JSON.stringify(t);
  const s = sheet('', { tall: true, guard: () => JSON.stringify(t) !== was });
  let ssAnim = null; // { i, join } — какую связку анимировать после перерисовки
  const draw = () => {
    s.el.innerHTML = `
      <h2>${orig ? 'Шаблон' : 'Новый шаблон'}</h2>
      <label class="field"><span>Название</span><input data-name value="${esc(t.name)}" placeholder="Напр. День 1 — Верх"></label>
      <div class="field"><span>Дни недели</span><div class="wd-row">${WD.map((d, i) => `<button class="wd${t.days.includes(i) ? ' on' : ''}" data-wd="${i}" aria-pressed="${t.days.includes(i)}">${d}</button>`).join('')}</div></div>
      <label class="field"><span>Заметка к дню (разминка, акценты)</span><input data-tnote value="${esc(t.note || '')}" placeholder="Необязательно"></label>
      ${restTile(t.restBetween)}
      <div class="tpl-ex-list">${t.exercises.map((e, i) => {
        const inSS = e.ss && ((t.exercises[i - 1] || {}).ss === e.ss || (t.exercises[i + 1] || {}).ss === e.ss);
        const linked = i > 0 && e.ss && t.exercises[i - 1].ss === e.ss;
        return `<div class="tpl-ex ${inSS ? 'ss' : ''} ${linked ? 'ss-cont' : ''}" data-i="${i}" data-ss="${inSS ? e.ss : ''}">
          <div class="tpl-ex-head"><span class="grip" aria-hidden="true"></span><b>${esc(exById(e.exId).name)}</b>${inSS ? `<span class="ss-badge">${setName(runSize(t.exercises, i)).toLowerCase()}</span>` : ''}
            <span class="tpl-ex-actions">
              ${i > 0 ? `<button class="icon-btn sm ss-btn${linked ? ' on' : ''}" data-sslink="${i}" aria-label="${linked ? 'Убрать из суперсета' : 'Суперсет с предыдущим'}" aria-pressed="${linked}">${icon('link')}</button>` : ''}
              <button class="icon-btn sm" data-rm="${i}" aria-label="Удалить">${icon('close')}</button>
            </span></div>
          <div class="grid3">
            <label class="field"><span>Подходы</span><input data-k="sets" inputmode="numeric" value="${e.sets}"></label>
            <label class="field"><span>Повторы</span><input data-k="reps" value="${esc(e.reps)}" placeholder="8-10"></label>
            <label class="field"><span>${inSS ? 'Отдых круга, с' : 'Отдых, с'}</span><input data-k="rest" inputmode="numeric" value="${e.rest}"></label>
          </div>
          <input class="note" data-k="note" value="${esc(e.note || '')}" placeholder="Заметка (вес, темп, техника)">
        </div>`;
      }).join('')}</div>
      <button class="btn ghost block" data-add>+ Упражнение</button>
      <button class="btn primary block" data-save>Сохранить</button>
      ${orig ? '<button class="btn danger-text block" data-del>Удалить шаблон</button>' : ''}
      <p class="muted small">Порядок: зажмите упражнение и перетащите. Если вынести упражнение из суперсета, оно из него выйдет.</p>
      <p class="muted small">В суперсете одна галочка засчитывает подход во всех упражнениях, отдых общий — после каждого круга.</p>`;
    s.el.querySelector('[data-name]').addEventListener('input', (ev) => (t.name = ev.target.value));
    s.el.querySelector('[data-tnote]').addEventListener('input', (ev) => (t.note = ev.target.value));
    s.el.querySelectorAll('[data-wd]').forEach((b) => b.addEventListener('click', () => {
      const i = +b.dataset.wd, on = !t.days.includes(i);
      t.days = WD.map((_, k) => k).filter((k) => (k === i ? on : t.days.includes(k)));
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); vibrate(8);
    }));
    bindRestTile(s.el, () => t.restBetween, (v) => (t.restBetween = v));
    s.el.querySelectorAll('.tpl-ex').forEach((box) => {
      const e = t.exercises[+box.dataset.i];
      box.querySelectorAll('[data-k]').forEach((inp) => inp.addEventListener('input', () => {
        const k = inp.dataset.k;
        e[k] = k === 'sets' || k === 'rest' ? Math.max(0, r0(num(inp.value))) : inp.value;
        // отдых суперсета общий — синхронизируем у всех его упражнений
        if (k === 'rest' && e.ss) s.el.querySelectorAll(`.tpl-ex[data-ss="${e.ss}"]`).forEach((o) => {
          if (o === box) return;
          t.exercises[+o.dataset.i].rest = e.rest;
          o.querySelector('[data-k="rest"]').value = e.rest;
        });
      }));
    });
    // Цепочка: одно нажатие — суперсет с предыдущим, ещё одно — разъединить
    s.el.querySelectorAll('[data-sslink]').forEach((b) => b.addEventListener('click', () => {
      const i = +b.dataset.sslink, prev = t.exercises[i - 1], cur = t.exercises[i];
      const join = !(cur.ss && prev.ss === cur.ss);
      if (join) {
        prev.ss ||= uid(); cur.ss = prev.ss;
        t.exercises.forEach((x) => x.ss === prev.ss && (x.rest = prev.rest));
      }
      else {
        // разрываем цепочку: этот и следующие из той же группы получают новый id
        const old = cur.ss, nid = uid();
        for (let j = i; j < t.exercises.length && t.exercises[j].ss === old; j++) t.exercises[j].ss = nid;
      }
      normalizeSS(t.exercises);
      vibrate(join ? 18 : 10);
      ssAnim = { i, join };
      draw();
    }));
    enableReorder(s.el.querySelector('.tpl-ex-list'), {
      item: '.tpl-ex', scroller: s.el,
      onMove: (from, to) => { moveItem(t.exercises, from, to); draw(); },
    });
    s.el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { t.exercises.splice(+b.dataset.rm, 1); normalizeSS(t.exercises); draw(); }));
    s.el.querySelector('[data-add]').addEventListener('click', () => pickExercise((ex) => {
      t.exercises.push({ exId: ex.id, sets: 3, reps: '8-10', rest: 90, note: '', ss: null });
      draw();
    }));
    s.el.querySelector('[data-save]').addEventListener('click', () => {
      if (!t.name.trim()) return toast('Введите название');
      t.exercises.forEach((e) => { e.sets = Math.min(20, Math.max(1, e.sets || 1)); e.rest = Math.min(3600, e.rest); });
      if (orig) Object.assign(orig, t); else state.templates.push(t);
      save(); s.close(); render();
    });
    if (ssAnim) {
      const { i, join } = ssAnim;
      ssAnim = null;
      playSSAnim(s.el.querySelector(`.tpl-ex[data-i="${i}"]`), s.el.querySelector(`.tpl-ex[data-i="${i - 1}"]`), join);
    }
    const del = s.el.querySelector('[data-del]');
    del && del.addEventListener('click', async () => {
      if (!(await confirmSheet(`Удалить шаблон «${t.name}»? История тренировок останется.`))) return;
      state.templates = state.templates.filter((x) => x.id !== t.id);
      save(); s.close(); render();
    });
  };
  draw();
}

// ---------- Активная тренировка ----------
// Плитка «Отдых между упражнениями» со степпером ±15 с — отдельно от обычных полей
const fmtRest = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec} с`);
function restTile(sec) {
  return `<div class="rest-tile" data-resttile>
    <span class="rt-ico">${icon('timer')}</span>
    <span class="rt-text">Отдых между упражнениями</span>
    <span class="rt-step">
      <button class="st-btn" data-rd="-15" aria-label="Меньше">−</button>
      <b data-rv>${fmtRest(sec)}</b>
      <button class="st-btn" data-rd="15" aria-label="Больше">+</button>
    </span>
  </div>`;
}
function bindRestTile(el, get, set, onChange) {
  const tile = el.querySelector('[data-resttile]');
  tile.querySelectorAll('[data-rd]').forEach((b) => b.addEventListener('click', () => {
    const v = Math.min(900, Math.max(0, get() + +b.dataset.rd));
    set(v); tile.querySelector('[data-rv]').textContent = fmtRest(v); vibrate(6);
    onChange && onChange(v);
  }));
}

function defaultRestBetween() { return state.settings.restBetween ?? 180; }

function startWorkout(tplId) {
  const t = state.templates.find((x) => x.id === tplId);
  state.activeWorkout = {
    id: uid(), templateId: tplId, name: t ? t.name : 'Тренировка', note: t ? t.note || '' : '', start: Date.now(), end: null,
    restBetween: t && t.restBetween != null ? t.restBetween : defaultRestBetween(),
    exercises: t ? t.exercises.map((e) => newWorkoutEx(e.exId, e)) : [],
  };
  save();
  render();
}
function newWorkoutEx(exId, plan = {}) {
  const prev = lastResult(exId);
  const n = plan.sets || (prev ? prev.sets.length : 3);
  return {
    exId, plan: { sets: plan.sets || null, reps: plan.reps || '', rest: plan.rest ?? 90, note: plan.note || '' },
    ss: plan.ss || null,
    sets: Array.from({ length: n }, (_, i) => {
      const p = prev && (prev.sets[i] || prev.sets[prev.sets.length - 1]);
      return { kg: '', reps: '', fail: false, done: false, phKg: p ? p.kg : '', phReps: p ? p.reps : '' };
    }),
  };
}

function groupOf(w, i) {
  const ss = w.exercises[i].ss;
  if (!ss) return [i];
  let a = i, b = i;
  while (a > 0 && w.exercises[a - 1].ss === ss) a--;
  while (b < w.exercises.length - 1 && w.exercises[b + 1].ss === ss) b++;
  return Array.from({ length: b - a + 1 }, (_, k) => a + k);
}

// Отдых суперсета общий для всех его упражнений — храним одинаковым у каждого
function groupRest(list, g) { return Number(list[g[g.length - 1]].plan ? list[g[g.length - 1]].plan.rest : list[g[g.length - 1]].rest) || 0; }
function setGroupRest(w, g, sec) { g.forEach((k) => (w.exercises[k].plan.rest = sec)); }

// Какой отдых запускать после отмеченного подхода (в суперсете — после всего круга)
function restAfter(w, i) {
  const g = groupOf(w, i);
  const allDone = (idx) => w.exercises[idx].sets.every((s) => s.done);
  if (g.every(allDone)) {
    const next = w.exercises[g[g.length - 1] + 1];
    return next
      ? { sec: w.restBetween ?? defaultRestBetween(), label: 'Следующее: ' + exById(next.exId).name }
      : { sec: 0, label: 'Последнее упражнение сделано — можно завершать' };
  }
  const rest = groupRest(w.exercises, g);      // 0 — без отдыха
  if (rest <= 0) return { sec: 0, label: 'Без отдыха — следующий подход' };
  return { sec: rest, label: g.length > 1 ? 'Дальше: ' + exById(w.exercises[g[0]].exId).name : 'Отдых' };
}

let wexAnim = null; // { i, join } — какую связку суперсета анимировать после перерисовки
// Та же анимация, что в шаблонах: карточки притягиваются друг к другу или отскакивают
function playSSAnim(cur, prev, join) {
  const cls = join ? 'ss-joining' : 'ss-parting';
  [cur, prev].forEach((x) => x && x.classList.add(cls));
  cur && cur.classList.add(cls + '-cur');
  prev && prev.classList.add(cls + '-prev');
  setTimeout(() => [cur, prev].forEach((x) => x && x.classList.remove(cls, cls + '-cur', cls + '-prev')), 900);
}

function renderActive() {
  clearInterval(tick);
  const w = state.activeWorkout;
  if (!root._reorder) {
    root._reorder = true;
    enableReorder(root, {
      item: '.wex',
      onMove: (from, to) => { const a = state.activeWorkout; if (!a) return; moveItem(a.exercises, from, to); save(); renderActive(); },
    });
  }
  root.innerHTML = `
    <header class="top">
      <h1 class="grow">${esc(w.name)}</h1>
      <span class="elapsed" data-elapsed></span>
      <button class="icon-btn sm" data-wmenu aria-label="Меню тренировки">${icon('more')}</button>
    </header>
    ${w.note ? `<p class="prev small day-note">${esc(w.note)}</p>` : ''}
    ${w.exercises.map((e, i) => {
      const ex = exById(e.exId);
      const g = groupOf(w, i);
      const prev = lastResult(e.exId, w.start);
      const ssPos = g.length > 1 ? `<span class="ss-badge">${setName(g.length)} ${g.indexOf(i) + 1}/${g.length}</span>` : '';
      return `<section class="card wex ${g.length > 1 ? 'ss' : ''} ${g.length > 1 && i !== g[0] ? 'ss-cont' : ''}" data-ex="${i}" data-ss="${g.length > 1 ? e.ss : ''}">
        <div class="wex-head">
          <span class="grip" aria-hidden="true"></span>
          <button class="wex-name" data-info="${i}">${esc(ex.name)}</button>${ssPos}
          <button class="icon-btn sm" data-exmenu="${i}" aria-label="Меню">${icon('more')}</button>
        </div>
        <p class="muted small">${e.plan.reps ? `План: ${e.sets.length}×${esc(e.plan.reps)} · ` : ''}${(() => { const r = groupRest(w.exercises, g); return r > 0 ? `${g.length > 1 ? 'отдых после круга' : 'отдых'} ${r} с` : 'без отдыха'; })()}${e.plan.note ? ' · ' + esc(e.plan.note) : ''}</p>
        ${prev ? prevBlock(e, prev) : ''}
        ${g.length > 1 && i === g[0] ? `<p class="ss-hint small">${icon('link')} Галочка засчитывает подход сразу во всех упражнениях ${setName(g.length).toLowerCase().replace(/т$/, 'та')}</p>` : ''}
        <div class="sets">
          <div class="set-row head"><span>#</span><span>кг</span><span>повт</span><span>отказ</span><span></span></div>
          ${e.sets.map((s, j) => `
            <div class="set-row ${s.done ? 'done' : ''} ${s.done && s.pr ? 'pr' : ''}" data-set="${j}">
              <span class="set-n">${j + 1}</span>
              <input data-f="kg" class="${s.kgAuto ? 'auto' : ''}" inputmode="decimal" value="${esc(s.kg)}" placeholder="${esc(s.phKg)}">
              <input data-f="reps" class="${s.repsAuto ? 'auto' : ''}" inputmode="numeric" value="${esc(s.reps)}" placeholder="${esc(s.phReps)}">
              <button class="fail ${s.fail ? 'on' : ''}" data-fail aria-label="Отказ">О</button>
              <button class="tick" data-done aria-label="Подход сделан">${icon('check')}</button>
            </div>`).join('')}
        </div>
        <div class="row">
          <button class="btn ghost sm" data-addset="${i}">+ подход</button>
          ${e.sets.length > 1 ? `<button class="btn ghost sm" data-rmset="${i}">− подход</button>` : ''}
        </div>
      </section>`;
    }).join('')}
    <button class="btn ghost block" data-addex>+ Упражнение</button>
    <button class="btn primary block" data-finish>Завершить тренировку</button>
    <button class="btn danger-text block" data-cancel>Отменить тренировку</button>`;

  const el = root.querySelector('[data-elapsed]');
  const upd = () => (el.textContent = fmtDuration((Date.now() - w.start) / 1000));
  upd();
  tick = setInterval(upd, 1000);

  root.querySelectorAll('[data-ex]').forEach((card) => {
    const i = +card.dataset.ex, e = w.exercises[i];
    card.querySelectorAll('[data-set]').forEach((row) => {
      const s = e.sets[+row.dataset.set];
      row.querySelectorAll('[data-f]').forEach((inp) => {
        const f = inp.dataset.f, A = f + 'Auto';
        // Подставленное из прошлого подхода значение исчезает при нажатии — видно подсказкой, можно сразу вводить своё
        inp.addEventListener('focus', () => {
          if (!s[A] || s[f] === '' || s.done) return;
          inp.dataset.was = s[f]; inp.placeholder = s[f]; inp.value = '';
        });
        inp.addEventListener('blur', () => {
          const was = inp.dataset.was;
          if (was === undefined) return;
          delete inp.dataset.was;
          inp.placeholder = f === 'kg' ? s.phKg : s.phReps;
          if (inp.value === '' && s[A]) { inp.value = was; s[f] = was; }
        });
        // у сделанного подхода повторы не могут быть пустыми — возвращаем прежние
        if (f === 'reps') {
          let good = s.reps;
          inp.addEventListener('blur', () => {
            if (!s.done) return;
            if (num(s.reps) > 0) good = s.reps;
            else if (num(good) > 0) { s.reps = good; inp.value = good; save(); }
          });
        }
        inp.addEventListener('input', () => {
          s[f] = inp.value; s[A] = false;
          delete inp.dataset.was;
          inp.classList.remove('auto');
          // Вес и повторы переносятся во все следующие несделанные подходы, которые вы не меняли вручную
          const j = +row.dataset.set;
          e.sets.forEach((t, k) => {
            if (k <= j || t.done || (t[f] !== '' && !t[A])) return;
            t[f] = inp.value; t[A] = inp.value !== '';
            const other = card.querySelector(`[data-set="${k}"] [data-f="${f}"]`);
            if (other && other !== document.activeElement) { other.value = inp.value; other.classList.toggle('auto', t[A]); }
          });
          save();
        });
      });
      row.querySelector('[data-fail]').addEventListener('click', (ev) => {
        s.fail = !s.fail; ev.currentTarget.classList.toggle('on', s.fail); save();
      });
      row.querySelector('[data-done]').addEventListener('click', () => {
        const j = +row.dataset.set, g = groupOf(w, i);
        // В суперсете одна галочка засчитывает подход сразу во всех его упражнениях (у каждого свои вес и повторы)
        const round = g.map((k) => ({ k, ex: w.exercises[k], set: w.exercises[k].sets[j] })).filter((x) => x.set);
        if (!s.done) {
          const todo = round.filter((x) => !x.set.done);
          for (const { ex, set } of todo) {
            const reps = set.reps !== '' ? set.reps : set.phReps;
            if (reps === '' || num(reps) <= 0) return toast(round.length > 1 ? 'Введите повторения: ' + exById(ex.exId).name : 'Введите повторения');
          }
          const records = [];
          for (const { ex, set } of todo) {
            if (set.kg === '' && set.phKg !== '') set.kg = set.phKg;       // пусто — берём прошлый результат
            if (set.reps === '' && set.phReps !== '') set.reps = set.phReps;
            set.done = true; w.lastAt = Date.now();
            const rec = bestBefore(ex.exId, w.start), cur = e1rm(num(set.kg), num(set.reps));
            if (rec && cur > rec + 0.01 && !ex.sets.some((t) => t !== set && t.done && e1rm(num(t.kg), num(t.reps)) >= cur)) {
              set.pr = true; records.push(exById(ex.exId).name);
            }
          }
          vibrate(30);
          if (records.length) setTimeout(() => toast('🏆 Новый рекорд: ' + records.join(', ')), 50);
          const r = restAfter(w, i);
          if (r.sec > 0) Timer.start(r.sec, r.label); else toast(r.label);
        } else {
          round.forEach(({ set }) => { set.done = false; set.pr = false; });
        }
        save(); renderActive();
      });
    });
  });
  root.querySelectorAll('[data-addset]').forEach((b) => b.addEventListener('click', () => {
    const e = w.exercises[+b.dataset.addset], last = e.sets[e.sets.length - 1];
    e.sets.push({ kg: last ? last.kg : '', kgAuto: !!(last && last.kg !== ''), reps: last ? last.reps : '', repsAuto: !!(last && last.reps !== ''), fail: false, done: false, phKg: last ? last.kg || last.phKg : '', phReps: last ? last.reps || last.phReps : '' });
    save(); renderActive();
  }));
  root.querySelectorAll('[data-rmset]').forEach((b) => b.addEventListener('click', () => {
    const e = w.exercises[+b.dataset.rmset], gone = e.sets.pop();
    save(); renderActive();
    // пустой подход убираем молча, с записанными числами — с возможностью вернуть
    if (gone && (gone.done || (gone.kg !== '' && !gone.kgAuto) || (gone.reps !== '' && !gone.repsAuto))) undoActive(w, 'Подход удалён', () => {
      if (!w.exercises.includes(e)) return;
      e.sets.push(gone);
    });
  }));
  root.querySelectorAll('[data-info]').forEach((b) => b.addEventListener('click', () => showProgress(w.exercises[+b.dataset.info].exId)));
  root.querySelectorAll('[data-exmenu]').forEach((b) => b.addEventListener('click', () => exMenu(+b.dataset.exmenu)));
  root.querySelector('[data-addex]').addEventListener('click', () => pickExercise((ex) => {
    w.exercises.push(newWorkoutEx(ex.id)); save(); renderActive();
  }));
  root.querySelector('[data-finish]').addEventListener('click', finishWorkout);
  root.querySelector('[data-wmenu]').addEventListener('click', workoutMenu);
  if (wexAnim) {
    const { i, join } = wexAnim;
    wexAnim = null;
    const cur = root.querySelector(`.wex[data-ex="${i}"]`);
    cur && requestAnimationFrame(() => {
      cur.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      playSSAnim(cur, root.querySelector(`.wex[data-ex="${i - 1}"]`), join);
    });
  }
  root.querySelector('[data-cancel]').addEventListener('click', async () => {
    if (!(await confirmSheet('Отменить тренировку? Записанные подходы не сохранятся.', 'Отменить тренировку'))) return;
    state.activeWorkout = null; Timer.stop(); save(); render();
  });
}

// Отмена удаления в идущей тренировке
function undoActive(w, text, back) {
  toast(text, 5000, {
    action: 'Отменить',
    onAction: () => {
      if (state.activeWorkout !== w) return;
      back(); save();
      if (root && !root.hidden) renderActive();
    },
  });
}

// Меню всей тренировки: отдых между упражнениями (по умолчанию — из шаблона)
function workoutMenu() {
  const w = state.activeWorkout;
  w.restBetween ??= defaultRestBetween();
  const tpl = state.templates.find((x) => x.id === w.templateId);
  const s = sheet(`<h2>${esc(w.name)}</h2>
    ${restTile(w.restBetween)}
    ${tpl ? `<button class="btn ghost block tpl-save" data-wtpl></button>` : ''}
    <button class="btn primary block" data-close>Готово</button>`, { onClose: () => save() });
  const btn = s.el.querySelector('[data-wtpl]');
  // Кнопка активна, только когда значение отличается от шаблона
  const sync = () => {
    if (!btn) return;
    const same = (tpl.restBetween ?? defaultRestBetween()) === w.restBetween;
    btn.disabled = same;
    btn.classList.toggle('saved', same);
    btn.innerHTML = same ? `${icon('check')} Как в шаблоне «${esc(tpl.name)}»` : `Сохранить в шаблон «${esc(tpl.name)}»`;
  };
  sync();
  bindRestTile(s.el, () => w.restBetween, (v) => { w.restBetween = v; save(); }, sync);
  btn && btn.addEventListener('click', () => { tpl.restBetween = w.restBetween; save(); vibrate(15); sync(); });
}

function exMenu(i) {
  const w = state.activeWorkout, exRef = w.exercises[i];
  const restLabel = () => (groupOf(w, i).length > 1 ? 'Отдых между подходами суперсета, с' : 'Отдых между подходами, с');
  const s = sheet(`<h2>${esc(exById(exRef.exId).name)}</h2>
    <label class="field"><span data-restlabel>${restLabel()}</span><input data-rest inputmode="numeric" value="${groupRest(w.exercises, groupOf(w, i))}"></label>
    <button class="btn ghost block" data-swap>Заменить упражнение</button>
    ${i > 0 ? ssToggle('data-sslink', !!(exRef.ss && w.exercises[i - 1].ss === exRef.ss), exById(w.exercises[i - 1].exId).name) : ''}
    <button class="btn danger-text block" data-rm>Удалить из тренировки</button>
    <button class="btn primary block" data-close>Готово</button>`, {
    onClose: () => {
      if (w.exercises[i] === exRef) setGroupRest(w, groupOf(w, i), Math.max(0, r0(num(restInp.value))));
      save(); renderActive();
    },
  });
  const restInp = s.el.querySelector('[data-rest]');
  s.el.querySelector('[data-swap]').addEventListener('click', () => {
    s.close();
    pickExercise((ex) => {
      const old = w.exercises[i];
      const fresh = newWorkoutEx(ex.id, { ...old.plan, sets: old.sets.length, ss: old.ss });
      w.exercises[i] = fresh; save(); renderActive();
    });
  });
  const ssb = s.el.querySelector('[data-sslink]');
  ssb && ssb.addEventListener('change', () => {
    const cur = w.exercises[i], prev = w.exercises[i - 1];
    const typed = Math.max(0, r0(num(restInp.value)));
    if (ssb.checked) {
      prev.ss ||= uid(); cur.ss = prev.ss;
      normalizeSS(w.exercises);
      // присоединяемся к суперсету предыдущего — берём его отдых
      const r = groupRest(w.exercises, groupOf(w, i - 1).filter((k) => k !== i));
      setGroupRest(w, groupOf(w, i), r); restInp.value = r;
    } else {
      const old = cur.ss, nid = uid();
      for (let j = i; j < w.exercises.length && w.exercises[j].ss === old; j++) w.exercises[j].ss = nid;
      normalizeSS(w.exercises);
      setGroupRest(w, groupOf(w, i), typed);
    }
    s.el.querySelector('[data-restlabel]').textContent = restLabel();
    const row = ssb.closest('.ss-toggle');
    row.classList.toggle('on', ssb.checked);
    row.querySelector('.ss-text').firstChild.textContent = ssb.checked ? 'В суперсете' : 'Суперсет';
    vibrate(ssb.checked ? 18 : 10);
    save();
    // Карточки за меню соединяются сразу, меню остаётся открытым
    wexAnim = { i, join: ssb.checked };
    renderActive();
  });
  s.el.querySelector('[data-rm]').addEventListener('click', () => {
    const links = w.exercises.map((e) => [e, e.ss]);
    w.exercises.splice(i, 1); normalizeSS(w.exercises); s.close();
    undoActive(w, `Удалено: ${exById(exRef.exId).name}`, () => {
      if (w.exercises.includes(exRef)) return;
      w.exercises.splice(Math.min(i, w.exercises.length), 0, exRef);
      links.forEach(([e, ss]) => { e.ss = ss; });
      normalizeSS(w.exercises);
    });
  });
}

async function finishWorkout() {
  const w = state.activeWorkout;
  // Числа введены, а галочка не нажата — спросим, чтобы подход не пропал молча
  const typed = w.exercises.flatMap((e) => e.sets.filter((s) => !s.done && ((s.kg !== '' && !s.kgAuto) || (s.reps !== '' && !s.repsAuto)) && num(s.reps !== '' ? s.reps : s.phReps) > 0));
  if (typed.length) {
    const what = await choose(`Числа введены, но не отмечены галочкой: ${typed.length} ${plural(typed.length, 'подход', 'подхода', 'подходов')}. Засчитать?`, [['yes', 'Засчитать', 'primary'], ['no', 'Завершить без них']]);
    if (!what || state.activeWorkout !== w) return;
    if (what === 'yes') typed.forEach((s) => {
      if (s.kg === '') s.kg = s.phKg;
      if (s.reps === '') s.reps = s.phReps;
      s.done = true;
    });
  }
  const doneSets = w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done && num(s.reps) > 0).length, 0);
  if (!doneSets) {
    if (!(await confirmSheet('Ни один подход не отмечен. Закончить без сохранения?', 'Закончить'))) return;
    state.activeWorkout = null; Timer.stop(); save(); return render();
  }
  // Забыли завершить: после последнего подхода прошло больше часа
  let endAt = Date.now();
  if (w.lastAt && endAt - w.lastAt > 60 * 60000) {
    const last = w.lastAt + 60000;
    const what = await choose('После последнего подхода прошло больше часа. Когда закончилась тренировка?', [
      ['last', `Сразу после него — ${hoursMin((last - w.start) / 1000)}`, 'primary'], ['now', `Сейчас — ${hoursMin((endAt - w.start) / 1000)}`]]);
    if (state.activeWorkout !== w) return;
    if (!what) { save(); return renderActive(); }
    if (what === 'last') endAt = last;
  }
  const tpl = w.templateId ? state.templates.find((x) => x.id === w.templateId) : null;
  const planned = w.exercises.map((e) => ({
    exId: e.exId,
    sets: Math.max(1, e.sets.length),
    reps: e.plan?.reps || '',
    rest: e.plan?.rest ?? 90,
    note: e.plan?.note || '',
    ss: e.ss || null,
  }));
  const linkAt = (arr, idx) => idx > 0 && !!arr[idx].ss && arr[idx].ss === arr[idx - 1].ss;
  const tplChanged = !!(tpl && (
    (tpl.restBetween ?? defaultRestBetween()) !== (w.restBetween ?? defaultRestBetween()) ||
    tpl.exercises.length !== planned.length ||
    tpl.exercises.some((te, idx) => {
      const pe = planned[idx];
      return te.exId !== pe.exId || te.sets !== pe.sets || (te.rest ?? 90) !== pe.rest || linkAt(tpl.exercises, idx) !== linkAt(planned, idx);
    })
  ));
  w.end = endAt; delete w.lastAt;
  // в историю — только сделанные подходы, числа приводим к числам
  w.exercises = w.exercises.map((e) => ({
    exId: e.exId, ss: e.ss, plan: e.plan,
    sets: e.sets.filter((s) => s.done && num(s.reps) > 0).map((s) => ({ kg: num(s.kg), reps: num(s.reps), fail: s.fail, done: true })),
  })).filter((e) => e.sets.length);
  const records = newRecords(w);
  state.workouts.push(w);
  state.activeWorkout = null;
  Timer.stop();
  save();
  render();
  const s = sheet(`<h2 class="done-title">${icon('trophy')} Готово</h2>
    <p>${fmtDuration((w.end - w.start) / 1000)} · подходов: ${doneSets} · ${fmt1(workoutVolume(w) / 1000)} т тоннаж</p>
    ${records.length ? `<h3>Новые рекорды</h3><ul>${records.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    ${tplChanged ? `<button class="btn ghost block tpl-save" data-updtpl>Обновить шаблон «${esc(tpl.name)}»</button>` : ''}
    <button class="btn primary block" data-close>Отлично</button>`);
  const ub = s.el.querySelector('[data-updtpl]');
  ub && ub.addEventListener('click', () => {
    tpl.restBetween = w.restBetween ?? defaultRestBetween();
    tpl.exercises = normalizeSS(planned);
    save(); vibrate(15); render();
    ub.disabled = true;
    ub.classList.add('saved');
    ub.innerHTML = `${icon('check')} Шаблон обновлён`;
  });
}

function newRecords(w) {
  const out = [];
  for (const e of w.exercises) {
    let prevBest = 0, prevMax = 0;
    for (const old of state.workouts) for (const oe of old.exercises) if (oe.exId === e.exId) for (const s of oe.sets) {
      prevBest = Math.max(prevBest, e1rm(s.kg, s.reps)); prevMax = Math.max(prevMax, s.kg);
    }
    if (!prevBest) continue; // первый раз — не рекорд
    const best = Math.max(...e.sets.map((s) => e1rm(s.kg, s.reps)));
    const max = Math.max(...e.sets.map((s) => s.kg));
    const name = exById(e.exId).name;
    if (max > prevMax) out.push(`${name}: макс. вес ${fmt1(max)} кг`);
    else if (best > prevBest + 0.01) out.push(`${name}: расчётный 1ПМ ${fmt1(best)} кг`);
  }
  return out;
}

// ---------- Просмотр ----------
function showWorkout(id) {
  const w = state.workouts.find((x) => x.id === id);
  if (!w) return;
  const s = sheet(`<h2>${esc(w.name)}</h2>
    <p class="muted">${prettyDate(todayKey(new Date(w.start)))} · ${fmtDuration((w.end - w.start) / 1000)} · ${fmt1(workoutVolume(w) / 1000)} т</p>
    ${w.exercises.map((e) => `<div class="hist-ex"><b>${esc(exById(e.exId).name)}</b><span>${e.sets.map(setStr).join(', ')}</span></div>`).join('')}
    <p class="muted small"><sup>о</sup> — до отказа</p>
    <button class="btn ghost block" data-editw>${icon('edit')} Изменить</button>
    <button class="btn danger-text block" data-del>Удалить тренировку</button>`, { tall: true });
  s.el.querySelector('[data-editw]').addEventListener('click', () => { s.close(); editWorkout(id); });
  s.el.querySelector('[data-del]').addEventListener('click', async () => {
    if (!(await confirmSheet('Удалить эту тренировку из истории?'))) return;
    state.workouts = state.workouts.filter((x) => x.id !== id);
    save(); s.close(); render();
  });
}

function editWorkout(id) {
  const w = state.workouts.find((x) => x.id === id);
  if (!w) return;
  const d = JSON.parse(JSON.stringify(w));
  let dateStr = todayKey(new Date(d.start));
  let durVal = String(Math.max(1, Math.round((d.end - d.start) / 60000)));
  const shot = () => JSON.stringify([d, dateStr, durVal]), was = shot();
  const s = sheet('', { tall: true, guard: () => shot() !== was });
  const draw = () => {
    s.el.innerHTML = `
      <h2>Изменить тренировку</h2>
      <label class="field"><span>Название</span><input data-wname value="${esc(d.name)}"></label>
      <div class="grid2">
        <label class="field"><span>Дата</span><input type="date" data-wdate value="${dateStr}"></label>
        <label class="field"><span>Длительность, мин</span><input inputmode="numeric" data-wdur value="${esc(durVal)}"></label>
      </div>
      ${d.exercises.map((e, i) => `
        <div class="tpl-ex" data-ei="${i}">
          <div class="tpl-ex-head"><b>${esc(exById(e.exId).name)}</b>
            <button class="icon-btn sm" data-rmex="${i}" aria-label="Удалить">${icon('close')}</button>
          </div>
          <div class="sets">
            <div class="set-row edit-set head"><span>#</span><span>кг</span><span>повт</span><span>отказ</span><span></span></div>
            ${e.sets.map((st, j) => `
              <div class="set-row edit-set" data-si="${j}">
                <span class="set-n">${j + 1}</span>
                <input data-f="kg" inputmode="decimal" value="${esc(st.kg)}">
                <input data-f="reps" inputmode="numeric" value="${esc(st.reps)}">
                <button class="fail ${st.fail ? 'on' : ''}" data-fail aria-label="Отказ">О</button>
                <button class="icon-btn sm" data-rms="${j}" aria-label="Удалить">${icon('close')}</button>
              </div>`).join('')}
          </div>
          <button class="btn ghost sm" data-adds="${i}">+ подход</button>
        </div>`).join('')}
      <button class="btn ghost block" data-addex>+ Упражнение</button>
      <button class="btn primary block" data-save>Сохранить</button>`;

    s.el.querySelector('[data-wname]').addEventListener('input', (ev) => (d.name = ev.target.value));
    s.el.querySelector('[data-wdate]').addEventListener('change', (ev) => { if (ev.target.value) dateStr = ev.target.value; });
    s.el.querySelector('[data-wdur]').addEventListener('input', (ev) => (durVal = ev.target.value));
    s.el.querySelectorAll('[data-ei]').forEach((box) => {
      const i = +box.dataset.ei, e = d.exercises[i];
      box.querySelectorAll('[data-si]').forEach((row) => {
        const j = +row.dataset.si, st = e.sets[j];
        row.querySelectorAll('[data-f]').forEach((inp) => inp.addEventListener('input', () => { st[inp.dataset.f] = inp.value; }));
        row.querySelector('[data-fail]').addEventListener('click', (ev) => { st.fail = !st.fail; ev.currentTarget.classList.toggle('on', st.fail); });
        row.querySelector('[data-rms]').addEventListener('click', () => { e.sets.splice(j, 1); draw(); });
      });
    });
    s.el.querySelectorAll('[data-adds]').forEach((b) => b.addEventListener('click', () => {
      const e = d.exercises[+b.dataset.adds], last = e.sets[e.sets.length - 1];
      e.sets.push({ kg: last ? last.kg : 0, reps: last ? last.reps : 10, fail: false, done: true });
      draw();
    }));
    s.el.querySelectorAll('[data-rmex]').forEach((b) => b.addEventListener('click', () => { d.exercises.splice(+b.dataset.rmex, 1); normalizeSS(d.exercises); draw(); }));
    s.el.querySelector('[data-addex]').addEventListener('click', () => pickExercise((ex) => {
      d.exercises.push({ exId: ex.id, ss: null, plan: {}, sets: [{ kg: 0, reps: 10, fail: false, done: true }] });
      draw();
    }));
    s.el.querySelector('[data-save]').addEventListener('click', () => {
      const cleaned = d.exercises.map((e) => ({
        ...e,
        sets: e.sets.map((st) => ({ kg: num(st.kg), reps: num(st.reps), fail: !!st.fail, done: true })).filter((st) => st.reps > 0),
      })).filter((e) => e.sets.length);
      if (!cleaned.length) return toast('Добавьте хотя бы один подход');
      const oldD = new Date(w.start), newD = parseKey(dateStr);
      newD.setHours(oldD.getHours(), oldD.getMinutes(), oldD.getSeconds(), 0);
      w.name = d.name.trim() || w.name;
      w.start = newD.getTime();
      w.end = w.start + Math.max(1, r0(num(durVal)) || 1) * 60000;
      w.exercises = normalizeSS(cleaned);
      save(); s.close(); render(); toast('Сохранено');
    });
  };
  draw();
}

let progMetric = 'best';
function showProgress(exId) {
  const ex = exById(exId);
  const pts = exStats(exId);
  if (!pts.length) return sheet(`<h2>${esc(ex.name)}</h2><p class="muted">Пока нет данных по этому упражнению.</p>`, { tall: true });
  const best = pts.reduce((a, p) => (p.best > a.best ? p : a));
  const maxP = pts.reduce((a, p) => (p.max > a.max ? p : a));
  const s = sheet(`<h2>${esc(ex.name)}</h2>
    <div class="stat-tiles">
      <div class="stat-tile"><b>${fmt1(maxP.max)} кг</b><span>рекорд веса · ${shortDate(maxP.date)}</span></div>
      <div class="stat-tile"><b>${fmt1(best.best)} кг</b><span>лучший 1ПМ · ${shortDate(best.date)}</span></div>
      <div class="stat-tile"><b>${pts.length}</b><span>${plural(pts.length, 'тренировка', 'тренировки', 'тренировок')}</span></div>
    </div>
    <div class="seg sm" data-metric>
      <button data-m="best" class="${progMetric === 'best' ? 'on' : ''}">1ПМ</button>
      <button data-m="max" class="${progMetric === 'max' ? 'on' : ''}">Макс. вес</button>
      <button data-m="vol" class="${progMetric === 'vol' ? 'on' : ''}">Тоннаж</button>
    </div>
    <div data-chart>${bigChart(pts, progMetric)}</div>
    <p class="muted small" data-note>${metricNote(progMetric)}</p>
    <h3>Последние тренировки</h3>
    ${pts.slice(-10).reverse().map((p) => `<div class="hist-ex"><b>${shortDate(p.date)}${p === best ? ` <span class="pr-ico">${icon('trophy')}</span>` : ''}</b><span>${p.sets.map(setStr).join(', ')}</span></div>`).join('')}`, { tall: true });
  segPill(s.el);
  s.el.querySelector('[data-metric]').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-m]');
    if (!b) return;
    progMetric = b.dataset.m;
    s.el.querySelectorAll('[data-metric] button').forEach((x) => x.classList.toggle('on', x === b));
    s.el.querySelector('[data-chart]').innerHTML = bigChart(pts, progMetric);
    s.el.querySelector('[data-note]').textContent = metricNote(progMetric);
  });
}
function metricNote(m) {
  return m === 'best' ? 'Расчётный максимум на 1 повтор (формула Эпли: вес × (1 + повторы/30)) — позволяет сравнивать подходы с разным числом повторов.'
    : m === 'max' ? 'Самый тяжёлый вес за тренировку.' : 'Тоннаж — сумма вес × повторы во всех подходах.';
}
function bigChart(pts, m) {
  const vals = pts.map((p) => (m === 'vol' ? p.vol : m === 'max' ? p.max : p.best));
  const W = 320, H = 150, L = 34, R = 10, T = 12, B = 22;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1) { lo -= 5; hi += 5; }
  const pad = (hi - lo) * 0.12; lo = Math.max(0, lo - pad); hi += pad;
  const x = (i) => (pts.length === 1 ? (L + W - R) / 2 : L + (i / (pts.length - 1)) * (W - L - R));
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const fmtV = (v) => (m === 'vol' ? (v >= 1000 ? fmt1(v / 1000) + 'т' : r0(v)) : r0(v));
  const grid = [0, 0.5, 1].map((f) => { const v = lo + (hi - lo) * f; return `<line x1="${L}" x2="${W - R}" y1="${r1(y(v))}" y2="${r1(y(v))}"/><text x="${L - 6}" y="${r1(y(v)) + 3}" text-anchor="end">${fmtV(v)}</text>`; }).join('');
  const line = pts.map((p, i) => `${r1(x(i))},${r1(y(vals[i]))}`).join(' ');
  const area = `${r1(x(0))},${H - B} ${line} ${r1(x(pts.length - 1))},${H - B}`;
  const bi = vals.indexOf(Math.max(...vals));
  return `<svg class="line-chart big" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="pcg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    <g class="grid">${grid}</g>
    ${pts.length > 1 ? `<polygon class="area" points="${area}"/><polyline points="${line}"/>` : ''}
    ${pts.map((p, i) => `<circle cx="${r1(x(i))}" cy="${r1(y(vals[i]))}" r="${i === bi ? 5 : 3.2}" class="${i === bi ? 'best' : ''}"/>`).join('')}
    <text x="${L}" y="${H - 6}">${shortDate(pts[0].date)}</text>${pts.length > 1 ? `<text x="${W - R}" y="${H - 6}" text-anchor="end">${shortDate(pts[pts.length - 1].date)}</text>` : ''}
  </svg>`;
}

// Для Gemini: краткая сводка последних тренировок
export function contextSummary() {
  return finished().slice(0, 5).map((w) => `${todayKey(new Date(w.start))} ${w.name}: ` +
    w.exercises.map((e) => `${exById(e.exId).name} ${e.sets.map((s) => `${s.kg}×${s.reps}${s.fail ? '(отказ)' : ''}`).join(', ')}`).join('; ')).join('\n');
}
