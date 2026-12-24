// Инструменты, которыми Тренер (Gemini) может пользоваться в приложении:
// читать дневник, записывать еду, раскладывать её по приёмам пищи, записывать бег и вес,
// создавать шаблоны тренировок из программы, менять цели.
import { state, save, saveNow } from './store.js';
import { isEn, trName } from './i18n.js';
import { MEALS, addEntryOn, foodById, searchFoods, saveFood, dayTotals, unitOf, sizeOf, sizeData, pieces, portion } from './nutrition.js';
import { setWeight, latestWeight, GOAL_LIMITS } from './more.js';
import { allExercises, exById, daysOf, WD } from './strength.js';
import { MUSCLE_GROUPS } from './exercises.js';
import { uid, todayKey, parseKey, num, r0, r1, fmt1, parseDuration, parsePace, fmtDuration, fmtPace } from './util.js';

const MEAL_KEYS = MEALS.map((m) => m[0]);
const mealName = (k) => (MEALS.find((m) => m[0] === k) || [, k])[1];
const S = (description, extra = {}) => ({ type: 'STRING', description, ...extra });
const N = (description) => ({ type: 'NUMBER', description });
const DATE = S('Дата в формате YYYY-MM-DD. Если не указана — сегодня.');
const MEAL = S('Приём пищи', { enum: MEAL_KEYS });

const UNIT = { type: 'STRING', enum: ['штука', 'порция'], description: 'Что весит piece_g: штука или порция' };
const kindOf = (t) => (t === 'порция' ? 'por' : 'pc');
export const TOOLS = [
  {
    name: 'get_diary',
    description: 'Дневник питания за день: записи (id, приём пищи, продукт, граммы, КБЖУ, время добавления), итоги и цели.',
    parameters: { type: 'OBJECT', properties: { date: DATE } },
  },
  {
    name: 'search_foods',
    description: 'Поиск продукта в базе приложения (встроенная база + продукты пользователя). Возвращает food_id, КБЖУ на 100 г и вес одной штуки или порции piece_g (piece_unit — штука или порция), если он известен.',
    parameters: { type: 'OBJECT', properties: { query: S('Название продукта (по-русски, украински или чешски)') }, required: ['query'] },
  },
  {
    name: 'add_food_entries',
    description: 'Записать съеденное в дневник. Если продукт найден через search_foods — передай food_id. Иначе укажи name и КБЖУ на 100 г (своя оценка).',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: DATE,
        entries: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              meal: MEAL,
              food_id: S('id из search_foods'),
              name: S('Название, если нет food_id'),
              grams: N('Сколько граммов съедено (всего)'),
              pieces: N('Сколько штук или порций, если еду считают ими. Граммы тогда можно не указывать, если у продукта есть piece_g'),
              piece_g: N('Вес одной штуки или порции в граммах, если его нет у продукта'),
              piece_unit: UNIT,
              kcal_per100: N('Ккал на 100 г, если нет food_id'),
              protein_per100: N('Белки на 100 г'),
              fat_per100: N('Жиры на 100 г'),
              carbs_per100: N('Углеводы на 100 г'),
            },
            required: ['meal'],
          },
        },
      },
      required: ['entries'],
    },
  },
  {
    name: 'update_diary_entries',
    description: 'Изменить записи дневника: перенести в другой приём пищи, изменить граммы или перенести на другую дату. entry_id берётся из get_diary.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: DATE,
        changes: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { entry_id: S('id записи'), meal: MEAL, grams: N('Новые граммы'), pieces: N('Новое число штук или порций (вместо граммов)'), new_date: S('Новая дата YYYY-MM-DD') },
            required: ['entry_id'],
          },
        },
      },
      required: ['changes'],
    },
  },
  {
    name: 'delete_diary_entries',
    description: 'Удалить записи из дневника по их id (из get_diary).',
    parameters: { type: 'OBJECT', properties: { date: DATE, entry_ids: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['entry_ids'] },
  },
  {
    name: 'save_food_product',
    description: 'Сохранить продукт в базу пользователя (КБЖУ на 100 г), чтобы потом находить поиском.',
    parameters: {
      type: 'OBJECT',
      properties: { name: S('Название'), kcal: N('Ккал на 100 г'), protein: N('Белки на 100 г'), fat: N('Жиры на 100 г'), carbs: N('Углеводы на 100 г'), piece_g: N('Вес одной штуки или порции в граммах, если продукт считают ими'), piece_unit: UNIT },
      required: ['name', 'kcal', 'protein', 'fat', 'carbs'],
    },
  },
  {
    name: 'log_weight',
    description: 'Записать вес тела.',
    parameters: { type: 'OBJECT', properties: { kg: N('Вес в кг'), date: DATE }, required: ['kg'] },
  },
  {
    name: 'log_run',
    description: 'Записать беговую тренировку. Кросс: время и скорость дорожки (км/ч), темп или дистанция. Отрезки (type sprint, длина отрезка segment_m — 500 м по умолчанию, бывает 1000 м): скорость дорожки, число отрезков и сколько выполнено — время и дистанция посчитаются.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: DATE, type: S('cross — кросс, sprint — отрезки (по умолчанию cross)'),
        time: S('Кросс: длительность — минуты ("20") или "мм:сс"'),
        speed_kmh: N('Скорость на беговой дорожке, км/ч'), pace: S('Темп мин/км, "4:30"'), distance_km: N('Дистанция кросса, км'),
        reps: N('Интервалы: число отрезков'), reps_done: N('Интервалы: сколько выполнено (по умолчанию все)'),
        segment_m: N('Интервалы: длина отрезка, м'), rest_sec: N('Интервалы: отдых между отрезками, с'),
        feel: S('easy | ok | hard — как далось'), note: S('Заметка'),
      },
    },
  },
  {
    name: 'get_training',
    description: 'Шаблоны тренировок (программа), последние силовые тренировки и пробежки.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'create_workout_template',
    description: 'Создать шаблон тренировки (день программы). Упражнения подбираются по названию из справочника, новых — создаются. Если шаблон с таким названием есть — обновляется только то, что передано: чтобы поменять дни недели, передай name и weekdays без exercises.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: S('Название, напр. "День 1 — Верх"'),
        weekdays: { type: 'ARRAY', description: 'По каким дням недели эта тренировка. Пустой список — без дней', items: { type: 'STRING', enum: WD } },
        exercises: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              exercise: S('Название упражнения по-русски'),
              muscle_group: S('Группа мышц', { enum: MUSCLE_GROUPS }),
              sets: { type: 'INTEGER', description: 'Подходов' },
              reps: S('Повторы, напр. "8-10"'),
              rest_sec: { type: 'INTEGER', description: 'Отдых после подхода, сек. В суперсете — отдых перед следующим упражнением; 0 — сразу к следующему' },
              superset_with_previous: { type: 'BOOLEAN', description: 'В суперсете с предыдущим упражнением' },
              note: S('Заметка'),
            },
            required: ['exercise', 'sets'],
          },
        },
      },
      required: ['name'],
    },
  },
  {
    name: 'set_goals',
    description: 'Изменить дневные цели по калориям и БЖУ.',
    parameters: { type: 'OBJECT', properties: { kcal: N('Ккал'), protein: N('Белки, г'), fat: N('Жиры, г'), carbs: N('Углеводы, г') } },
  },
];

const READ_ONLY = new Set(['get_diary', 'search_foods', 'get_training']);
export const isMutating = (name) => !READ_ONLY.has(name);

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && todayKey(parseKey(d)) === d;
// Дата не указана — сегодня; указана неверно — ошибка вернётся модели, и она исправится
function validDate(d) {
  if (!d) return todayKey();
  if (!isDate(d)) throw new Error(`неверная дата ${d}, нужен формат YYYY-MM-DD`);
  return d;
}
const words = (s) => norm(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').sort().join(' ');
// Упражнение из справочника — только при полном совпадении слов: «Планка боковая» — это не «Планка»
function findExercise(name) {
  const w = words(name);
  return allExercises().find((e) => words(e.name) === w || (trName(e.name) && words(trName(e.name)) === w));
}
const LIMIT_G = 5000;
const unitName = (u) => (u.k === 'por' ? 'порция' : 'штука');
const hhmm = (t) => (t ? new Date(t).toTimeString().slice(0, 5) : null);
const per100 = (f) => ({ kcal: r0(f.kcal), p: r1(f.p), f: r1(f.f), c: r1(f.c) });
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();

// Каждая функция возвращает { result, actions[] } — actions показываются под ответом в чате
const HANDLERS = {
  get_diary({ date }) {
    const d = validDate(date);
    const t = dayTotals(d), p = state.profile;
    return {
      result: {
        date: d,
        goal: { kcal: p.kcal, protein: p.p, fat: p.f, carbs: p.c },
        totals: { kcal: r0(t.kcal), protein: r0(t.p), fat: r0(t.f), carbs: r0(t.c) },
        entries: (state.diary[d] || []).map((e) => ({
          entry_id: e.id, meal: e.meal, name: e.name, grams: r1(e.g), ...(pieces(e.g, sizeOf(e)) ? { pieces: pieces(e.g, sizeOf(e)), piece_unit: unitName(sizeOf(e)) } : {}), kcal: r0(e.kcal),
          protein: r1(e.p), fat: r1(e.f), carbs: r1(e.c), added_at: hhmm(e.t), approximate: !!e.approx,
        })),
      },
    };
  },

  search_foods({ query }) {
    return { result: { foods: searchFoods(query || '').slice(0, 8).map((f) => ({ food_id: f.id, name: f.name, per100g: per100(f), ...(unitOf(f) ? { piece_g: unitOf(f).g, piece_unit: unitName(unitOf(f)) } : {}), own: f.src !== 'base' })) } };
  },

  add_food_entries({ date, entries }) {
    const d = validDate(date), actions = [], added = [], errors = [];
    for (const it of entries || []) {
      let food = it.food_id ? foodById(it.food_id) : null, approx = false;
      const n = num(it.pieces), known = unitOf(food);
      const own = num(it.piece_g) || (n > 0 && num(it.grams) > 0 ? num(it.grams) / n : 0);
      const u = !(n > 0) ? null : own ? { g: own, k: it.piece_unit ? kindOf(it.piece_unit) : known ? known.k : 'pc' } : known;
      if (n > 0 && !u) { errors.push(`${it.name || it.food_id}: неизвестен вес штуки — передай piece_g или grams`); continue; }
      const g = u ? n * u.g : num(it.grams);
      const meal = MEAL_KEYS.includes(it.meal) ? it.meal : 'snack';
      if (g <= 0 || g > LIMIT_G) { errors.push(`${it.name || it.food_id}: неправдоподобные граммы`); continue; }
      if (!food) {
        if (!it.name || it.kcal_per100 == null) { errors.push(`${it.name || it.food_id}: нет продукта в базе и нет КБЖУ`); continue; }
        const pos = (v, max) => Math.min(max, Math.max(0, num(v)));
        food = { id: 'ai', name: it.name, kcal: pos(it.kcal_per100, 950), p: pos(it.protein_per100, 100), f: pos(it.fat_per100, 100), c: pos(it.carbs_per100, 100) };
        approx = true;
      }
      const e = addEntryOn(d, meal, food, g, { ...(approx ? { approx: true } : {}), ...sizeData(u) });
      added.push({ entry_id: e.id, name: e.name, grams: g, kcal: r0(e.kcal) });
      actions.push(`${mealName(meal)}: ${e.name}, ${portion(g, u)} — ${r0(e.kcal)} ккал${approx ? ' (≈)' : ''}`);
    }
    return { result: { added, errors, day_totals_kcal: r0(dayTotals(d).kcal) }, actions };
  },

  update_diary_entries({ date, changes }) {
    const d = validDate(date), actions = [], errors = [];
    for (const ch of changes || []) {
      const list = state.diary[d] || [];
      const e = list.find((x) => x.id === ch.entry_id);
      if (!e) { errors.push(`нет записи ${ch.entry_id}`); continue; }
      const parts = [];
      if (ch.meal && MEAL_KEYS.includes(ch.meal) && ch.meal !== e.meal) { parts.push(`→ ${mealName(ch.meal)}`); e.meal = ch.meal; }
      const one = num(ch.pieces) > 0 ? sizeOf(e) || unitOf(foodById(e.foodId)) : null;
      if (num(ch.pieces) > 0 && !one) errors.push(`${e.name}: неизвестен вес штуки — передай grams`);
      const g = one ? num(ch.pieces) * one.g : num(ch.grams);
      if (g > 0 && g <= LIMIT_G && (g !== e.g || one)) {
        if (one) Object.assign(e, sizeData(one));
        if (e.g > 0) {
          const k = g / e.g;
          e.kcal *= k; e.p *= k; e.f *= k; e.c *= k;
        }
        e.g = g;
        parts.push(portion(e.g, sizeOf(e)));
      }
      if (ch.new_date && !isDate(ch.new_date)) errors.push(`неверная дата ${ch.new_date}`);
      else if (ch.new_date && ch.new_date !== d) {
        state.diary[d] = list.filter((x) => x !== e);
        (state.diary[ch.new_date] ||= []).push(e);
        parts.push(`→ ${ch.new_date}`);
      }
      if (parts.length) actions.push(`${e.name}: ${parts.join(', ')}`);
    }
    save();
    return { result: { ok: true, changed: actions.length, errors }, actions };
  },

  delete_diary_entries({ date, entry_ids }) {
    const d = validDate(date), ids = new Set(entry_ids || []);
    const list = state.diary[d] || [];
    const gone = list.filter((e) => ids.has(e.id));
    state.diary[d] = list.filter((e) => !ids.has(e.id));
    save();
    return { result: { deleted: gone.length }, actions: gone.map((e) => `Удалено: ${e.name}, ${r0(e.g)} г`) };
  },

  save_food_product({ name, kcal, protein, fat, carbs, piece_g, piece_unit }) {
    const existing = Object.values(state.foods).find((f) => norm(f.name) === norm(name));
    const f = saveFood({ id: existing && existing.id, name, kcal, p: protein, f: fat, c: carbs, src: 'user', ...(num(piece_g) > 0 ? { unitG: num(piece_g), unitK: kindOf(piece_unit) } : sizeData(existing && unitOf(existing))) });
    return { result: { food_id: f.id }, actions: [`Продукт в базе: ${f.name} (${r0(f.kcal)} ккал/100 г)`] };
  },

  log_weight({ kg, date }) {
    const d = validDate(date), w = num(kg);
    if (w < 30 || w > 300) return { result: { error: 'неправдоподобный вес' } };
    setWeight(w, d);
    return { result: { ok: true }, actions: [`Вес ${d}: ${r1(w)} кг`] };
  },

  log_run({ date, type, time, speed_kmh, pace, distance_km, reps, reps_done, segment_m, rest_sec, feel, note }) {
    const t0 = ['sprint', 'semi'].includes(type) ? 'sprint' : 'cross';
    const speed = num(speed_kmh);
    const fv = ['easy', 'ok', 'hard'].includes(feel) ? feel : undefined;
    let run;
    if (t0 !== 'cross') {
      const n = Math.round(num(reps)), seg = num(segment_m) || (type === 'semi' ? 1000 : 500);
      const done = reps_done != null ? Math.min(n, Math.round(num(reps_done))) : n;
      const p = speed > 0 ? 3600 / speed : parsePace(pace);
      if (n > 100 || seg > 20000) return { result: { error: 'неправдоподобные отрезки' } };
      if (!(n > 0 && p > 0)) return { result: { error: 'для интервалов нужны скорость (или темп) и число отрезков' } };
      const dist = (done * seg) / 1000;
      run = { id: uid(), date: validDate(date), type: t0, place: 'tm', speed: speed > 0 ? r1(speed) : r1(3600 / p), reps: n, done, segM: seg, restSec: rest_sec != null ? Math.max(0, Math.round(num(rest_sec))) : 120, paceSec: p, distKm: Math.round(dist * 100) / 100, timeSec: Math.round(dist * p), feel: fv, note: note || '' };
    } else {
      const t = parseDuration(time);
      let p = speed > 0 ? 3600 / speed : pace ? parsePace(pace) : 0, dist = num(distance_km);
      if (t <= 0 || (!p && !dist)) return { result: { error: 'нужно время и скорость, темп или дистанция' } };
      if (p) dist = t / p; else p = t / dist;
      run = { id: uid(), date: validDate(date), type: 'cross', place: speed > 0 ? 'tm' : 'out', ...(speed > 0 ? { speed: r1(speed) } : {}), timeSec: t, paceSec: p, distKm: Math.round(dist * 100) / 100, feel: fv, note: note || '' };
    }
    if (!(run.paceSec >= 100 && run.paceSec <= 1200 && run.timeSec <= 86400)) return { result: { error: `неправдоподобный темп ${fmtPace(run.paceSec)} мин/км — проверь время, дистанцию и скорость` } };
    if (!run.feel) delete run.feel;
    state.runs.push(run);
    save();
    const what = run.type === 'cross' ? `${run.distKm} км за ${fmtDuration(run.timeSec)}` : `${run.done}/${run.reps}×${run.segM} м на ${fmt1(3600 / run.paceSec)} км/ч`;
    return { result: { distance_km: run.distKm, pace: fmtPace(run.paceSec) }, actions: [`Бег ${run.date}: ${what}, темп ${fmtPace(run.paceSec)}`] };
  },

  get_training() {
    const ws = state.workouts.filter((w) => w.end).sort((a, b) => b.start - a.start).slice(0, 6);
    return {
      result: {
        templates: state.templates.map((t) => ({
          name: t.name, weekdays: daysOf(t).map((i) => WD[i]),
          exercises: t.exercises.map((e) => ({ exercise: exById(e.exId).name, sets: e.sets, reps: e.reps, rest_sec: e.rest, superset_group: e.ss || null })),
        })),
        recent_workouts: ws.map((w) => ({
          date: todayKey(new Date(w.start)), name: w.name,
          exercises: w.exercises.map((e) => ({ exercise: exById(e.exId).name, sets: e.sets.map((s) => `${s.kg}x${s.reps}${s.fail ? ' (отказ)' : ''}`) })),
        })),
        recent_runs: [...state.runs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6)
          .map((r) => ({ date: r.date, type: r.type || 'cross', km: r.distKm, time: fmtDuration(r.timeSec), pace: fmtPace(r.paceSec), speed_kmh: r.speed || undefined, reps: r.reps, reps_done: r.done, segment_m: r.segM, feel: r.feel })),
      },
    };
  },

  create_workout_template({ name, exercises, weekdays }) {
    const existing = state.templates.find((t) => norm(t.name) === norm(name));
    if (!String(name || '').trim()) return { result: { error: 'нужно название шаблона' } };
    if (!existing && !(exercises || []).length) return { result: { error: `шаблона «${name}» нет — передай упражнения или точное название из get_training` } };
    const days = Array.isArray(weekdays) ? WD.map((_, i) => i).filter((i) => weekdays.includes(WD[i])) : null;
    const created = [];
    const list = (exercises || []).filter((it) => String(it.exercise || '').trim()).map((it) => {
      let ex = findExercise(it.exercise);
      if (!ex) {
        ex = { id: 'ux:' + uid(), name: String(it.exercise).trim(), group: MUSCLE_GROUPS.includes(it.muscle_group) ? it.muscle_group : 'Другое', src: 'user' };
        state.exercises[ex.id] = ex;
        created.push(ex.name);
      }
      return { exId: ex.id, sets: Math.min(20, Math.max(1, r0(num(it.sets)) || 3)), reps: String(it.reps || ''), rest: it.rest_sec === 0 ? 0 : r0(num(it.rest_sec)) || 90, note: it.note || '', ss: null, _ssPrev: !!it.superset_with_previous };
    });
    list.forEach((e, i) => {
      if (e._ssPrev && i > 0) { list[i - 1].ss ||= uid(); e.ss = list[i - 1].ss; }
      delete e._ssPrev;
    });
    if (existing) { if (list.length) existing.exercises = list; if (days) existing.days = days; }
    else state.templates.push({ id: uid(), name: String(name).trim(), exercises: list, ...(days ? { days } : {}) });
    save();
    const actions = [`Шаблон «${name}»: ${[list.length ? `${list.length} упр.` : '', days ? days.map((i) => WD[i]).join(', ') || 'без дней недели' : ''].filter(Boolean).join(' · ')}${existing ? ' (обновлён)' : ''}`];
    if (created.length) actions.push(`Новые упражнения: ${created.join(', ')}`);
    return { result: { ok: true, exercises: list.length, new_exercises: created }, actions };
  },

  set_goals({ kcal, protein, fat, carbs }) {
    const p = state.profile, set = {};
    for (const [k, v] of Object.entries({ kcal, p: protein, f: fat, c: carbs })) {
      if (v == null) continue;
      const n = r0(num(v)), [lo, hi] = GOAL_LIMITS[k];
      if (n < lo || n > hi) return { result: { error: `неправдоподобная цель ${k}: ${v} (допустимо ${lo}–${hi})` } };
      set[k] = n;
    }
    Object.assign(p, set);
    save();
    return { result: { ok: true }, actions: [`Цели: ${p.kcal} ккал, Б ${p.p} / Ж ${p.f} / У ${p.c}`] };
  },
};

export function runTool(name, args) {
  const h = HANDLERS[name];
  if (!h) return { result: { error: 'неизвестная функция ' + name } };
  try {
    return h(args || {});
  } catch (e) {
    return { result: { error: e.message } };
  }
}

// ---------- Отмена последнего действия Тренера ----------
// Храним не копию всех данных, а только то, что Тренер изменил: было → стало. Это экономит память
// телефона, а записи, которые вы сделали сами в других местах, отмене не мешают.
const UNDO_KEY = 'wc-coach-undo';
const LISTS = { weights: 'date', runs: 'id', templates: 'id' };
const MAX_RECS = 6;   // чаты отвечают независимо, поэтому помним несколько последних ответов с действиями
let recs = [];        // [{ tag, items: { 'раздел|ключ': { b, a, i } }, mixed }], новые — в конце
let before = null;    // данные перед порцией действий

try {
  const saved = JSON.parse(localStorage.getItem(UNDO_KEY) || '[]');
  recs = (Array.isArray(saved) ? saved : [saved]).filter((r) => r && r.items);   // раньше хранилась одна запись
} catch { recs = []; }
const recOf = (tag) => recs.find((r) => r.tag === tag);
function keepRecs() {
  try {
    if (recs.length) localStorage.setItem(UNDO_KEY, JSON.stringify(recs));
    else localStorage.removeItem(UNDO_KEY);
  } catch { try { localStorage.removeItem(UNDO_KEY); } catch {} }
}

// Все записи одним списком: ключ → { v: запись текстом, i: место }
function flat() {
  const out = new Map();
  for (const [d, list] of Object.entries(state.diary)) list.forEach((e, i) => out.set(`diary|${d}|${e.id}`, { v: JSON.stringify(e), i }));
  for (const k of ['foods', 'exercises', 'profile']) for (const [id, v] of Object.entries(state[k])) out.set(`${k}|${id}`, { v: JSON.stringify(v), i: 0 });
  for (const [k, by] of Object.entries(LISTS)) state[k].forEach((x, i) => out.set(`${k}|${x[by]}`, { v: JSON.stringify(x), i }));
  return out;
}
const split = (key) => { const [k, ...rest] = key.split('|'); return k === 'diary' ? [k, rest.slice(1).join('|'), rest[0]] : [k, rest.join('|')]; };
function now(key) {
  const [k, id, d] = split(key);
  const v = k === 'diary' ? (state.diary[d] || []).find((e) => e.id === id)
    : LISTS[k] ? state[k].find((x) => String(x[LISTS[k]]) === id) : state[k][id];
  return v === undefined ? null : JSON.stringify(v);
}
function put(key, text, i) {
  const [k, id, d] = split(key);
  if (k !== 'diary' && !LISTS[k]) {
    if (text === null) delete state[k][id]; else state[k][id] = JSON.parse(text);
    return;
  }
  const list = k === 'diary' ? (state.diary[d] ||= []) : state[k];
  const at = list.findIndex((x) => String(x[k === 'diary' ? 'id' : LISTS[k]]) === id);
  if (text === null) { if (at >= 0) list.splice(at, 1); }
  else if (at >= 0) list[at] = JSON.parse(text);
  else list.splice(Math.min(i, list.length), 0, JSON.parse(text));
}
// Вес в профиле всегда повторяет последнее взвешивание — сам по себе отмене не мешает
const conflict = (r) => !!r.mixed || Object.entries(r.items).some(([key, x]) => key !== 'profile|weight' && now(key) !== x.a);

// Перед порцией действий и сразу после неё; порций в одном ответе может быть несколько
export function snapshot(tag) {
  const rec = recOf(tag);
  if (!rec) recs = [...recs, { tag, items: {} }].slice(-MAX_RECS);
  else if (conflict(rec)) rec.mixed = true;      // пока Тренер думал, вы поправили то же самое
  before = flat();
}
export function markAfter(tag) {
  const rec = recOf(tag);
  if (!rec || !before) return;
  const after = flat();
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(key), a = after.get(key);
    if ((b && b.v) === (a && a.v)) continue;
    const x = (rec.items[key] ||= { b: b ? b.v : null, i: b ? b.i : 0 });
    x.a = a ? a.v : null;
  }
  before = null;
  keepRecs();
}
export function canUndo(tag) {
  const rec = recOf(tag);
  return !!rec && !conflict(rec);
}
export function undo(tag) {
  if (!canUndo(tag)) return false;
  // по порядку мест: удалённые записи встают туда же, где были
  Object.entries(recOf(tag).items).sort((x, y) => x[1].i - y[1].i).forEach(([key, x]) => put(key, x.b, x.i));
  const last = latestWeight();
  if (last) state.profile.weight = last.kg;
  recs = recs.filter((r) => r.tag !== tag);
  keepRecs();
  saveNow();
  return true;
}

export function systemPrompt(contextText) {
  const now = new Date();
  const wd = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'][now.getDay()];
  return `Ты — персональный тренер и нутрициолог внутри приложения Workout Companion. ${isEn ? 'Отвечай по-английски (always reply in English)' : 'Отвечай по-русски'}, коротко и по делу, списками где уместно.
Сейчас ${todayKey(now)} (${wd}), ${now.toTimeString().slice(0, 5)}.

Ты можешь не только советовать, но и работать с данными приложения через функции:
- Когда пользователь просит записать еду: найди продукт через search_foods и запиши через add_food_entries с food_id. Если в базе нет — оцени КБЖУ на 100 г сам и передай name и *_per100. Граммы не указаны — возьми типичную порцию и скажи об этом. Если названо число штук («2 яйца») — передай pieces, а вес штуки — из piece_g продукта или свой.
- Приёмы пищи: breakfast — завтрак, lunch — обед, dinner — ужин, snack — перекус. Если приём не назван — выбери по времени суток.
- Чтобы переложить записи по приёмам (например, всё записано в завтрак), сначала вызови get_diary, затем update_diary_entries. Учитывай added_at (время добавления) и тип еды. Если неясно — спроси.
- Программу тренировок, которую присылает пользователь, заноси через create_workout_template — по одному шаблону на день. Отдых в секундах, суперсеты через superset_with_previous, дни недели — через weekdays.
- Названия упражнений бери из справочника дословно: ${allExercises().map((e) => e.name).join('; ')}. Если подходящего нет — дай новое название, оно создастся. Не подменяй упражнение похожим.
- Если функция вернула error или errors — исправь и вызови снова или честно скажи, что не записалось.
- Бег — log_run, вес — log_weight, цели — set_goals.
- Не трать лишние шаги: независимые функции вызывай все сразу в одном ответе (например, поиск каждого продукта).
- Никогда не выдумывай entry_id и food_id — бери их из ответов функций.
- После действий кратко перечисли, что сделано (пользователь видит список действий и может их отменить).
Пользователь может прикреплять фото, видео (целиком или раскадровкой) и PDF:
- видео или фото упражнения — разбери технику: положение корпуса и суставов, амплитуда, темп, типичные ошибки, что конкретно исправить и на что смотреть в следующем подходе;
- фото еды — оцени блюда и граммы; если просит записать — запиши через add_food_entries;
- фото этикетки — прочитай КБЖУ на 100 г и, если просит, сохрани через save_food_product;
- PDF (анализы, программы, статьи) — кратко перескажи важное.
Если на кадрах не видно нужного (ракурс, освещение) — скажи, как лучше снять.
Если вопрос про боль или травму — советуй обратиться к врачу.${contextText ? '\n\nКратко о пользователе:\n' + contextText : ''}`;
}
