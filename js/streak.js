// Огонёк серии: сколько дней подряд в дневнике питания есть записи.
// Серия жива, пока записан сегодняшний или вчерашний день (сегодня ещё можно успеть).
import { state } from './store.js';
import { todayKey, shiftKey, sheet } from './util.js';

// Уровни огонька: чем дольше серия, тем «горячее» пламя
export const LEVELS = [
  { min: 0, name: 'Погас', o: ['#c3c7d1', '#8d929f'], k: ['#e2e4ea', '#b4b8c3'] },
  { min: 1, name: 'Искра', o: ['#ffd76e', '#ffa11c'], k: ['#fff6c4', '#ffd76e'] },
  { min: 3, name: 'Огонёк', o: ['#ffb12e', '#ff5b1f'], k: ['#ffe58a', '#ffb12e'] },
  { min: 7, name: 'Пламя', o: ['#ff7b2c', '#e3261d'], k: ['#ffe07a', '#ff8a2e'], glow: '#ff4a1f' },
  { min: 14, name: 'Жар', o: ['#ff4d6d', '#b3123a'], k: ['#ffd1a1', '#ff6b4a'], glow: '#ff2d55' },
  { min: 30, name: 'Синее пламя', o: ['#5ad1ff', '#1f5bff'], k: ['#f2fbff', '#8fe3ff'], glow: '#2f8bff' },
  { min: 100, name: 'Звёздное пламя', o: ['#d68bff', '#6a2bff'], k: ['#fff0ff', '#f1a8ff'], glow: '#a24dff' },
];
export const levelOf = (n) => LEVELS.reduce((a, l, i) => (n >= l.min ? i : a), 0);

const logged = (k) => (state.diary[k] || []).length > 0;

export function streakInfo() {
  const today = todayKey();
  const todayDone = logged(today);
  let k = todayDone ? today : shiftKey(today, -1), cur = 0;
  while (logged(k)) { cur++; k = shiftKey(k, -1); }
  // лучшая серия и всего дней с записями
  const days = Object.keys(state.diary).filter(logged).sort();
  let best = 0, run = 0, prev = null;
  for (const d of days) { run = prev && shiftKey(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  return { cur, best: Math.max(best, cur), todayDone, total: days.length, level: levelOf(cur) };
}

let gid = 0;
// SVG-огонёк уровня lv: внешнее пламя + светлая сердцевина, свои градиенты на каждый экземпляр
export function flameSvg(lv, cls = '') {
  const L = LEVELS[lv], id = 'fl' + ++gid;
  return `<svg class="flame lv${lv} ${cls}" viewBox="0 0 24 24" aria-hidden="true">
    <defs>
      <linearGradient id="${id}o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L.o[0]}"/><stop offset="1" stop-color="${L.o[1]}"/></linearGradient>
      <linearGradient id="${id}k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L.k[0]}"/><stop offset="1" stop-color="${L.k[1]}"/></linearGradient>
    </defs>
    <g class="fl-body">
      <path class="fl-out" fill="url(#${id}o)" d="M12 2.4c.6 3.2 3 4.7 4.6 7 1.3 1.8 2 3.7 2 5.6A6.6 6.6 0 0 1 12 21.6 6.6 6.6 0 0 1 5.4 15c0-2.6 1.2-4.6 2.7-6.3.2 1.6 1 2.8 2.2 3.4-.4-3.7.3-7 1.7-9.7z"/>
      <path class="fl-core" fill="url(#${id}k)" d="M12 11.6c1.7 1.7 3.1 3.2 3.1 5.3a3.1 3.1 0 0 1-6.2 0c0-1.4.6-2.5 1.6-3.3.1.9.6 1.6 1.2 1.8-.2-1.4-.1-2.6.3-3.8z"/>
    </g>
    ${lv >= 5 ? '<circle class="spark s1" cx="7" cy="7" r=".9"/><circle class="spark s2" cx="17.5" cy="5.5" r=".7"/><circle class="spark s3" cx="18.5" cy="11" r=".6"/>' : ''}
  </svg>`;
}

export function streakButton() {
  const s = streakInfo();
  const L = LEVELS[s.level];
  return `<button class="streak-btn lv${s.level}${s.todayDone || !s.cur ? '' : ' waiting'}" data-streak style="${L.glow ? `--glow:${L.glow}` : ''}" aria-label="Серия: ${s.cur} ${plural(s.cur)} подряд">
    ${flameSvg(s.level)}<b>${s.cur}</b></button>`;
}

export function plural(n) {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? 'день' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'дня' : 'дней';
}

export function openStreak() {
  const s = streakInfo();
  const L = LEVELS[s.level], next = LEVELS[s.level + 1];
  const today = todayKey();
  // последние 4 недели, начиная с понедельника
  const start = shiftKey(today, -((new Date().getDay() + 6) % 7) - 21);
  const cells = Array.from({ length: 28 }, (_, i) => shiftKey(start, i));
  const status = s.todayDone
    ? 'Сегодня записано — серия продолжается'
    : s.cur ? 'Запишите еду сегодня, чтобы не потерять серию' : 'Запишите еду, чтобы зажечь огонёк';

  sheet(`
    <div class="streak-hero lv${s.level}" style="${L.glow ? `--glow:${L.glow}` : ''}">
      ${flameSvg(s.level, 'big')}
      <div class="streak-num">${s.cur}</div>
      <div class="streak-sub">${plural(s.cur)} подряд · ${L.name}</div>
      <p class="streak-status${s.todayDone ? ' ok' : ''}">${status}</p>
    </div>
    <div class="streak-stats">
      <div><b>${s.best}</b><span>Лучшая серия</span></div>
      <div><b>${s.total}</b><span>Всего дней с записями</span></div>
    </div>
    ${next ? `<div class="streak-next">
      <div class="sn-top"><span>До уровня «${next.name}»</span><b>ещё ${next.min - s.cur} ${plural(next.min - s.cur)}</b></div>
      <div class="bar"><i style="width:${Math.min(100, ((s.cur - L.min) / (next.min - L.min)) * 100)}%"></i></div>
    </div>` : '<p class="muted center small">Максимальный уровень — вы легенда!</p>'}
    <h3>Последние 4 недели</h3>
    <div class="streak-cal">
      ${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => `<span class="sc-wd">${d}</span>`).join('')}
      ${cells.map((k) => `<span class="sc-day${logged(k) ? ' on' : ''}${k === today ? ' today' : ''}${k > today ? ' future' : ''}">${Number(k.slice(8))}</span>`).join('')}
    </div>
    <h3>Уровни огонька</h3>
    <div class="streak-levels">
      ${LEVELS.slice(1).map((l, i) => {
        const lv = i + 1;
        return `<div class="sl-row${lv === s.level ? ' cur' : ''}${lv > s.level ? ' locked' : ''}">
          ${flameSvg(lv)}<span class="sl-name">${l.name}</span><span class="sl-min">от ${l.min} ${plural(l.min)}</span></div>`;
      }).join('')}
    </div>
    <p class="muted small center">День засчитывается, если в дневнике есть хотя бы одна запись.</p>`, { tall: true });
}
