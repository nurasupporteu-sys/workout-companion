// Вкладка «Бег»: два режима ввода, остальное считается.
//   время + темп   -> расстояние = время / темп
//   время + дистанция -> темп = время / дистанция
import { state, save } from './store.js';
import { esc, uid, todayKey, prettyDate, shortDate, num, r1, fmt1, sheet, confirmSheet, toast, parseDuration, parsePace, fmtDuration, fmtPace } from './util.js';

let root = null;
let mode = 'pace'; // 'pace' — знаю темп; 'dist' — знаю дистанцию

export function render(el) {
  root = el || root;
  const runs = [...state.runs].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
  const weekAgo = todayKey(new Date(Date.now() - 6 * 864e5));
  const week = runs.filter((r) => r.date >= weekAgo);
  const wkKm = week.reduce((a, r) => a + r.distKm, 0);
  const wkSec = week.reduce((a, r) => a + r.timeSec, 0);

  root.innerHTML = `
    <header class="top"><h1>Бег</h1></header>
    <section class="card">
      <div class="seg">
        <button class="${mode === 'pace' ? 'on' : ''}" data-mode="pace">Время + темп</button>
        <button class="${mode === 'dist' ? 'on' : ''}" data-mode="dist">Время + дистанция</button>
      </div>
      <label class="field"><span>Дата</span><input type="date" data-date value="${todayKey()}"></label>
      <div class="grid2">
        <label class="field big"><span>Время (мин или мм:сс)</span><input data-time inputmode="decimal" placeholder="20 или 20:30"></label>
        ${mode === 'pace'
          ? '<label class="field big"><span>Темп, мин/км</span><input data-pace inputmode="decimal" placeholder="4:30"></label>'
          : '<label class="field big"><span>Дистанция, км</span><input data-dist inputmode="decimal" placeholder="5,2"></label>'}
      </div>
      <div class="calc-out" data-out>—</div>
      <input class="note" data-note placeholder="Заметка (интервалы, самочувствие)">
      <button class="btn primary block" data-save>Сохранить пробежку</button>
    </section>
    <section class="card">
      <h2>За 7 дней</h2>
      <p class="stat-line"><b>${fmt1(wkKm)}</b> км · <b>${week.length}</b> пробеж. · средний темп <b>${wkKm ? fmtPace(wkSec / wkKm) : '—'}</b></p>
      ${chart(runs)}
    </section>
    <section class="card">
      <h2>История</h2>
      ${runs.length ? runs.slice(0, 50).map((r) => `
        <button class="entry" data-run="${r.id}">
          <span class="entry-name">${prettyDate(r.date)}${r.note ? `<small>${esc(r.note)}</small>` : ''}</span>
          <span class="entry-g">${fmtDuration(r.timeSec)} · ${fmtPace(r.paceSec)}/км</span>
          <span class="entry-k">${fmt1(r.distKm)} км</span>
        </button>`).join('') : '<p class="muted">Пробежек пока нет.</p>'}
    </section>`;

  const $ = (s) => root.querySelector(s);
  const compute = () => {
    const t = parseDuration($('[data-time]').value);
    if (mode === 'pace') {
      const p = parsePace($('[data-pace]').value);
      return t > 0 && p > 0 ? { timeSec: t, paceSec: p, distKm: t / p } : null;
    }
    const d = num($('[data-dist]').value);
    return t > 0 && d > 0 ? { timeSec: t, paceSec: t / d, distKm: d } : null;
  };
  const upd = () => {
    const r = compute();
    $('[data-out]').innerHTML = r
      ? (mode === 'pace' ? `Дистанция: <b>${fmt1(r.distKm)} км</b>` : `Темп: <b>${fmtPace(r.paceSec)} мин/км</b>`) +
        `<span>${fmt1(3600 / r.paceSec)} км/ч</span>`
      : '—';
  };
  root.querySelectorAll('[data-time],[data-pace],[data-dist]').forEach((i) => i.addEventListener('input', upd));
  // Время и темп: пробел (или запятая/точка с цифровой клавиатуры iOS) сразу превращается в «:»
  root.querySelectorAll('[data-time],[data-pace]').forEach((i) => i.addEventListener('input', () => {
    const pos = i.selectionStart;
    const v = i.value.replace(/[\s,.;/\-]/g, ':').replace(/[^\d:]/g, '').replace(/:{2,}/g, ':').replace(/^:/, '');
    if (v !== i.value) {
      i.value = v;
      try { i.setSelectionRange(pos, pos); } catch {}
      upd();
    }
  }));
  root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.mode; render(); }));
  $('[data-save]').addEventListener('click', () => {
    const r = compute();
    if (!r) return toast('Заполните время и ' + (mode === 'pace' ? 'темп' : 'дистанцию'));
    if (r.paceSec < 120 || r.paceSec > 1200) return toast('Проверьте цифры: темп выходит ' + fmtPace(r.paceSec) + ' мин/км');
    state.runs.push({ id: uid(), date: $('[data-date]').value || todayKey(), mode, ...r, distKm: Math.round(r.distKm * 100) / 100, note: $('[data-note]').value.trim() });
    save(); toast('Пробежка сохранена'); render();
  });
  root.querySelectorAll('[data-run]').forEach((b) => b.addEventListener('click', async () => {
    const r = state.runs.find((x) => x.id === b.dataset.run);
    if (await confirmSheet(`${prettyDate(r.date)}: ${fmt1(r.distKm)} км за ${fmtDuration(r.timeSec)}, темп ${fmtPace(r.paceSec)}. Удалить пробежку?`)) {
      state.runs = state.runs.filter((x) => x.id !== r.id); save(); render();
    }
  }));
}

function chart(runs) {
  const pts = runs.slice(0, 12).reverse();
  if (pts.length < 2) return '';
  const W = 300, H = 90;
  const lo = Math.min(...pts.map((r) => r.paceSec)) - 10, hi = Math.max(...pts.map((r) => r.paceSec)) + 10;
  const x = (i) => (i / (pts.length - 1)) * (W - 20) + 10;
  const y = (v) => ((v - lo) / (hi - lo)) * (H - 10) + 5; // быстрее темп — выше
  return `<svg class="line-chart" viewBox="0 0 ${W} ${H + 16}">
    <polyline points="${pts.map((r, i) => `${x(i)},${y(r.paceSec)}`).join(' ')}"/>
    ${pts.map((r, i) => `<circle cx="${x(i)}" cy="${y(r.paceSec)}" r="3.5"/>`).join('')}
    <text x="4" y="${H + 14}">${shortDate(pts[0].date)}</text><text x="${W - 4}" y="${H + 14}" text-anchor="end">${shortDate(pts[pts.length - 1].date)}</text>
  </svg><p class="muted small">Темп последних пробежек (выше — быстрее)</p>`;
}

export function contextSummary() {
  return [...state.runs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
    .map((r) => `${r.date}: ${fmt1(r.distKm)} км за ${fmtDuration(r.timeSec)}, темп ${fmtPace(r.paceSec)}/км`).join('\n');
}
