// Вкладка «Бег»: кросс и интервалы (спринты, полуспринты) — в основном на беговой дорожке.
// На дорожке вводится скорость в км/ч, темп и дистанция считаются сами.
// Прогресс интервалов — ступеньки скорости: со временем выставляешь чуть быстрее.
import { state, save } from './store.js';
import { icon } from './icons.js';
import { isEn } from './i18n.js';
import {
  esc, uid, todayKey, prettyDate, shortDate, mondayOf, weekLabel, plural, hoursMin,
  num, r1, fmt1, sheet, confirmSheet, toast, parseDuration, fmtDuration, fmtPace, segPill, vibrate, bindSwipe, swipeBusy,
} from './util.js';

let root = null;
let type = 'sprint';        // тип в форме записи
let filter = 'all';
let weeksShown = 6;

const TYPES = {
  cross: { name: 'Кросс', interval: false },
  sprint: { name: 'Отрезки', interval: true, segM: 500, rest: 120, reps: 5 },
};
const FEEL = [['easy', 'Легко'], ['ok', 'Нормально'], ['hard', 'На пределе']];

// Старые записи без типа — кросс на улице
// «Полуспринты» из первой версии теперь тоже отрезки (по 1000 м)
const tOf = (r) => (r.type === 'semi' ? 'sprint' : r.type || 'cross');
// Группа прогресса: кросс отдельно, отрезки — по длине отрезка (500 м и 1 км растут по-разному)
const gOf = (r) => (tOf(r) === 'cross' ? 'cross' : `sprint:${r.segM}`);
const segStr = (m) => (m >= 1000 && m % 1000 === 0 ? `${m / 1000} км` : `${m} м`);
const gName = (g) => (g === 'cross' ? 'Кросс' : `Отрезки ${segStr(+g.split(':')[1])}`);
const groups = (runs) => [...new Set(runs.map(gOf))].sort((a, b) => (a === 'cross' ? -1 : b === 'cross' ? 1 : +a.split(':')[1] - +b.split(':')[1]));
const placeOf = (r) => r.place || (r.speed ? 'tm' : 'out');
const speedOf = (r) => r.speed || (r.paceSec ? 3600 / r.paceSec : 0);
const complete = (r) => !TYPES[tOf(r)].interval || (r.done ?? r.reps) >= r.reps;
const sorted = () => [...state.runs].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
const lastOf = (t) => sorted().find((r) => tOf(r) === t);
const kmh = (v) => `${fmt1(v)} км/ч`;
const dec = (v) => (v === '' ? '' : isEn ? String(v) : String(v).replace('.', ','));
const restStr = (sec) => (sec % 60 ? fmtDuration(sec) : `${sec / 60} мин`);

function title(r) {
  const t = tOf(r);
  if (TYPES[t].interval) return `${TYPES[t].name} ${r.reps}×${segStr(r.segM)}`;
  return `Кросс · ${placeOf(r) === 'tm' ? 'дорожка' : 'улица'}`;
}

// ---------- Экран ----------
export function render(el) {
  root = el || root;
  const runs = sorted();
  root.innerHTML = `
    <header class="top run-top"><h1>Бег</h1><button class="add-btn" data-add-run aria-label="Записать тренировку">+</button></header>
    ${runs.length ? '' : `<section class="card run-empty"><p class="muted">Нажмите <b>+</b>, чтобы записать первую тренировку.</p></section>`}
    ${progressHtml(runs)}
    <section data-rhist>
      <h2 class="hist-title">История</h2>
      ${filterHtml(runs)}
      <div data-weeks>${weeksHtml(runs)}</div>
    </section>`;
  segPill(root);
  root.querySelector('[data-add-run]').addEventListener('click', () => openForm());
  root.querySelectorAll('[data-prog]').forEach((b) => b.addEventListener('click', () => showProgress(b.dataset.prog)));
  const chips = root.querySelector('[data-rfilter]');
  chips && chips.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-f]');
    if (!b || b.dataset.f === filter) return;
    filter = b.dataset.f; weeksShown = 6;
    chips.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    const w = root.querySelector('[data-weeks]');
    w.innerHTML = weeksHtml(sorted());
    w.classList.remove('home-in'); void w.offsetWidth; w.classList.add('home-in');
    bindWeeks();
  });
  bindWeeks();
}

// ---------- Форма записи ----------
// Поля кросса из самой записи: скорость и дистанция есть всегда, даже если вводили другое
const ownSpeed = (r) => (speedOf(r) ? r1(speedOf(r)) : '');
const ownCross = (r) => ({
  place: placeOf(r), speed: ownSpeed(r), time: r.timeSec ? fmtDuration(r.timeSec) : '', dist: r.distKm || '', incline: r.incline || '',
});
function defaults(t, orig = null) {
  if (orig && tOf(orig) === t) {
    const d = TYPES[t];
    if (d.interval) {
      return {
        speed: speedOf(orig) ? r1(speedOf(orig)) : '', reps: orig.reps || d.reps, done: orig.done ?? orig.reps ?? d.reps,
        segM: orig.segM || d.segM, rest: orig.restSec ?? d.rest, incline: orig.incline || '',
        date: orig.date, note: orig.note || '', feel: orig.feel || null,
      };
    }
    return {
      ...ownCross(orig), date: orig.date, note: orig.note || '', feel: orig.feel || null,
    };
  }
  const last = lastOf(t);
  const d = TYPES[t];
  if (d.interval) {
    return {
      speed: last ? last.speed : '', reps: last ? last.reps : d.reps, done: last ? last.reps : d.reps, segM: last ? last.segM : d.segM,
      rest: last ? last.restSec ?? d.rest : d.rest, incline: last && last.incline ? last.incline : '',
      ...(orig ? { speed: ownSpeed(orig), incline: orig.incline || '' } : {}),
      date: orig ? orig.date : todayKey(), note: orig ? orig.note || '' : '', feel: orig ? orig.feel || null : null,
    };
  }
  return {
    place: last ? placeOf(last) : 'tm', speed: last && last.speed ? last.speed : '', time: last ? Math.round(last.timeSec / 60) : 20,
    timeOut: '', dist: '', incline: last && last.incline ? last.incline : '',   // на улице время каждый раз своё — не подставляем
    ...(orig ? { ...ownCross(orig), timeOut: undefined } : {}),
    date: orig ? orig.date : todayKey(), note: orig ? orig.note || '' : '', feel: orig ? orig.feel || null : null,
  };
}

function formHtml(orig = null) {
  const d = defaults(type, orig), T = TYPES[type];
  const typeSeg = `<div class="seg" data-type>${Object.entries(TYPES).map(([k, v]) => `<button data-t="${k}" class="${k === type ? 'on' : ''}">${v.name}</button>`).join('')}</div>`;
  const stepper = (key, val, label, step, unit) => `
    <div class="stepper" data-step="${key}" data-by="${step}">
      <span class="st-label">${label}</span>
      <div class="st-row"><button class="st-btn" data-d="-1" aria-label="Меньше">−</button>
        <input data-v="${key}" inputmode="decimal" value="${esc(dec(val))}" placeholder="—">
        <button class="st-btn" data-d="1" aria-label="Больше">+</button></div>
      ${unit ? `<span class="st-unit">${unit}</span>` : ''}
    </div>`;
  let body;
  if (T.interval) {
    body = `
      ${stepper('speed', d.speed, 'Скорость на дорожке', 0.1, 'км/ч')}
      <div class="calc-out run-out" data-out>—</div>
      <div class="grid2">
        ${stepper('reps', d.reps, 'Отрезков', 1, '')}
        ${stepper('done', d.done ?? d.reps, 'Выполнено', 1, '')}
      </div>
      <div class="grid3">
        <label class="field"><span>Отрезок, м</span><input data-v="segM" inputmode="numeric" value="${d.segM}"></label>
        <label class="field"><span>Отдых, мин</span><input data-v="rest" inputmode="decimal" value="${fmtRest(d.rest)}"></label>
        <label class="field"><span>Наклон, %</span><input data-v="incline" inputmode="decimal" value="${esc(dec(d.incline))}" placeholder="—"></label>
      </div>`;
  } else {
    body = `
      <div class="seg sm" data-place>
        <button data-p="tm" class="${d.place === 'tm' ? 'on' : ''}">Дорожка</button>
        <button data-p="out" class="${d.place === 'out' ? 'on' : ''}">Улица</button>
      </div>
      <div data-placebody>${crossBody(d.place, d)}</div>`;
  }
  return `
    ${typeSeg}
    <div class="run-body" data-body>${body}
      <div class="feel" data-feel><span class="st-label">Как далось</span><div class="chips">${FEEL.map(([k, n]) => `<button class="chip${d.feel === k ? ' on' : ''}" data-fv="${k}">${n}</button>`).join('')}</div></div>
      <div class="grid2">
        <label class="field"><span>Дата</span><input type="date" data-v="date" value="${d.date || todayKey()}"></label>
        <label class="field"><span>Заметка</span><input data-v="note" value="${esc(d.note || '')}" placeholder="самочувствие…"></label>
      </div>
      <button class="btn primary block" data-save>Сохранить</button>
    </div>`;
}
const fmtRest = (sec) => (sec % 60 ? fmt1(sec / 60) : String(sec / 60));

function crossBody(place, d) {
  if (place === 'tm') {
    return `<div class="grid2">
        <label class="field big"><span>Скорость, км/ч</span><input data-v="speed" inputmode="decimal" value="${esc(dec(d.speed))}" placeholder="11"></label>
        <label class="field big"><span>Время (мин или мм:сс)</span><input data-v="time" data-colon inputmode="decimal" value="${esc(String(d.time || ''))}" placeholder="20"></label>
      </div>
      <label class="field"><span>Наклон, %</span><input data-v="incline" inputmode="decimal" value="${esc(dec(d.incline))}" placeholder="—"></label>
      <div class="calc-out run-out" data-out>—</div>`;
  }
  return `<div class="grid2">
      <label class="field big"><span>Время (мин или мм:сс)</span><input data-v="time" data-colon inputmode="decimal" value="${esc(String(d.timeOut ?? (d.time || '')))}" placeholder="20 или 20:30"></label>
      <label class="field big"><span>Дистанция, км</span><input data-v="dist" inputmode="decimal" value="${esc(dec(d.dist ?? ''))}" placeholder="${dec(3.5)}"></label>
    </div>
    <div class="calc-out run-out" data-out>—</div>`;
}

// Запись и редактирование тренировки — шторка снизу
function openForm(orig = null) {
  if (orig) type = tOf(orig);
  const sh = sheet(`<h2>${orig ? 'Изменить тренировку' : 'Записать тренировку'}</h2><div class="run-form" data-form>${formHtml(orig)}</div>`, { tall: true, guard: () => dirty });
  let dirty = false;
  sh.el.addEventListener('input', () => { dirty = true; });
  sh.el.addEventListener('click', (ev) => { if (ev.target.closest('.st-btn, [data-fv]')) dirty = true; });
  const form = sh.el.querySelector('[data-form]');
  bindForm(form, () => { sh.close(); render(); }, orig);
  requestAnimationFrame(() => segPill(form));
}

function bindForm(form, done, orig = null) {
  const v = (k) => { const i = form.querySelector(`[data-v="${k}"]`); return i ? i.value : ''; };
  let feel = orig ? orig.feel || null : null;
  let typed = {};             // что ввели руками — переживает переключение «Дорожка / Улица»

  // Что получится: темп, время отрезка, дистанция
  const compute = () => {
    const T = TYPES[type];
    if (T.interval) {
      const speed = num(v('speed')), reps = Math.round(num(v('reps'))), done = Math.min(reps, Math.round(num(v('done')))), segM = num(v('segM'));
      if (!(speed > 0 && reps > 0 && done > 0 && segM > 0)) return null;
      const paceSec = 3600 / speed, distKm = (done * segM) / 1000;
      return { type, place: 'tm', speed: r1(speed), reps, done, segM, restSec: Math.round(num(v('rest')) * 60), incline: num(v('incline')) || 0, paceSec, distKm, timeSec: distKm * paceSec, segSec: (segM / 1000) * paceSec };
    }
    const place = form.querySelector('[data-place] .on').dataset.p;
    const t = parseDuration(v('time'));
    if (place === 'tm') {
      const speed = num(v('speed'));
      if (!(t > 0 && speed > 0)) return null;
      return { type, place, speed: r1(speed), timeSec: t, paceSec: 3600 / speed, distKm: (t * speed) / 3600, incline: num(v('incline')) || 0 };
    }
    const d = num(v('dist'));
    return t > 0 && d > 0 ? { type, place, timeSec: t, paceSec: t / d, distKm: d } : null;
  };
  const upd = () => {
    const out = form.querySelector('[data-out]');
    const r = compute();
    if (!out) return;
    if (!r) { out.innerHTML = '—'; return; }
    out.innerHTML = TYPES[type].interval
      ? `Темп <b>${fmtPace(r.paceSec)}</b>/км <span>отрезок ${fmtDuration(r.segSec)}</span><span>всего ${fmt1(r.distKm)} км</span>`
      : `<b>${fmt1(r.distKm)} км</b> <span>темп ${fmtPace(r.paceSec)}/км</span><span>${fmt1(3600 / r.paceSec)} км/ч</span>`;
  };

  const bindInputs = (scope) => {
    scope.querySelectorAll('[data-v]').forEach((i) => i.addEventListener('input', upd));
    // Время и темп: пробел, запятая или точка сразу превращаются в «:»
    scope.querySelectorAll('[data-colon]').forEach((i) => i.addEventListener('input', () => {
      const pos = i.selectionStart;
      const nv = i.value.replace(/[\s,.;/\-]/g, ':').replace(/[^\d:]/g, '').replace(/:{2,}/g, ':').replace(/^:/, '');
      if (nv !== i.value) { i.value = nv; try { i.setSelectionRange(pos, pos); } catch {} upd(); }
    }));
    scope.querySelectorAll('[data-v]').forEach((i) => i.addEventListener('input', () => { typed[i.dataset.v] = i.value; }));
  };

  const bindBody = () => {
    const activeFeel = form.querySelector('[data-fv].on');
    feel = activeFeel ? activeFeel.dataset.fv : null;
    segPill(form);
    const bodyEl = form.querySelector('[data-body]');
    const repsI = bodyEl.querySelector('[data-v="reps"]'), doneI = bodyEl.querySelector('[data-v="done"]');
    let prevReps = repsI ? num(repsI.value) : 0;
    // Степперы: −/+ и связь «Отрезков» → «Выполнено»
    bodyEl.querySelectorAll('[data-step]').forEach((st) => {
      const inp = st.querySelector('input'), by = num(st.dataset.by);
      st.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
        const cur = num(inp.value) || (st.dataset.step === 'speed' ? 10 : 0);
        let nv = Math.max(st.dataset.step === 'speed' ? 1 : 0, Math.round((cur + by * +b.dataset.d) * 10) / 10);
        if (st.dataset.step === 'done') nv = Math.min(nv, num(v('reps')) || nv);
        const before = num(v('reps'));
        inp.value = dec(nv);
        if (st.dataset.step === 'reps') {
          if (doneI && (num(doneI.value) === before || num(doneI.value) > nv)) doneI.value = String(nv);
          prevReps = nv;
        }
        vibrate(6);
        upd();
      }));
    });
    if (repsI && doneI) {
      repsI.addEventListener('input', () => {
        const cur = num(repsI.value);
        if (num(doneI.value) === prevReps || num(doneI.value) > cur) doneI.value = repsI.value;
        prevReps = cur;
      });
    }
    bindInputs(bodyEl);
    const pl = bodyEl.querySelector('[data-place]');
    pl && pl.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-p]');
      if (!b || b.classList.contains('on')) return;
      pl.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      const pb = bodyEl.querySelector('[data-placebody]');
      const d = { ...defaults('cross', orig), ...typed };
      if ('time' in typed) d.timeOut = typed.time;
      pb.innerHTML = crossBody(b.dataset.p, d);
      bindInputs(pb);
      upd();
    });
    bodyEl.querySelectorAll('[data-fv]').forEach((b) => {
      b.onclick = () => {
        feel = feel === b.dataset.fv ? null : b.dataset.fv;
        bodyEl.querySelectorAll('[data-fv]').forEach((x) => x.classList.toggle('on', x.dataset.fv === feel));
      };
    });
    bodyEl.querySelector('[data-save]').onclick = () => {
      const r = compute();
      if (!r) return toast(TYPES[type].interval ? 'Укажите скорость, число отрезков и длину отрезка' : 'Заполните время и ' + (form.querySelector('[data-place] .on')?.dataset.p === 'tm' ? 'скорость' : 'дистанцию'));
      if (r.paceSec < 100 || r.paceSec > 1200) return toast('Проверьте цифры: темп выходит ' + fmtPace(r.paceSec) + ' мин/км');
      const prevBest = bestSpeed(gOf(r));
      const run = { id: orig ? orig.id : uid(), date: v('date') || todayKey(), ...r, distKm: Math.round(r.distKm * 100) / 100, timeSec: Math.round(r.timeSec), feel: feel || undefined, note: v('note').trim() };
      delete run.segSec;
      if (!run.incline) delete run.incline;
      if (!run.feel) delete run.feel;
      if (orig) {
        const idx = state.runs.findIndex((x) => x.id === orig.id);
        if (idx >= 0) state.runs[idx] = run;
        save(); vibrate(15); toast('Сохранено');
      } else {
        state.runs.push(run);
        save(); vibrate(20);
        const rec = prevBest && complete(run) && speedOf(run) > prevBest + 0.001;
        toast(rec ? `🏆 Рекорд скорости: ${kmh(speedOf(run))}` : 'Тренировка сохранена', rec ? 3000 : 1800);
      }
      done();
    };
    upd();
  };

  form.querySelector('[data-type]').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-t]');
    if (!b || b.dataset.t === type) return;
    type = b.dataset.t;
    typed = {};
    form.querySelectorAll('[data-type] button').forEach((x) => x.classList.toggle('on', x === b));
    // перерисовываем только тело формы, переключатель с «таблеткой» остаётся
    const tmp = document.createElement('div');
    tmp.innerHTML = formHtml(orig);
    form.querySelector('[data-body]').replaceWith(tmp.querySelector('[data-body]'));
    form.querySelector('[data-body]').classList.add('home-in');
    bindBody();
  });
  bindBody();
}

// ---------- Прогресс ----------
// Лучшая скорость, на которой тренировка выполнена полностью
function bestSpeed(g) {
  return state.runs.filter((r) => gOf(r) === g && complete(r)).reduce((a, r) => Math.max(a, speedOf(r)), 0);
}

function typeStats(g, runs) {
  const t = g === 'cross' ? 'cross' : 'sprint';
  const rs = runs.filter((r) => gOf(r) === g).slice().reverse(); // от старых к новым
  if (!rs.length) return null;
  const last = rs[rs.length - 1], first = rs[0];
  const cur = speedOf(last);
  let atCur = 0;
  for (let i = rs.length - 1; i >= 0 && Math.abs(speedOf(rs[i]) - cur) < 0.05; i--) atCur++;
  // Подсказка прибавить: 2 последние тренировки на текущей скорости выполнены полностью и не «на пределе»
  const recent = rs.slice(-2);
  const ready = TYPES[t].interval && recent.length === 2 && recent.every((r) => Math.abs(speedOf(r) - cur) < 0.05 && complete(r) && r.feel !== 'hard');
  return { rs, last, first, cur, atCur, best: bestSpeed(g), delta: cur - speedOf(first), ready };
}

function progressHtml(runs) {
  const cards = groups(runs).map((g) => {
    const s = typeStats(g, runs);
    if (!s) return '';
    const T = TYPES[g === 'cross' ? 'cross' : 'sprint'];
    const sub = T.interval
      ? `${s.last.reps}×${segStr(s.last.segM)} · отдых ${restStr(s.last.restSec || 0)}${complete(s.last) ? '' : ` · <b class="warn">${s.last.done} из ${s.last.reps}</b>`}`
      : `${fmtDuration(s.last.timeSec)} · ${fmt1(s.last.distKm)} км · ${placeOf(s.last) === 'tm' ? 'дорожка' : 'улица'}`;
    const delta = s.rs.length > 1 && Math.abs(s.delta) >= 0.05
      ? `<em class="delta ${s.delta > 0 ? 'up' : 'down'}">${s.delta > 0 ? '+' : '−'}${fmt1(Math.abs(s.delta))} км/ч с ${shortDate(s.first.date)}</em>` : '';
    return `<button class="run-prog" data-prog="${g}">
      <span class="rp-head"><b>${gName(g)}</b>${delta}</span>
      <span class="rp-main"><b>${kmh(s.cur)}</b><small>${fmtPace(3600 / s.cur)}/км</small></span>
      <span class="rp-sub">${sub}</span>
      <span class="rp-foot">${s.ready ? `<span class="rp-tip">${icon('up')} Пора прибавить: попробуйте ${kmh(s.cur + 0.1)}</span>` : T.interval ? `<span class="muted">${s.atCur} ${plural(s.atCur, 'тренировка', 'тренировки', 'тренировок')} на этой скорости</span>` : ''}
        ${s.best ? `<span class="rp-rec">${icon('trophy')} ${kmh(s.best)}</span>` : ''}</span>
    </button>`;
  }).join('');
  return cards ? `<h2 class="hist-title">Прогресс</h2><div class="run-progs">${cards}</div>` : '';
}

function showProgress(g) {
  const s = typeStats(g, sorted());
  if (!s) return;
  const T = TYPES[g === 'cross' ? 'cross' : 'sprint'];
  sheet(`
    <h2>${gName(g)}</h2>
    <div class="stat-tiles">
      <div class="stat-tile"><b>${kmh(s.cur)}</b><span>сейчас · ${fmtPace(3600 / s.cur)}/км</span></div>
      <div class="stat-tile"><b>${s.best ? kmh(s.best) : '—'}</b><span>рекорд${T.interval ? ' (все отрезки)' : ''}</span></div>
      <div class="stat-tile"><b>${s.rs.length}</b><span>${plural(s.rs.length, 'тренировка', 'тренировки', 'тренировок')}</span></div>
    </div>
    ${stepChart(s.rs)}
    <p class="muted small">Скорость на каждой тренировке. ${T.interval ? 'Пустая точка — выполнены не все отрезки.' : ''}</p>
    <h3>Последние тренировки</h3>
    ${s.rs.slice(-10).reverse().map((r) => `<div class="hist-ex"><b>${shortDate(r.date)}</b><span>${kmh(speedOf(r))} · ${T.interval ? (complete(r) ? `${r.reps}×${r.segM} м` : `${r.done} из ${r.reps} × ${r.segM} м`) : `${fmtDuration(r.timeSec)}, ${fmt1(r.distKm)} км`}${r.feel ? ' · ' + FEEL.find((f) => f[0] === r.feel)[1].toLowerCase() : ''}</span></div>`).join('')}`, { tall: true });
}

// Ступеньки скорости: каждое повышение — шаг вверх
function stepChart(rs) {
  const vals = rs.map(speedOf);
  const W = 320, H = 150, L = 36, R = 10, T = 12, B = 22;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 0.6) { const m = (hi + lo) / 2; lo = m - 0.4; hi = m + 0.4; }
  const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
  const x = (i) => (rs.length === 1 ? (L + W - R) / 2 : L + (i / (rs.length - 1)) * (W - L - R));
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let d = `M${r1(x(0))},${r1(y(vals[0]))}`;
  for (let i = 1; i < rs.length; i++) d += ` H${r1(x(i))} V${r1(y(vals[i]))}`;
  const area = `${d} V${H - B} H${r1(x(0))} Z`;
  const grid = [0, 0.5, 1].map((f) => { const v = lo + (hi - lo) * f; return `<line x1="${L}" x2="${W - R}" y1="${r1(y(v))}" y2="${r1(y(v))}"/><text x="${L - 6}" y="${r1(y(v)) + 3}" text-anchor="end">${fmt1(v)}</text>`; }).join('');
  return `<svg class="line-chart big step-chart" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="rsg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".26"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    <g class="grid">${grid}</g>
    ${rs.length > 1 ? `<path class="area" d="${area}" fill="url(#rsg)"/><path class="step" d="${d}"/>` : ''}
    ${rs.map((r, i) => `<circle cx="${r1(x(i))}" cy="${r1(y(vals[i]))}" r="3.6" class="${complete(r) ? '' : 'miss'}"/>`).join('')}
    <text x="${L}" y="${H - 6}">${shortDate(rs[0].date)}</text>${rs.length > 1 ? `<text x="${W - R}" y="${H - 6}" text-anchor="end">${shortDate(rs[rs.length - 1].date)}</text>` : ''}
  </svg>`;
}

// ---------- История ----------
function filterHtml(runs) {
  const present = Object.keys(TYPES).filter((t) => runs.some((r) => tOf(r) === t));
  if (present.length < 2) { filter = 'all'; return ''; }
  if (filter !== 'all' && !present.includes(filter)) filter = 'all';
  return `<div class="seg chips" data-rfilter>${[['all', 'Все'], ...present.map((t) => [t, TYPES[t].name])].map(([k, n]) => `<button data-f="${k}" class="${k === filter ? 'on' : ''}">${n}</button>`).join('')}</div>`;
}

function weeksHtml(all) {
  if (!all.length) return '<section class="card"><p class="muted">Здесь появятся пробежки.</p></section>';
  const runs = all.filter((r) => filter === 'all' || tOf(r) === filter);
  const weeks = [];
  for (const r of runs) {
    const m = mondayOf(r.date);
    if (!weeks.length || weeks[weeks.length - 1].mon !== m) weeks.push({ mon: m, rs: [] });
    weeks[weeks.length - 1].rs.push(r);
  }
  return weeks.slice(0, weeksShown).map(({ mon, rs }) => {
    const km = rs.reduce((a, r) => a + r.distKm, 0), sec = rs.reduce((a, r) => a + r.timeSec, 0);
    return `<section class="card hweek">
      <div class="hweek-head"><h3>${weekLabel(mon)}</h3><span class="muted small">${rs.length} ${plural(rs.length, 'тренировка', 'тренировки', 'тренировок')} · ${fmt1(km)} км · ${hoursMin(sec)}</span></div>
      ${rs.map((r) => runRow(r, all)).join('')}
    </section>`;
  }).join('') + (weeks.length > weeksShown ? '<button class="btn ghost block" data-more-runs>Показать ещё</button>' : '');
}

function runRow(r, all) {
  const T = TYPES[tOf(r)];
  // сравнение со скоростью прошлой тренировки того же типа
  const prev = all.find((x) => gOf(x) === gOf(r) && (x.date + x.id) < (r.date + r.id));
  const dv = prev ? speedOf(r) - speedOf(prev) : 0;
  const delta = prev && Math.abs(dv) >= 0.05 ? `<em class="delta ${dv > 0 ? 'up' : 'down'}">${dv > 0 ? '↑' : '↓'} ${fmt1(Math.abs(dv))}</em>` : '';
  const status = T.interval ? (complete(r) ? '<em class="delta up">✓</em>' : `<em class="delta down">${r.done}/${r.reps}</em>`) : '';
  return `<div class="swipe-row" data-sw="${r.id}"><button class="swipe-del" data-sdel tabindex="-1" aria-label="Удалить">${icon('trash')}</button><button class="hw-row run-row sw-item" data-run="${r.id}">
    <span class="hw-name"><b>${esc(title(r))}</b><small>${prettyDate(r.date)} · ${T.interval ? `${fmt1(r.distKm)} км` : `${fmtDuration(r.timeSec)} · ${fmt1(r.distKm)} км`}${r.note ? ' · ' + esc(r.note) : ''}</small></span>
    <span class="hw-vol"><b>${kmh(speedOf(r))}</b><span class="rr-tags">${status}${delta}</span></span>
  </button></div>`;
}

function bindWeeks() {
  root.querySelectorAll('[data-run]').forEach((b) => b.addEventListener('click', (ev) => {
    if (swipeBusy(b)) { ev.preventDefault(); return; }
    showRun(b.dataset.run);
  }));
  root.querySelectorAll('[data-weeks] .swipe-row').forEach((row) => bindSwipe(row, () => deleteRun(row.dataset.sw)));
  root.querySelectorAll('[data-more-runs]').forEach((b) => b.addEventListener('click', () => {
    weeksShown += 6;
    root.querySelector('[data-weeks]').innerHTML = weeksHtml(sorted());
    bindWeeks();
  }));
}

function deleteRun(id) {
  const idx = state.runs.findIndex((x) => x.id === id);
  if (idx < 0) return render();
  const removed = state.runs[idx];
  state.runs = state.runs.filter((x) => x.id !== id);
  save(); render();
  toast(`Удалено: ${title(removed)}`, 5000, {
    action: 'Отменить',
    onAction: () => {
      if (state.runs.some((x) => x.id === id)) return;
      state.runs.push(removed); save(); render();
    },
  });
}

function showRun(id) {
  const r = state.runs.find((x) => x.id === id);
  if (!r) return;
  const T = TYPES[tOf(r)];
  const rows = [
    ['Дата', prettyDate(r.date)],
    ['Скорость', `${kmh(speedOf(r))} · ${fmtPace(r.paceSec)}/км`],
    ...(T.interval ? [
      ['Отрезки', `${r.done ?? r.reps} из ${r.reps} × ${r.segM} м (${fmtDuration((r.segM / 1000) * r.paceSec)} каждый)`],
      ['Отдых', restStr(r.restSec || 0)],
    ] : [['Время', fmtDuration(r.timeSec)], ['Где', placeOf(r) === 'tm' ? 'дорожка' : 'улица']]),
    ['Дистанция', `${fmt1(r.distKm)} км`],
    ...(r.incline ? [['Наклон', `${fmt1(r.incline)} %`]] : []),
    ...(r.feel ? [['Как далось', FEEL.find((f) => f[0] === r.feel)[1]]] : []),
    ...(r.note ? [['Заметка', esc(r.note)]] : []),
  ];
  const s = sheet(`<h2>${esc(title(r))}</h2>
    ${rows.map(([k, val]) => `<div class="hist-ex"><b>${k}</b><span>${val}</span></div>`).join('')}
    <button class="btn ghost block" data-edit>${icon('edit')} Изменить</button>
    <button class="btn danger-text block" data-del>Удалить</button>`);
  s.el.querySelector('[data-edit]').addEventListener('click', () => { s.close(); openForm(r); });
  s.el.querySelector('[data-del]').addEventListener('click', async () => {
    if (!(await confirmSheet('Удалить эту тренировку?'))) return;
    state.runs = state.runs.filter((x) => x.id !== id); save(); s.close(); render();
  });
}

// Для Gemini: краткая сводка последних пробежек
export function contextSummary() {
  return sorted().slice(0, 6).map((r) => {
    const T = TYPES[tOf(r)];
    return T.interval
      ? `${r.date}: ${T.name} ${r.done ?? r.reps}/${r.reps}×${r.segM} м на ${fmt1(speedOf(r))} км/ч (темп ${fmtPace(r.paceSec)}), отдых ${restStr(r.restSec || 0)}${r.feel ? ', ' + r.feel : ''}`
      : `${r.date}: кросс (${placeOf(r) === 'tm' ? 'дорожка' : 'улица'}) ${fmt1(r.distKm)} км за ${fmtDuration(r.timeSec)}, ${fmt1(speedOf(r))} км/ч, темп ${fmtPace(r.paceSec)}/км`;
  }).join('\n');
}
