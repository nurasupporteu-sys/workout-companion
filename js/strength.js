// Вкладка «Силовые»: шаблоны (программа), активная тренировка, подходы, суперсеты, таймер отдыха.
import { state, save } from './store.js';
import { icon } from './icons.js';
import { trName } from './i18n.js';
import { BASE_EXERCISES, MUSCLE_GROUPS } from './exercises.js';
import { $, esc, uid, todayKey, prettyDate, shortDate, num, r0, r1, fmt1, sheet, confirmSheet, toast, vibrate, fmtDuration } from './util.js';
import * as Timer from './timer.js';
import { loadProgram, programLoaded } from './program.js';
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

export function newExercise(name, onDone) {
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
const e1rm = (kg, reps) => (reps <= 1 ? kg : kg * (1 + reps / 30)); // формула Эпли
const setStr = (s) => `${fmt1(s.kg)}×${s.reps}${s.fail ? '<sup>о</sup>' : ''}`;

function workoutVolume(w) {
  return w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).reduce((b, s) => b + s.kg * s.reps, 0), 0);
}

// ---------- Экран ----------
const TODAY_WD = () => ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][new Date().getDay()];

export function render(el) {
  root = el || root;
  clearInterval(tick);
  if (state.activeWorkout) return renderActive();
  const hist = finished();
  root.innerHTML = `
    <header class="top"><h1>Силовые</h1></header>
    <section class="card">
      <h2>Программа</h2>
      ${state.templates.length ? state.templates.map((t) => `
        <div class="tpl">
          <div class="tpl-info" data-edit="${t.id}"><b>${esc(t.name)}</b>${t.name.startsWith(TODAY_WD()) ? ' <em class="tag today-tag">сегодня</em>' : ''}
            <span class="muted small">${t.exercises.length} упр. · ${t.note ? esc(t.note.split('.')[0]) : t.exercises.map((e) => esc(exById(e.exId).name)).slice(0, 3).join(', ') + (t.exercises.length > 3 ? '…' : '')}</span></div>
          <button class="btn primary sm" data-start="${t.id}">Начать</button>
        </div>`).join('') : '<p class="muted">Шаблонов пока нет. Создайте день программы — упражнения, подходы, повторы и отдых.</p>'}
      ${programLoaded() ? '' : '<button class="btn primary block" data-loadprog>Загрузить мою программу</button>'}
      <div class="row">
        <button class="btn ghost" data-newtpl>+ Шаблон</button>
        <button class="btn ghost" data-empty>Пустая тренировка</button>
      </div>
    </section>
    <section class="card">
      <h2>История</h2>
      ${hist.length ? hist.slice(0, 30).map((w) => `
        <button class="entry" data-w="${w.id}">
          <span class="entry-name">${esc(w.name)}<small>${prettyDate(todayKey(new Date(w.start)))}</small></span>
          <span class="entry-g">${fmtDuration((w.end - w.start) / 1000)}</span>
          <span class="entry-k">${fmt1(workoutVolume(w) / 1000)} т</span>
        </button>`).join('') : '<p class="muted">Здесь появятся завершённые тренировки.</p>'}
    </section>
    <section class="card">
      <h2>Прогресс по упражнению</h2>
      <button class="btn ghost block" data-progress>Выбрать упражнение</button>
    </section>`;
  root.querySelector('[data-newtpl]').addEventListener('click', () => editTemplate());
  const lp = root.querySelector('[data-loadprog]');
  lp && lp.addEventListener('click', () => { loadProgram(); toast('Программа загружена: 4 дня'); render(); });
  root.querySelector('[data-empty]').addEventListener('click', () => startWorkout(null));
  root.querySelector('[data-progress]').addEventListener('click', () => pickExercise((ex) => showProgress(ex.id)));
  root.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => startWorkout(b.dataset.start)));
  root.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => editTemplate(b.dataset.edit)));
  root.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => showWorkout(b.dataset.w)));
}

// ---------- Шаблоны ----------
// Название связки по числу упражнений: 2 — суперсет, 3 — мегасет, 4 — ультрасет, 5 и больше — гигасет
export function setName(n) {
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
    <span class="ss-text">${on ? 'В суперсете' : 'Суперсет'}<small>${esc(prevName)}</small></span>
    <input type="checkbox" class="switch sm" ${attr} ${on ? 'checked' : ''}>
  </label>`;
}

function editTemplate(id) {
  const orig = state.templates.find((t) => t.id === id);
  const t = orig ? JSON.parse(JSON.stringify(orig)) : { id: uid(), name: '', exercises: [] };
  const s = sheet('', { tall: true });
  let ssAnim = null; // { i, join } — какую связку анимировать после перерисовки
  const draw = () => {
    s.el.innerHTML = `
      <h2>${orig ? 'Шаблон' : 'Новый шаблон'}</h2>
      <label class="field"><span>Название</span><input data-name value="${esc(t.name)}" placeholder="Напр. День 1 — Верх"></label>
      <label class="field"><span>Заметка к дню (разминка, акценты)</span><input data-tnote value="${esc(t.note || '')}" placeholder="Необязательно"></label>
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
            <label class="field"><span>Отдых, с</span><input data-k="rest" inputmode="numeric" value="${e.rest}"></label>
          </div>
          <input class="note" data-k="note" value="${esc(e.note || '')}" placeholder="Заметка (вес, темп, техника)">
        </div>`;
      }).join('')}</div>
      <button class="btn ghost block" data-add>+ Упражнение</button>
      <button class="btn primary block" data-save>Сохранить</button>
      ${orig ? '<button class="btn danger-text block" data-del>Удалить шаблон</button>' : ''}
      <p class="muted small">Порядок: зажмите упражнение и перетащите. Если вынести упражнение из суперсета, оно из него выйдет.</p>
      <p class="muted small">В суперсете отдых указывается после каждого упражнения (0 — сразу к следующему). Между упражнениями — ${state.settings.restBetween} с (меняется в настройках).</p>`;
    s.el.querySelector('[data-name]').addEventListener('input', (ev) => (t.name = ev.target.value));
    s.el.querySelector('[data-tnote]').addEventListener('input', (ev) => (t.note = ev.target.value));
    s.el.querySelectorAll('.tpl-ex').forEach((box) => {
      const e = t.exercises[+box.dataset.i];
      box.querySelectorAll('[data-k]').forEach((inp) => inp.addEventListener('input', () => {
        const k = inp.dataset.k;
        e[k] = k === 'sets' || k === 'rest' ? Math.max(0, r0(num(inp.value))) : inp.value;
      }));
    });
    // Цепочка: одно нажатие — суперсет с предыдущим, ещё одно — разъединить
    s.el.querySelectorAll('[data-sslink]').forEach((b) => b.addEventListener('click', () => {
      const i = +b.dataset.sslink, prev = t.exercises[i - 1], cur = t.exercises[i];
      const join = !(cur.ss && prev.ss === cur.ss);
      if (join) { prev.ss ||= uid(); cur.ss = prev.ss; }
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
      if (orig) Object.assign(orig, t); else state.templates.push(t);
      save(); s.close(); render();
    });
    if (ssAnim) {
      const { i, join } = ssAnim;
      ssAnim = null;
      const cur = s.el.querySelector(`.tpl-ex[data-i="${i}"]`), prev = s.el.querySelector(`.tpl-ex[data-i="${i - 1}"]`);
      const cls = join ? 'ss-joining' : 'ss-parting';
      [cur, prev].forEach((x) => x && x.classList.add(cls));
      cur && cur.classList.add(cls + '-cur');
      prev && prev.classList.add(cls + '-prev');
      setTimeout(() => [cur, prev].forEach((x) => x && x.classList.remove(cls, cls + '-cur', cls + '-prev')), 900);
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
function startWorkout(tplId) {
  const t = state.templates.find((x) => x.id === tplId);
  state.activeWorkout = {
    id: uid(), templateId: tplId, name: t ? t.name : 'Тренировка', note: t ? t.note || '' : '', start: Date.now(), end: null,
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

// Какой отдых запускать после отмеченного подхода
function restAfter(w, i) {
  const g = groupOf(w, i);
  const ex = w.exercises[i];
  const rest = Number(ex.plan.rest) || 0;      // 0 — без отдыха
  const allDone = (idx) => w.exercises[idx].sets.every((s) => s.done);
  // Внутри суперсета: отдых — тот, что указан у этого упражнения (0 — сразу к следующему)
  if (g.length > 1 && i !== g[g.length - 1]) {
    const next = exById(w.exercises[i + 1].exId).name;
    return rest > 0 ? { sec: rest, label: 'Дальше: ' + next } : { sec: 0, label: 'Сразу: ' + next };
  }
  if (g.every(allDone)) {
    const next = w.exercises[g[g.length - 1] + 1];
    return next
      ? { sec: state.settings.restBetween, label: 'Следующее: ' + exById(next.exId).name }
      : { sec: 0, label: 'Последнее упражнение сделано — можно завершать' };
  }
  if (rest <= 0) return { sec: 0, label: 'Без отдыха — следующий подход' };
  return { sec: rest, label: g.length > 1 ? 'Дальше: ' + exById(w.exercises[g[0]].exId).name : 'Отдых' };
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
        <p class="muted small">${e.plan.reps ? `План: ${e.sets.length}×${esc(e.plan.reps)} · ` : ''}${e.plan.rest > 0 ? `отдых ${e.plan.rest} с` : 'без отдыха'}${e.plan.note ? ' · ' + esc(e.plan.note) : ''}</p>
        ${prev ? `<p class="prev small">Прошлый раз ${shortDate(prev.date)}: ${prev.sets.map(setStr).join(', ')}</p>` : ''}
        <div class="sets">
          <div class="set-row head"><span>#</span><span>кг</span><span>повт</span><span>отказ</span><span></span></div>
          ${e.sets.map((s, j) => `
            <div class="set-row ${s.done ? 'done' : ''}" data-set="${j}">
              <span class="set-n">${j + 1}</span>
              <input data-f="kg" class="${s.kgAuto ? 'auto' : ''}" inputmode="decimal" value="${s.kg}" placeholder="${s.phKg}">
              <input data-f="reps" inputmode="numeric" value="${s.reps}" placeholder="${s.phReps}">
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
      row.querySelectorAll('[data-f]').forEach((inp) => inp.addEventListener('input', () => {
        s[inp.dataset.f] = inp.value;
        if (inp.dataset.f === 'kg') {
          s.kgAuto = false;
          inp.classList.remove('auto');
          // Вес переносится во все следующие несделанные подходы, которые вы не меняли вручную
          const j = +row.dataset.set;
          e.sets.forEach((t, k) => {
            if (k <= j || t.done || (t.kg !== '' && !t.kgAuto)) return;
            t.kg = inp.value; t.kgAuto = inp.value !== '';
            const other = card.querySelector(`[data-set="${k}"] [data-f="kg"]`);
            if (other) { other.value = inp.value; other.classList.toggle('auto', t.kgAuto); }
          });
        }
        save();
      }));
      row.querySelector('[data-fail]').addEventListener('click', (ev) => {
        s.fail = !s.fail; ev.currentTarget.classList.toggle('on', s.fail); save();
      });
      row.querySelector('[data-done]').addEventListener('click', () => {
        if (!s.done) {
          if (s.kg === '' && s.phKg !== '') s.kg = s.phKg;       // пусто — берём прошлый результат
          if (s.reps === '' && s.phReps !== '') s.reps = s.phReps;
          if (s.reps === '' || num(s.reps) <= 0) return toast('Введите повторения');
          s.done = true;
          vibrate(30);
          const r = restAfter(w, i);
          if (r.sec > 0) Timer.start(r.sec, r.label); else toast(r.label);
        } else {
          s.done = false;
        }
        save(); renderActive();
      });
    });
  });
  root.querySelectorAll('[data-addset]').forEach((b) => b.addEventListener('click', () => {
    const e = w.exercises[+b.dataset.addset], last = e.sets[e.sets.length - 1];
    e.sets.push({ kg: last ? last.kg : '', kgAuto: !!(last && last.kg !== ''), reps: '', fail: false, done: false, phKg: last ? last.kg || last.phKg : '', phReps: last ? last.reps || last.phReps : '' });
    save(); renderActive();
  }));
  root.querySelectorAll('[data-rmset]').forEach((b) => b.addEventListener('click', () => {
    w.exercises[+b.dataset.rmset].sets.pop(); save(); renderActive();
  }));
  root.querySelectorAll('[data-info]').forEach((b) => b.addEventListener('click', () => showProgress(w.exercises[+b.dataset.info].exId)));
  root.querySelectorAll('[data-exmenu]').forEach((b) => b.addEventListener('click', () => exMenu(+b.dataset.exmenu)));
  root.querySelector('[data-addex]').addEventListener('click', () => pickExercise((ex) => {
    w.exercises.push(newWorkoutEx(ex.id)); save(); renderActive();
  }));
  root.querySelector('[data-finish]').addEventListener('click', finishWorkout);
  root.querySelector('[data-cancel]').addEventListener('click', async () => {
    if (!(await confirmSheet('Отменить тренировку? Записанные подходы не сохранятся.', 'Отменить тренировку'))) return;
    state.activeWorkout = null; Timer.stop(); save(); render();
  });
}

function exMenu(i) {
  const w = state.activeWorkout;
  const s = sheet(`<h2>${esc(exById(w.exercises[i].exId).name)}</h2>
    <label class="field"><span>Отдых между подходами, с</span><input data-rest inputmode="numeric" value="${w.exercises[i].plan.rest}"></label>
    <button class="btn ghost block" data-swap>Заменить упражнение</button>
    ${i > 0 ? ssToggle('data-sslink', !!(w.exercises[i].ss && w.exercises[i - 1].ss === w.exercises[i].ss), exById(w.exercises[i - 1].exId).name) : ''}
    <button class="btn danger-text block" data-rm>Удалить из тренировки</button>
    <button class="btn primary block" data-close>Готово</button>`, {
    onClose: () => {
      w.exercises[i] && (w.exercises[i].plan.rest = Math.max(0, r0(num(s.el.querySelector('[data-rest]').value))));
      save(); renderActive();
    },
  });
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
    if (ssb.checked) { prev.ss ||= uid(); cur.ss = prev.ss; } else cur.ss = uid();
    normalizeSS(w.exercises);
    const row = ssb.closest('.ss-toggle');
    row.classList.toggle('on', ssb.checked);
    row.querySelector('.ss-text').firstChild.textContent = ssb.checked ? 'В суперсете' : 'Суперсет';
    vibrate(8);
    save();
  });
  s.el.querySelector('[data-rm]').addEventListener('click', () => { w.exercises.splice(i, 1); s.close(); });
}

async function finishWorkout() {
  const w = state.activeWorkout;
  const doneSets = w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0);
  if (!doneSets) {
    if (!(await confirmSheet('Ни один подход не отмечен. Закончить без сохранения?', 'Закончить'))) return;
    state.activeWorkout = null; Timer.stop(); save(); return render();
  }
  w.end = Date.now();
  // в историю — только сделанные подходы, числа приводим к числам
  w.exercises = w.exercises.map((e) => ({
    exId: e.exId, ss: e.ss, plan: e.plan,
    sets: e.sets.filter((s) => s.done).map((s) => ({ kg: num(s.kg), reps: num(s.reps), fail: s.fail, done: true })),
  })).filter((e) => e.sets.length);
  const records = newRecords(w);
  state.workouts.push(w);
  state.activeWorkout = null;
  Timer.stop();
  save();
  render();
  sheet(`<h2 class="done-title">${icon('trophy')} Готово</h2>
    <p>${fmtDuration((w.end - w.start) / 1000)} · подходов: ${doneSets} · ${fmt1(workoutVolume(w) / 1000)} т тоннаж</p>
    ${records.length ? `<h3>Новые рекорды</h3><ul>${records.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    <button class="btn primary block" data-close>Отлично</button>`);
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
    else if (best > prevBest) out.push(`${name}: расчётный 1ПМ ${fmt1(best)} кг`);
  }
  return out;
}

// ---------- Просмотр ----------
function showWorkout(id) {
  const w = state.workouts.find((x) => x.id === id);
  const s = sheet(`<h2>${esc(w.name)}</h2>
    <p class="muted">${prettyDate(todayKey(new Date(w.start)))} · ${fmtDuration((w.end - w.start) / 1000)} · ${fmt1(workoutVolume(w) / 1000)} т</p>
    ${w.exercises.map((e) => `<div class="hist-ex"><b>${esc(exById(e.exId).name)}</b><span>${e.sets.map(setStr).join(', ')}</span></div>`).join('')}
    <p class="muted small"><sup>о</sup> — до отказа</p>
    <button class="btn danger-text block" data-del>Удалить тренировку</button>`, { tall: true });
  s.el.querySelector('[data-del]').addEventListener('click', async () => {
    if (!(await confirmSheet('Удалить эту тренировку из истории?'))) return;
    state.workouts = state.workouts.filter((x) => x.id !== id);
    save(); s.close(); render();
  });
}

function showProgress(exId) {
  const ex = exById(exId);
  const pts = finished().slice().reverse().map((w) => {
    const e = w.exercises.find((x) => x.exId === exId);
    if (!e || !e.sets.length) return null;
    return { date: todayKey(new Date(w.start)), best: Math.max(...e.sets.map((s) => e1rm(s.kg, s.reps))), max: Math.max(...e.sets.map((s) => s.kg)), sets: e.sets };
  }).filter(Boolean);
  let chart = '<p class="muted">Пока нет данных по этому упражнению.</p>';
  if (pts.length) {
    const W = 300, H = 120, lo = Math.min(...pts.map((p) => p.best)) * 0.95, hi = Math.max(...pts.map((p) => p.best)) * 1.02 || 1;
    const x = (i) => (pts.length === 1 ? W / 2 : (i / (pts.length - 1)) * (W - 20) + 10);
    const y = (v) => H - ((v - lo) / (hi - lo || 1)) * (H - 20) - 10;
    chart = `<svg class="line-chart" viewBox="0 0 ${W} ${H + 16}">
      <polyline points="${pts.map((p, i) => `${x(i)},${y(p.best)}`).join(' ')}"/>
      ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.best)}" r="3.5"/>`).join('')}
      <text x="4" y="${H + 14}">${shortDate(pts[0].date)}</text><text x="${W - 4}" y="${H + 14}" text-anchor="end">${shortDate(pts[pts.length - 1].date)}</text>
    </svg>
    <p class="muted small">Линия — расчётный 1ПМ (по формуле Эпли: вес × (1 + повторы/30)).</p>
    <p>Рекорд веса: <b>${fmt1(Math.max(...pts.map((p) => p.max)))} кг</b> · лучший 1ПМ: <b>${fmt1(Math.max(...pts.map((p) => p.best)))} кг</b></p>
    ${pts.slice(-8).reverse().map((p) => `<div class="hist-ex"><b>${shortDate(p.date)}</b><span>${p.sets.map(setStr).join(', ')}</span></div>`).join('')}`;
  }
  sheet(`<h2>${esc(ex.name)}</h2>${chart}`, { tall: true });
}

// Для Gemini: краткая сводка последних тренировок
export function contextSummary() {
  return finished().slice(0, 5).map((w) => `${todayKey(new Date(w.start))} ${w.name}: ` +
    w.exercises.map((e) => `${exById(e.exId).name} ${e.sets.map((s) => `${s.kg}×${s.reps}${s.fail ? '(отказ)' : ''}`).join(', ')}`).join('; ')).join('\n');
}
