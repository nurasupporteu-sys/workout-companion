// Вкладка «Ещё»: цели, вес, рецепты, мои продукты, фото еды, настройки, резервная копия.
import { state, save, saveNow, exportData, importData } from './store.js';
import { icon } from './icons.js';
import * as G from './gemini.js';
import * as MediaStore from './mediastore.js';
import { pickFood, customFood, saveFood, calc, photoFlow, unitOf, sizeText } from './nutrition.js';
import { applyTheme } from './theme.js';
import { LANG } from './i18n.js';
import { esc, todayKey, prettyDate, shortDate, num, r0, r1, fmt1, sheet, confirmSheet, toast, segPill } from './util.js';

let root = null;

export function latestWeight() {
  return state.weights.reduce((best, w) => (!best || w.date > best.date ? w : best), null);
}
export function setWeight(kg, date) {
  state.weights = state.weights.filter((w) => w.date !== date).concat({ date, kg: r1(kg) })
    .sort((a, b) => a.date.localeCompare(b.date));
  const last = state.weights[state.weights.length - 1];
  if (last) state.profile.weight = last.kg;
  save();
}

// Нужна ли копия: её ещё не было или последней больше двух недель
function backupDue() {
  const hasData = Object.keys(state.diary).length + state.workouts.length + state.runs.length >= 3;
  return hasData && Date.now() - (state.settings.lastBackup || 0) >= 14 * 864e5;
}

export function render(el) {
  root = el || root;
  const lastW = latestWeight();
  root.innerHTML = `
    <header class="top"><h1>Ещё</h1></header>
    <section class="card menu">
      <button data-go="goals"><span class="mi" style="--c:#ff5f57"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="0.9" fill="currentColor"/></svg></span>Цели и норма<small>${r0(state.profile.kcal)} ккал</small></button>
      <button data-go="weight"><span class="mi" style="--c:#30b0c7"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M8.2 10.2a5 5 0 0 1 7.6 0"/><path d="M12 10.6l1.4-2"/></svg></span>Вес тела<small>${lastW ? fmt1(lastW.kg) + ' кг' : ''}</small></button>
      <button data-go="recipes"><span class="mi" style="--c:#ff9f0a"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 11h15v2.5a6 6 0 0 1-6 6h-3a6 6 0 0 1-6-6z"/><path d="M3 11h18"/><path d="M9 4.5c-.8 1 .8 2 0 3M12.5 4.5c-.8 1 .8 2 0 3"/></svg></span>Рецепты<small>${Object.values(state.foods).filter((f) => f.src === 'recipe').length || ''}</small></button>
      <button data-go="foods"><span class="mi" style="--c:#34c759"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 8.5 12 4.5l7.5 4v7L12 19.5l-7.5-4z"/><path d="M4.5 8.5 12 12.5l7.5-4M12 12.5v7"/></svg></span>Мои продукты<small>${Object.values(state.foods).filter((f) => f.src !== 'recipe').length || ''}</small></button>
    </section>
    <section class="card menu">
      <button data-go="settings"><span class="mi" style="--c:#8e8e93"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.8"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6"/><circle cx="12" cy="12" r="6"/></svg></span>Настройки<small>${G.hasKey() ? '' : 'нужен ключ Gemini'}</small></button>
      <button data-go="backup"><span class="mi" style="--c:#0a84ff"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 18.5a4 4 0 0 1-.6-7.95 5.5 5.5 0 0 1 10.6 1.45 3.3 3.3 0 0 1-.5 6.5z"/><path d="M12 16v-5M9.8 13l2.2-2.2 2.2 2.2"/></svg></span>Резервная копия<small>${backupDue() ? '<i class="warn-dot" role="img" aria-label="пора сохранить"></i>' : ''}</small></button>
    </section>
    <section class="card menu">
      <button data-go="mealphoto"><span class="mi" style="--c:#bf5af2"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9a2 2 0 0 1 2-2h1.6l1.4-2h6l1.4 2H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.2"/><path d="M18.5 3.2v2.6M17.2 4.5h2.6" /></svg></span>Оценить фото еды<small>экспериментально</small></button>
    </section>
    <p class="muted small center">Workout Companion · данные хранятся только на этом телефоне</p>`;
  const go = { goals, weight, recipes, foods: myFoods, settings, backup, mealphoto };
  root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go[b.dataset.go]()));
}

// ---------- Цели: формула Миффлина — Сан Жеора + ручная правка ----------
const ACT = [[1.2, 'Минимум движения'], [1.375, '1–3 тренировки в неделю'], [1.55, '3–5 тренировок в неделю'], [1.725, '6–7 тренировок в неделю'], [1.9, 'Тяжёлый физический труд + спорт']];
const GOALS = [['loss', 'Похудение (−15%)', 0.85], ['keep', 'Поддержание', 1], ['gain', 'Набор массы (+10%)', 1.1]];

// Разумные границы целей — и для ручной правки, и для Тренера
export const GOAL_LIMITS = { kcal: [800, 10000], p: [0, 600], f: [0, 600], c: [0, 1500] };
const BODY_LIMITS = { age: [10, 100, 'возраст'], height: [100, 250, 'рост'], weight: [30, 300, 'вес'] };

export function formula(p) {
  const bmr = 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === 'm' ? 5 : -161);
  const tdee = bmr * p.activity;
  const kcal = Math.round((tdee * (GOALS.find((g) => g[0] === p.goal) || GOALS[1])[2]) / 10) * 10;
  const prot = Math.round(p.weight * 2);           // 2 г/кг
  const fat = Math.round(p.weight * 1);            // 1 г/кг
  const carb = Math.max(0, Math.round((kcal - prot * 4 - fat * 9) / 4));
  return { bmr: Math.round(bmr), tdee: Math.round(tdee), kcal, p: prot, f: fat, c: carb };
}

function goals() {
  const p = { ...state.profile }, was = JSON.stringify(p);
  const s = sheet('', { tall: true, guard: () => JSON.stringify(p) !== was });
  const draw = () => {
    s.el.innerHTML = `
      <h2>Цели и норма</h2>
      <div class="grid2">
        <label class="field"><span>Пол</span><select data-p="sex"><option value="m" ${p.sex === 'm' ? 'selected' : ''}>Мужской</option><option value="f" ${p.sex === 'f' ? 'selected' : ''}>Женский</option></select></label>
        <label class="field"><span>Возраст</span><input data-p="age" inputmode="numeric" value="${p.age}"></label>
        <label class="field"><span>Рост, см</span><input data-p="height" inputmode="numeric" value="${p.height}"></label>
        <label class="field"><span>Вес, кг</span><input data-p="weight" inputmode="decimal" value="${p.weight}"></label>
      </div>
      <label class="field"><span>Активность</span><select data-p="activity">${ACT.map(([v, l]) => `<option value="${v}" ${+p.activity === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Задача</span><select data-p="goal">${GOALS.map(([v, l]) => `<option value="${v}" ${p.goal === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="formula">
        <div data-formula></div>
        <button class="btn ghost sm" data-apply>Подставить в цели ${icon('down')}</button>
      </div>
      <h3>Цели на день (можно править)</h3>
      <div class="grid4">
        <label class="field"><span>Ккал</span><input data-g="kcal" inputmode="numeric" value="${p.kcal}"></label>
        <label class="field"><span>Белки</span><input data-g="p" inputmode="numeric" value="${p.p}"></label>
        <label class="field"><span>Жиры</span><input data-g="f" inputmode="numeric" value="${p.f}"></label>
        <label class="field"><span>Углев.</span><input data-g="c" inputmode="numeric" value="${p.c}"></label>
      </div>
      <p class="hint" data-sum></p>
      <button class="btn primary block" data-save>Сохранить</button>`;
    // пересчитываем только строки формулы: перерисовка всей формы «съедала» нажатие на «Сохранить»
    const calcF = () => {
      const f = formula(p);
      s.el.querySelector('[data-formula]').innerHTML = `<p class="muted small">Базовый обмен ${f.bmr} ккал × активность = ${f.tdee} ккал на поддержание</p>
        <p>По формуле: <b>${f.kcal} ккал</b> · Б: ${f.p} · Ж: ${f.f} · У: ${f.c}</p>`;
      return f;
    };
    calcF();
    s.el.querySelectorAll('[data-p]').forEach((i) => i.addEventListener('input', () => {
      const k = i.dataset.p;
      p[k] = k === 'sex' || k === 'goal' ? i.value : num(i.value);
      calcF();
    }));
    const sum = () => {
      const k = 4 * p.p + 9 * p.f + 4 * p.c;
      s.el.querySelector('[data-sum]').textContent = Math.abs(k - p.kcal) > 60 ? `БЖУ дают ${r0(k)} ккал, а цель ${r0(p.kcal)}.` : '';
    };
    s.el.querySelectorAll('[data-g]').forEach((i) => i.addEventListener('input', () => { p[i.dataset.g] = r0(num(i.value)); sum(); }));
    sum();
    s.el.querySelector('[data-apply]').addEventListener('click', () => { const f = formula(p); Object.assign(p, { kcal: f.kcal, p: f.p, f: f.f, c: f.c }); draw(); });
    s.el.querySelector('[data-save]').addEventListener('click', () => {
      for (const [k, [lo, hi, name]] of Object.entries(BODY_LIMITS)) if (p[k] < lo || p[k] > hi) return toast(`Проверьте ${name}: от ${lo} до ${hi}`, 3000);
      if (p.kcal < GOAL_LIMITS.kcal[0] || p.kcal > GOAL_LIMITS.kcal[1]) return toast(`Проверьте калории: от ${GOAL_LIMITS.kcal[0]} до ${GOAL_LIMITS.kcal[1]}`, 3000);
      if (['p', 'f', 'c'].some((k) => p[k] < 0 || p[k] > GOAL_LIMITS[k][1])) return toast('Проверьте белки, жиры и углеводы', 3000);
      const newKg = p.weight !== state.profile.weight;
      Object.assign(state.profile, p);
      if (newKg) setWeight(p.weight, todayKey());     // новый вес попадает и в журнал: его видят график и Тренер
      save(); s.close(); toast('Цели сохранены'); render();
    });
  };
  draw();
}

// ---------- Вес ----------
function weight() {
  const s = sheet('', { tall: true });
  const draw = () => {
    const ws = [...state.weights].sort((a, b) => a.date.localeCompare(b.date));
    const today = ws.find((w) => w.date === todayKey());
    let chart = '';
    if (ws.length >= 2) {
      const pts = ws.slice(-30), W = 300, H = 110;
      const lo = Math.min(...pts.map((w) => w.kg)) - 0.5, hi = Math.max(...pts.map((w) => w.kg)) + 0.5;
      const x = (i) => (i / (pts.length - 1)) * (W - 20) + 10, y = (v) => H - ((v - lo) / (hi - lo)) * (H - 10) - 5;
      chart = `<svg class="line-chart" viewBox="0 0 ${W} ${H + 16}"><polyline points="${pts.map((w, i) => `${x(i)},${y(w.kg)}`).join(' ')}"/>
        ${pts.map((w, i) => `<circle cx="${x(i)}" cy="${y(w.kg)}" r="3"/>`).join('')}
        <text x="4" y="${H + 14}">${shortDate(pts[0].date)}</text><text x="${W - 4}" y="${H + 14}" text-anchor="end">${shortDate(pts[pts.length - 1].date)}</text></svg>`;
      const d = ws[ws.length - 1].kg - ws[0].kg;
      chart += `<p class="muted small">С ${shortDate(ws[0].date)}: ${d >= 0 ? '+' : ''}${fmt1(d)} кг</p>`;
    }
    s.el.innerHTML = `
      <h2>Вес тела</h2>
      <div class="row">
        <input data-kg inputmode="decimal" placeholder="кг" value="${today ? today.kg : ''}">
        <input data-date type="date" value="${todayKey()}">
        <button class="btn primary" data-add>Записать</button>
      </div>
      <p class="muted small">Лучше взвешиваться утром натощак.</p>
      ${chart}
      ${ws.slice().reverse().slice(0, 40).map((w) => `<div class="hist-ex"><b>${shortDate(w.date)}</b><span>${fmt1(w.kg)} кг <button class="icon-btn sm" data-rm="${w.date}" aria-label="Удалить">${icon('close')}</button></span></div>`).join('')}`;
    s.el.querySelector('[data-add]').addEventListener('click', () => {
      const kg = num(s.el.querySelector('[data-kg]').value);
      const date = s.el.querySelector('[data-date]').value || todayKey();
      if (kg < 30 || kg > 300) return toast('Введите вес в кг');
      setWeight(kg, date); draw(); render();
    });
    s.el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => {
      const gone = state.weights.find((w) => w.date === b.dataset.rm);
      if (!gone) return;
      state.weights = state.weights.filter((w) => w !== gone);
      const last = latestWeight();
      if (last) state.profile.weight = last.kg;
      save(); draw(); render();
      toast(`Удалено: ${fmt1(gone.kg)} кг`, 5000, {
        action: 'Отменить',
        onAction: () => {
          if (!state.weights.some((w) => w.date === gone.date)) setWeight(gone.kg, gone.date);
          if (s.el.isConnected) draw();
          render();
        },
      });
    }));
  };
  draw();
}

// ---------- Рецепты: продукт из нескольких ингредиентов ----------
function recipes() {
  const list = Object.values(state.foods).filter((f) => f.src === 'recipe');
  const s = sheet(`<h2>Рецепты</h2>
    <p class="muted small">Соберите блюдо из продуктов и укажите вес готового блюда — КБЖУ на 100 г посчитается само, и рецепт появится в поиске.</p>
    ${list.map((f) => `<button class="food-row" data-id="${esc(f.id)}"><span class="fr-name">${esc(f.name)}</span><span class="fr-meta">${r0(f.kcal)} ккал · Б: ${fmt1(f.p)} Ж: ${fmt1(f.f)} У: ${fmt1(f.c)} на 100 г</span></button>`).join('')}
    <button class="btn primary block" data-new>+ Новый рецепт</button>`, { tall: true });
  s.el.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => { s.close(); editRecipe(state.foods[b.dataset.id]); }));
  s.el.querySelector('[data-new]').addEventListener('click', () => { s.close(); editRecipe(); });
}

const ingSize = (u) => (u ? { u: u.g, k: u.k, pc: u.g >= 30, ...(u.g >= 30 ? { g: u.g } : {}) } : {});
const fmtN = (n) => String(Math.round(n * 100) / 100).replace('.', LANG === 'en' ? '.' : ',');
function editRecipe(orig) {
  const r = orig ? JSON.parse(JSON.stringify(orig.recipe)) : { items: [], cookedG: '' };
  let name = orig ? orig.name : '';
  const shot = () => JSON.stringify([name, r]), was = shot();
  const s = sheet('', { tall: true, guard: () => shot() !== was });
  const total = () => {
    const tot = r.items.reduce((a, it) => {
      const v = calc(it, it.g);
      a.kcal += v.kcal; a.p += v.p; a.f += v.f; a.c += v.c; a.g += it.g; return a;
    }, { kcal: 0, p: 0, f: 0, c: 0, g: 0 });
    const cooked = num(r.cookedG) || tot.g;
    return { tot, cooked, k: cooked ? 100 / cooked : 0 };
  };
  // Только итоги: полная перерисовка при вводе граммов «съедала» нажатие на «Сохранить»
  const sums = () => {
    const { tot, k } = total();
    s.el.querySelector('[data-raw]').textContent = `Вес готового блюда, г (сырые ингредиенты: ${r0(tot.g)} г)`;
    s.el.querySelector('[data-cooked]').placeholder = r0(tot.g);
    s.el.querySelector('[data-sums]').innerHTML = `Всё блюдо: <b>${r0(tot.kcal)}</b> ккал<span>на 100 г: ${r0(tot.kcal * k)} ккал · Б: ${fmt1(tot.p * k)} Ж: ${fmt1(tot.f * k)} У: ${fmt1(tot.c * k)}</span>`;
  };
  const draw = () => {
    s.el.innerHTML = `
      <h2>${orig ? 'Рецепт' : 'Новый рецепт'}</h2>
      <label class="field"><span>Название</span><input data-name value="${esc(name)}" placeholder="Напр. Овсянка с бананом"></label>
      <h3>Ингредиенты</h3>
      ${r.items.map((it, i) => `<div class="ing"><span>${esc(it.name)}${it.pc && it.u ? `<small data-igg="${i}">${r0(it.g)} г</small>` : ''}</span><input data-ig="${i}" inputmode="decimal" value="${it.pc && it.u ? fmtN(it.g / it.u) : it.g}">${it.u ? `<button class="est-u" data-iu="${i}" aria-label="Единица: граммы, штуки или порции">${it.pc ? (it.k === 'por' ? 'порц.' : 'шт') : 'г'}</button>` : '<span class="est-u">г</span>'}<button class="icon-btn sm" data-rm="${i}" aria-label="Убрать">${icon('close')}</button></div>`).join('') || '<p class="muted small">Пока пусто</p>'}
      <button class="btn ghost block" data-add>+ Ингредиент</button>
      <label class="field"><span data-raw></span><input data-cooked inputmode="decimal" value="${esc(r.cookedG)}"></label>
      <div class="field"><span>Сколько получилось (необязательно)</span><div class="pc-set"><input data-pcs inputmode="decimal" value="${esc(r.pieces || '')}" placeholder="—" aria-label="Сколько получилось">
        <div class="seg sm" data-pck>${[['pc', 'Штук'], ['por', 'Порций']].map(([k, l]) => `<button data-v="${k}" class="${(r.piecesK || 'pc') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
      <div class="calc-out" data-sums></div>
      <button class="btn primary block" data-save>Сохранить рецепт</button>
      ${orig ? '<button class="btn danger-text block" data-del>Удалить рецепт</button>' : ''}`;
    sums(); segPill(s.el);
    s.el.querySelectorAll('[data-pck] button').forEach((b) => b.addEventListener('click', () => {
      r.piecesK = b.dataset.v;
      s.el.querySelectorAll('[data-pck] button').forEach((x) => x.classList.toggle('on', x === b));
    }));
    s.el.querySelector('[data-name]').addEventListener('input', (e) => (name = e.target.value));
    s.el.querySelectorAll('[data-ig]').forEach((i) => i.addEventListener('input', () => { 
      const it = r.items[+i.dataset.ig], small = s.el.querySelector(`[data-igg="${i.dataset.ig}"]`);
      it.g = Math.max(0, num(i.value)) * (it.pc && it.u ? it.u : 1);
      if (small) small.textContent = `${r0(it.g)} г`;
      sums();
    }));
    s.el.querySelectorAll('[data-iu]').forEach((b) => b.addEventListener('click', () => { const it = r.items[+b.dataset.iu]; it.pc = !it.pc; if (!it.pc) it.g = r1(it.g); draw(); }));
    s.el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { r.items.splice(+b.dataset.rm, 1); draw(); }));
    s.el.querySelector('[data-cooked]').addEventListener('input', (e) => { r.cookedG = e.target.value; sums(); });
    s.el.querySelector('[data-pcs]').addEventListener('input', (e) => { r.pieces = e.target.value; });
    s.el.querySelector('[data-add]').addEventListener('click', () => pickFood({
      title: 'Ингредиент', allowTools: false,
      onPick: (f) => { r.items.push({ foodId: f.id, name: f.name, kcal: f.kcal, p: f.p, f: f.f, c: f.c, g: 100, ...ingSize(unitOf(f)) }); draw(); },
    }));
    s.el.querySelector('[data-save]').addEventListener('click', () => {
      if (!name.trim()) return toast('Введите название');
      const { tot, cooked, k } = total();
      if (!r.items.length || !(cooked > 0)) return toast('Добавьте ингредиенты');
      saveFood({ id: orig && orig.id, name, kcal: tot.kcal * k, p: tot.p * k, f: tot.f * k, c: tot.c * k, src: 'recipe', recipe: r,
        // размер: из числа готовых штук или порций, иначе тот, что задан в меню «Размер порции»
        ...(num(r.pieces) > 0 ? { unitG: cooked / num(r.pieces), unitK: r.piecesK } : orig && !num(orig.recipe.pieces) ? { unitG: orig.unitG, unitK: orig.unitK } : {}) });
      s.close(); toast('Рецепт сохранён'); render();
    });
    const del = s.el.querySelector('[data-del]');
    del && del.addEventListener('click', async () => {
      if (await confirmSheet(`Удалить рецепт «${name}»? Записи в дневнике останутся.`)) { delete state.foods[orig.id]; save(); s.close(); render(); }
    });
  };
  draw();
}

// ---------- Мои продукты ----------
function myFoods() {
  const s = sheet('', { tall: true });
  const draw = () => {
    const list = Object.values(state.foods).filter((f) => f.src !== 'recipe').sort((a, b) => a.name.localeCompare(b.name));
    const SRC = { label: 'фото', off: 'OFF', user: 'вручную', ai: '≈ Gemini' };
    s.el.innerHTML = `<h2>Мои продукты</h2>
      ${list.length ? list.map((f) => `<button class="food-row" data-id="${esc(f.id)}"><span class="fr-name">${esc(f.name)} <em class="tag">${SRC[f.src] || ''}</em></span><span class="fr-meta">${r0(f.kcal)} ккал · Б: ${fmt1(f.p)} Ж: ${fmt1(f.f)} У: ${fmt1(f.c)}${f.barcode ? ' · ' + icon('barcode', 'inl') : ''}</span></button>`).join('') : '<p class="muted">Сюда попадают продукты с фото этикеток, по штрих-коду, из оценок Gemini и добавленные вручную.</p>'}
      <button class="btn primary block" data-new>+ Добавить продукт</button>`;
    s.el.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => editFood(state.foods[b.dataset.id], draw)));
    s.el.querySelector('[data-new]').addEventListener('click', () => customFood({ onSaved: () => draw() }));
  };
  draw();
}
function editFood(f, after) {
  const s = sheet(`<h2>${esc(f.name)}</h2>
    <p>${r0(f.kcal)} ккал · Б: ${fmt1(f.p)} · Ж: ${fmt1(f.f)} · У: ${fmt1(f.c)} на 100 г</p>
    ${unitOf(f) ? `<p class="muted small">${sizeText(unitOf(f))}</p>` : ''}
    ${f.barcode ? `<p class="muted small">Штрих-код ${esc(f.barcode)}</p>` : ''}
    <button class="btn ghost block" data-edit>Изменить</button>
    <button class="btn danger-text block" data-del>Удалить продукт</button>`);
  s.el.querySelector('[data-edit]').addEventListener('click', () => { s.close(); customFood({ title: 'Изменить продукт', data: f, onSaved: () => after() }); });
  s.el.querySelector('[data-del]').addEventListener('click', async () => {
    if (await confirmSheet(`Удалить «${f.name}» из базы? Записи в дневнике останутся.`)) { delete state.foods[f.id]; save(); s.close(); after(); }
  });
}

// ---------- Фото еды (экспериментально) ----------
function mealphoto() {
  const hour = new Date().getHours();
  const meal = hour < 11 ? 'breakfast' : hour < 16 ? 'lunch' : hour < 21 ? 'dinner' : 'snack';
  const s = sheet(`<h2>Оценить фото еды</h2>
    <p class="muted">Gemini попробует определить блюда и их вес по фото. Это <b>очень приблизительно</b> (ошибка может быть 20–40%). Записи попадут в сегодняшний дневник с пометкой ≈.</p>
    <button class="btn primary block" data-go>${icon('camera')} Сфоткать тарелку</button>`);
  s.el.querySelector('[data-go]').addEventListener('click', () => { s.close(); photoFlow(meal); });
}

// ---------- Настройки ----------
function settings() {
  const st = state.settings;
  const s = sheet(`<h2>Настройки</h2>
    <h3>Тема</h3>
    <div class="theme-group">
      <div class="seg" data-theme-seg>${[['system', 'Системная'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([v, l]) => `<button data-v="${v}" class="${st.theme === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="sub-row">
        <div class="seg sm" data-bg-seg>${[['plain', 'Однотонная'], ['color', 'Цветная']].map(([v, l]) => `<button data-v="${v}" class="${(st.bg || 'plain') === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>
    </div>

    <h3>Язык</h3>
    <div class="seg" data-lang data-notr>${[['ru', 'Русский'], ['en', 'English']].map(([v, l]) => `<button data-v="${v}" class="${LANG === v ? 'on' : ''}">${l}</button>`).join('')}</div>


    <h3>Gemini API</h3>
    <label class="field"><span>Ключ API</span><input data-key type="password" value="${esc(st.geminiKey)}" placeholder="AIza…" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <details class="howto"><summary>Как получить ключ (бесплатно)</summary>
      <ol><li>Откройте <b>aistudio.google.com</b> и войдите в Google-аккаунт.</li>
      <li>Нажмите <b>Get API key</b> → <b>Create API key</b>.</li>
      <li>Скопируйте ключ и вставьте сюда.</li></ol>
      <p class="muted small">Ключ хранится только на этом телефоне и не попадает в резервную копию. На бесплатном тарифе Google может использовать запросы для улучшения моделей и есть лимиты в минуту/день.</p>
    </details>
    <label class="field"><span>Модель</span><select data-model><option value="${esc(st.geminiModel)}">${esc(st.geminiModel || 'выбрать автоматически')}</option></select></label>
    <label class="switch-row">
      <span>Передавать Тренеру мои данные<small>Цель, вес, съеденное за сегодня, последние тренировки и пробежки — для персональных советов</small></span>
      <input type="checkbox" class="switch" data-share ${st.shareContext ? 'checked' : ''}>
    </label>
    <button class="btn ghost block" data-check>Проверить ключ и загрузить модели</button>
    <p class="hint" data-status></p>
    <button class="btn primary block" data-save>Сохранить</button>`, { tall: true });

  segPill(s.el);
  s.el.querySelectorAll('[data-lang] button').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.v === LANG) return;
    st.lang = b.dataset.v; saveNow(); location.reload();
  }));
  s.el.querySelectorAll('[data-bg-seg] button').forEach((b) => b.addEventListener('click', () => {
    st.bg = b.dataset.v; applyTheme(); save();
    s.el.querySelectorAll('[data-bg-seg] button').forEach((x) => x.classList.toggle('on', x === b));
  }));
  s.el.querySelectorAll('[data-theme-seg] button').forEach((b) => b.addEventListener('click', () => {
    st.theme = b.dataset.v; applyTheme(); save();
    s.el.querySelectorAll('[data-theme-seg] button').forEach((x) => x.classList.toggle('on', x === b));
  }));
  const status = s.el.querySelector('[data-status]');
  s.el.querySelector('[data-check]').addEventListener('click', async () => {
    st.geminiKey = s.el.querySelector('[data-key]').value.trim();
    status.textContent = 'Проверяю…';
    try {
      const models = await G.listModels();
      const def = G.pickDefaultModel(models);
      const cur = st.geminiModel && models.some((m) => m.id === st.geminiModel) ? st.geminiModel : def;
      s.el.querySelector('[data-model]').innerHTML = models
        .filter((m) => /^gemini/.test(m.id))
        .map((m) => `<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(m.id)}${m.id === def ? ' (рекомендуется)' : ''}</option>`).join('');
      status.textContent = `Ключ работает. Доступно моделей: ${models.length}.`;
    } catch (e) {
      status.textContent = e.message;
    }
  });
  s.el.querySelector('[data-save]').addEventListener('click', () => {
    st.geminiKey = s.el.querySelector('[data-key]').value.trim();
    st.geminiModel = s.el.querySelector('[data-model]').value;
    st.shareContext = s.el.querySelector('[data-share]').checked;
    save(); s.close(); toast('Сохранено'); render();
  });
}

// ---------- Резервная копия и память ----------
function fmtBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${fmt1(bytes / (1024 * 1024))} МБ`;
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}
function lsBytes() {
  let n = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += (k.length + (localStorage.getItem(k) || '').length) * 2; } } catch {}
  return n;
}
function lastBackupText() {
  const ts = state.settings.lastBackup;
  return ts ? `Последняя копия: ${prettyDate(todayKey(new Date(ts)))}` : 'Копия ещё не сохранялась';
}

function backup() {
  const s = sheet(`<h2>Резервная копия</h2>
    <p class="muted">Все данные хранятся только в этом приложении на телефоне. Периодически сохраняйте копию в «Файлы» или iCloud Drive — пригодится при смене телефона. Ключ Gemini в копию не попадает.</p>
    <p class="muted small" data-lastb>${lastBackupText()}</p>
    <button class="btn primary block" data-export>Сохранить копию</button>
    <button class="btn ghost block" data-import>Восстановить из файла</button>
    <button class="btn ghost block" data-back hidden></button>
    <h3>Память на телефоне</h3>
    <div class="storage-box" data-storage></div>`, { tall: true });

  const drawStorage = async () => {
    const box = s.el.querySelector('[data-storage]');
    if (!box) return;
    const ls = lsBytes();
    const lsPct = Math.min(100, (ls / (5 * 1024 * 1024)) * 100);
    let idb = { files: 0, fileBytes: 0, thumbBytes: 0 };
    try { idb = await MediaStore.stats(); } catch {}
    if (!box.isConnected) return;
    box.innerHTML = `
      <div class="st-row-stat"><span>Дневник, тренировки и чаты</span><b>${fmtBytes(ls)} / ~5 МБ</b></div>
      <div class="bar"><i class="${lsPct > 80 ? 'over' : 'p'}" style="width:${lsPct}%"></i></div>
      <div class="st-row-stat" style="margin-top:10px"><span>Файлы в чатах (${idb.files})</span><b>${idb.fileBytes ? fmtBytes(idb.fileBytes) : '0 КБ'}</b></div>
      ${idb.files ? `<button class="btn ghost sm block" data-clear-media>Очистить файлы из чатов</button>` : ''}`;
    const clr = box.querySelector('[data-clear-media]');
    clr && clr.addEventListener('click', async () => {
      if (!(await confirmSheet('Удалить оригиналы фото, видео и PDF из чатов? Текст переписки и превью останутся.', 'Очистить'))) return;
      await MediaStore.clearOriginals();
      for (const c of state.chats || []) for (const m of c.msgs || []) for (const a of m.media || []) a.saved = false;
      save(); toast('Файлы очищены'); drawStorage();
    });
  };
  drawStorage();

  // Превью читаем заранее: iOS открывает «Поделиться» только сразу после нажатия
  let thumbs = null;
  const thumbsReady = MediaStore.thumbs().catch(() => ({})).then((t) => (thumbs = t));

  const markExported = () => {
    state.settings.lastBackup = Date.now();
    save(); render();
    const lb = s.el.querySelector('[data-lastb]');
    if (lb) lb.textContent = lastBackupText();
  };

  s.el.querySelector('[data-export]').addEventListener('click', async () => {
    const name = `workout-companion-${todayKey()}.json`;
    if (!thumbs) await thumbsReady;
    const file = new File([exportData(thumbs)], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); markExported(); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    markExported();
  });
  s.el.querySelector('[data-import]').addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'application/json,.json';
    input.addEventListener('change', async () => {
      const f = input.files[0];
      if (!f) return;
      if (!(await confirmSheet('Заменить все текущие данные данными из файла?', 'Заменить'))) return;
      try { restore(await f.text(), true); }
      catch (e) { toast(e.message, 4000); }
    });
    input.click();
  });

  // Возврат к данным, которые были до последнего восстановления
  const back = s.el.querySelector('[data-back]');
  MediaStore.getSafety().then((c) => {
    if (!c || !back.isConnected) return;
    back.hidden = false;
    back.textContent = `Вернуть данные до восстановления (${prettyDate(todayKey(new Date(c.ts)))})`;
    back.addEventListener('click', async () => {
      if (await confirmSheet('Вернуть данные, которые были до восстановления из файла? Текущие заменятся.', 'Вернуть')) restore(c.json, false);
    });
  }).catch(() => {});
}

// Восстановление. keep — сначала сохранить текущие данные как запасную копию
async function restore(text, keep) {
  try {
    if (keep) {
      try { await MediaStore.putSafety(exportData()); }
      catch { if (!(await confirmSheet('Не удалось сохранить запасную копию текущих данных. Всё равно заменить?', 'Заменить'))) return; }
    }
    const { thumbs, skipped } = importData(text);
    await MediaStore.putThumbs(thumbs).catch(() => {});   // без превью чат всё равно откроется
    if (!keep) await MediaStore.dropSafety().catch(() => {});
    toast(skipped ? `Данные восстановлены. Пропущено повреждённых записей: ${skipped}` : 'Данные восстановлены', 4000);
    setTimeout(() => location.reload(), skipped ? 2500 : 600);
  } catch (e) { toast(e.message, 4000); }
}
