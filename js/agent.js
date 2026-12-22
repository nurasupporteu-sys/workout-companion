// Инструменты, которыми Тренер (Gemini) может пользоваться в приложении:
// читать дневник, записывать еду, раскладывать её по приёмам пищи, записывать бег и вес,
// создавать шаблоны тренировок из программы, менять цели.
import { state, save, saveNow } from './store.js';
import { isEn } from './i18n.js';
import { MEALS, addEntryOn, foodById, searchFoods, saveFood, dayTotals } from './nutrition.js';
import { setWeight } from './more.js';
import { allExercises, exById } from './strength.js';
import { MUSCLE_GROUPS } from './exercises.js';
import { uid, todayKey, num, r0, r1, fmt1, parseDuration, parsePace, fmtDuration, fmtPace } from './util.js';

const MEAL_KEYS = MEALS.map((m) => m[0]);
const mealName = (k) => (MEALS.find((m) => m[0] === k) || [, k])[1];
const S = (description, extra = {}) => ({ type: 'STRING', description, ...extra });
const N = (description) => ({ type: 'NUMBER', description });
const DATE = S('Дата в формате YYYY-MM-DD. Если не указана — сегодня.');
const MEAL = S('Приём пищи', { enum: MEAL_KEYS });

export const TOOLS = [
  {
    name: 'get_diary',
    description: 'Дневник питания за день: записи (id, приём пищи, продукт, граммы, КБЖУ, время добавления), итоги и цели.',
    parameters: { type: 'OBJECT', properties: { date: DATE } },
  },
  {
    name: 'search_foods',
    description: 'Поиск продукта в базе приложения (встроенная база + продукты пользователя). Возвращает food_id и КБЖУ на 100 г.',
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
              grams: N('Сколько граммов съедено'),
              kcal_per100: N('Ккал на 100 г, если нет food_id'),
              protein_per100: N('Белки на 100 г'),
              fat_per100: N('Жиры на 100 г'),
              carbs_per100: N('Углеводы на 100 г'),
            },
            required: ['meal', 'grams'],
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
            properties: { entry_id: S('id записи'), meal: MEAL, grams: N('Новые граммы'), new_date: S('Новая дата YYYY-MM-DD') },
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
      properties: { name: S('Название'), kcal: N('Ккал на 100 г'), protein: N('Белки на 100 г'), fat: N('Жиры на 100 г'), carbs: N('Углеводы на 100 г') },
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
    description: 'Создать шаблон тренировки (день программы). Упражнения подбираются по названию из справочника, новых — создаются. Если шаблон с таким названием есть — он заменяется.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: S('Название, напр. "День 1 — Верх"'),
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
      required: ['name', 'exercises'],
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

const validDate = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : todayKey());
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
          entry_id: e.id, meal: e.meal, name: e.name, grams: r1(e.g), kcal: r0(e.kcal),
          protein: r1(e.p), fat: r1(e.f), carbs: r1(e.c), added_at: hhmm(e.t), approximate: !!e.approx,
        })),
      },
    };
  },

  search_foods({ query }) {
    return { result: { foods: searchFoods(query || '').slice(0, 8).map((f) => ({ food_id: f.id, name: f.name, per100g: per100(f), own: f.src !== 'base' })) } };
  },

  add_food_entries({ date, entries }) {
    const d = validDate(date), actions = [], added = [];
    for (const it of entries || []) {
      const g = num(it.grams);
      const meal = MEAL_KEYS.includes(it.meal) ? it.meal : 'snack';
      if (g <= 0) continue;
      let food = it.food_id ? foodById(it.food_id) : null, approx = false;
      if (!food) {
        if (!it.name || it.kcal_per100 == null) continue;
        food = { id: 'ai', name: it.name, kcal: num(it.kcal_per100), p: num(it.protein_per100), f: num(it.fat_per100), c: num(it.carbs_per100) };
        approx = true;
      }
      const e = addEntryOn(d, meal, food, g, approx ? { approx: true } : {});
      added.push({ entry_id: e.id, name: e.name, grams: g, kcal: r0(e.kcal) });
      actions.push(`${mealName(meal)}: ${e.name}, ${r0(g)} г — ${r0(e.kcal)} ккал${approx ? ' (≈)' : ''}`);
    }
    return { result: { added, day_totals_kcal: r0(dayTotals(d).kcal) }, actions };
  },

  update_diary_entries({ date, changes }) {
    const d = validDate(date), actions = [], errors = [];
    for (const ch of changes || []) {
      const list = state.diary[d] || [];
      const e = list.find((x) => x.id === ch.entry_id);
      if (!e) { errors.push(`нет записи ${ch.entry_id}`); continue; }
      const parts = [];
      if (ch.meal && MEAL_KEYS.includes(ch.meal) && ch.meal !== e.meal) { parts.push(`→ ${mealName(ch.meal)}`); e.meal = ch.meal; }
      if (ch.grams && num(ch.grams) > 0 && num(ch.grams) !== e.g) {
        const g = num(ch.grams);
        if (e.g > 0) {
          const k = g / e.g;
          e.kcal *= k; e.p *= k; e.f *= k; e.c *= k;
        }
        e.g = g;
        parts.push(`${r0(e.g)} г`);
      }
      if (ch.new_date && /^\d{4}-\d{2}-\d{2}$/.test(ch.new_date) && ch.new_date !== d) {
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

  save_food_product({ name, kcal, protein, fat, carbs }) {
    const existing = Object.values(state.foods).find((f) => norm(f.name) === norm(name));
    const f = saveFood({ id: existing && existing.id, name, kcal, p: protein, f: fat, c: carbs, src: 'user' });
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
      if (!(n > 0 && p > 0)) return { result: { error: 'для интервалов нужны скорость (или темп) и число отрезков' } };
      const dist = (done * seg) / 1000;
      run = { id: uid(), date: validDate(date), type: t0, place: 'tm', speed: speed > 0 ? r1(speed) : r1(3600 / p), reps: n, done, segM: seg, restSec: Math.round(num(rest_sec)) || 120, paceSec: p, distKm: Math.round(dist * 100) / 100, timeSec: Math.round(dist * p), feel: fv, note: note || '' };
    } else {
      const t = parseDuration(time);
      let p = speed > 0 ? 3600 / speed : pace ? parsePace(pace) : 0, dist = num(distance_km);
      if (t <= 0 || (!p && !dist)) return { result: { error: 'нужно время и скорость, темп или дистанция' } };
      if (p) dist = t / p; else p = t / dist;
      run = { id: uid(), date: validDate(date), type: 'cross', place: speed > 0 ? 'tm' : 'out', ...(speed > 0 ? { speed: r1(speed) } : {}), timeSec: t, paceSec: p, distKm: Math.round(dist * 100) / 100, feel: fv, note: note || '' };
    }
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
          name: t.name,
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

  create_workout_template({ name, exercises }) {
    const created = [];
    const list = (exercises || []).filter((it) => String(it.exercise || '').trim()).map((it) => {
      let ex = allExercises().find((e) => norm(e.name) === norm(it.exercise)) ||
        allExercises().find((e) => norm(e.name).includes(norm(it.exercise)) || norm(it.exercise).includes(norm(e.name)));
      if (!ex) {
        ex = { id: 'ux:' + uid(), name: String(it.exercise).trim(), group: MUSCLE_GROUPS.includes(it.muscle_group) ? it.muscle_group : 'Другое', src: 'user' };
        state.exercises[ex.id] = ex;
        created.push(ex.name);
      }
      return { exId: ex.id, sets: Math.max(1, r0(num(it.sets)) || 3), reps: String(it.reps || ''), rest: it.rest_sec === 0 ? 0 : r0(num(it.rest_sec)) || 90, note: it.note || '', ss: null, _ssPrev: !!it.superset_with_previous };
    });
    list.forEach((e, i) => {
      if (e._ssPrev && i > 0) { list[i - 1].ss ||= uid(); e.ss = list[i - 1].ss; }
      delete e._ssPrev;
    });
    const existing = state.templates.find((t) => norm(t.name) === norm(name));
    if (existing) existing.exercises = list;
    else state.templates.push({ id: uid(), name: String(name).trim(), exercises: list });
    save();
    const actions = [`Шаблон «${name}»: ${list.length} упр.${existing ? ' (обновлён)' : ''}`];
    if (created.length) actions.push(`Новые упражнения: ${created.join(', ')}`);
    return { result: { ok: true, exercises: list.length, new_exercises: created }, actions };
  },

  set_goals({ kcal, protein, fat, carbs }) {
    const p = state.profile;
    if (kcal) p.kcal = r0(num(kcal));
    if (protein) p.p = r0(num(protein));
    if (fat) p.f = r0(num(fat));
    if (carbs) p.c = r0(num(carbs));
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
const UNDO_KEY = 'wc-coach-undo';
const SLICES = ['diary', 'foods', 'weights', 'runs', 'templates', 'exercises', 'profile'];

export function snapshot(tag) {
  const snap = {};
  for (const k of SLICES) snap[k] = state[k];
  try { localStorage.setItem(UNDO_KEY, JSON.stringify({ tag, snap })); } catch {}
}
const current = () => JSON.stringify(SLICES.map((k) => state[k]));
const changedByHand = (data) => !!data.mixed || (!!data.after && data.after !== current());
function updateUndo(tag, fn) {
  try {
    const data = JSON.parse(localStorage.getItem(UNDO_KEY) || 'null');
    if (data && data.tag === tag) { fn(data); localStorage.setItem(UNDO_KEY, JSON.stringify(data)); }
  } catch {
    // не хватило места: без отметки отмена стёрла бы и ваши записи — лучше остаться без неё
    localStorage.removeItem(UNDO_KEY);
  }
}
// Запоминаем состояние сразу после каждой порции действий Тренера: если потом данные менялись
// вручную, отмена откажется, чтобы не стереть ваши изменения
export const markAfter = (tag) => updateUndo(tag, (data) => { data.after = current(); });
// Перед следующей порцией: пока Тренер думал, вы могли что-то записать сами
export const checkManual = (tag) => updateUndo(tag, (data) => { if (changedByHand(data)) data.mixed = true; });
export function canUndo(tag) {
  try {
    const data = JSON.parse(localStorage.getItem(UNDO_KEY) || 'null');
    return !!data && data.tag === tag && !data.mixed;
  } catch { return false; }
}
export function undo(tag) {
  let data;
  try { data = JSON.parse(localStorage.getItem(UNDO_KEY) || 'null'); } catch { return false; }
  if (!data || data.tag !== tag) return false;
  if (changedByHand(data)) return false;
  for (const k of SLICES) state[k] = data.snap[k];
  localStorage.removeItem(UNDO_KEY);
  saveNow();
  return true;
}

export function systemPrompt(contextText) {
  const now = new Date();
  const wd = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'][now.getDay()];
  return `Ты — персональный тренер и нутрициолог внутри приложения Workout Companion. ${isEn ? 'Отвечай по-английски (always reply in English)' : 'Отвечай по-русски'}, коротко и по делу, списками где уместно.
Сейчас ${todayKey(now)} (${wd}), ${now.toTimeString().slice(0, 5)}.

Ты можешь не только советовать, но и работать с данными приложения через функции:
- Когда пользователь просит записать еду: найди продукт через search_foods и запиши через add_food_entries с food_id. Если в базе нет — оцени КБЖУ на 100 г сам и передай name и *_per100. Граммы не указаны — возьми типичную порцию и скажи об этом.
- Приёмы пищи: breakfast — завтрак, lunch — обед, dinner — ужин, snack — перекус. Если приём не назван — выбери по времени суток.
- Чтобы переложить записи по приёмам (например, всё записано в завтрак), сначала вызови get_diary, затем update_diary_entries. Учитывай added_at (время добавления) и тип еды. Если неясно — спроси.
- Программу тренировок, которую присылает пользователь, заноси через create_workout_template — по одному шаблону на день. Отдых в секундах, суперсеты через superset_with_previous.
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
