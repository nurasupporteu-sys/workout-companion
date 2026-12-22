// Хранилище: всё лежит в localStorage на телефоне под одним ключом.
const KEY = 'workout-companion-v1';

const DEFAULTS = () => ({
  v: 1,
  settings: {
    theme: 'system',          // system | light | dark
    bg: 'plain',              // plain | color
    lang: 'ru',               // ru | en
    mealsFolded: {},
    geminiKey: '',
    geminiModel: '',
    shareContext: true,       // передавать Gemini ваши данные
    restBetween: 180,         // отдых между упражнениями по умолчанию (для новых шаблонов и тренировок без шаблона), сек
    weekGoal: 0,              // цель силовых в неделю (0 — по числу шаблонов)
    lastBackup: 0,            // когда последний раз сохраняли резервную копию (ms)
  },
  profile: {
    sex: 'm', age: 25, height: 180, weight: 75, activity: 1.55, goal: 'gain',
    // цели на день; manual = true — пользователь поправил вручную
    kcal: 3400, p: 150, f: 90, c: 490, manual: true,
  },
  foods: {},        // свои продукты: id -> {id,name,kcal,p,f,c,src,barcode,recipe}
  diary: {},        // 'YYYY-MM-DD' -> [{id,meal,foodId,name,g,kcal,p,f,c,approx}]
  weights: [],      // [{date, kg}]
  exercises: {},    // свои упражнения: id -> {id,name,group}
  templates: [],    // шаблоны тренировок
  workouts: [],     // завершённые и текущая тренировки
  activeWorkout: null,
  runs: [],         // [{id,date,timeSec,paceSec,distKm,mode,note}]
  chat: [],         // старый единый чат — переносится в chats при первом открытии тренера
  chats: [],        // [{id, title, ts, msgs:[{role:'user'|'model', text, ts}]}]
  chatId: null,
});

function merge(def, val) {
  if (val === undefined || val === null) return def;
  // def === null (напр. activeWorkout) — берём сохранённое как есть, иначе def[k] упадёт
  if (def === null || Array.isArray(def) || typeof def !== 'object') return val;
  const out = { ...def };
  for (const k of Object.keys(val)) out[k] = merge(def[k], val[k]);
  return out;
}

export const state = (() => {
  try {
    const raw = localStorage.getItem(KEY);
    const st = raw ? merge(DEFAULTS(), JSON.parse(raw)) : DEFAULTS();
    // Переключатель «мои данные» переехал из чата в настройки: один раз включаем его по умолчанию
    if (!st.settings.shareMoved) { st.settings.shareContext = true; st.settings.shareMoved = true; }
    return st;
  } catch (e) {
    // Не смогли прочитать — сохраняем сырые данные отдельно, чтобы их не затёрло пустым состоянием
    try { const raw = localStorage.getItem(KEY); if (raw) localStorage.setItem(KEY + '-broken-' + Date.now(), raw); } catch {}
    console.error('state load failed', e);
    return DEFAULTS();
  }
})();

let timer = null;
export function save() {
  clearTimeout(timer);
  timer = setTimeout(saveNow, 150);
}
// Возвращает, удалось ли записать. Если место кончилось, показываем предупреждение (app.js)
export function saveNow() {
  clearTimeout(timer);
  const text = JSON.stringify(state);
  try {
    localStorage.setItem(KEY, text);
    return true;
  } catch {
    // освобождаем место за счёт данных для отмены действий Тренера: дневник важнее
    try { localStorage.removeItem('wc-coach-undo'); localStorage.setItem(KEY, text); return true; } catch {}
    window.dispatchEvent(new Event('wc-save-failed'));
    return false;
  }
}
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});

// thumbs — превью вложений из IndexedDB ({ 'ts:i': dataURL }); берём только те, что ещё есть в чатах
export function exportData(thumbs = {}) {
  const copy = JSON.parse(JSON.stringify(state));
  copy.settings.geminiKey = ''; // ключ в резервную копию не кладём
  const used = {};
  for (const c of state.chats) for (const m of c.msgs) (m.media || []).forEach((_, i) => { const k = `${m.ts}:${i}`; if (thumbs[k]) used[k] = thumbs[k]; });
  if (Object.keys(used).length) copy.thumbs = used;
  return JSON.stringify(copy, null, 1);
}

// Проверка копии: разделы не того вида — файл повреждён; отдельные испорченные записи пропускаем и считаем
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const nums = (x, ...ks) => ks.every((k) => Number.isFinite(x[k]));
const isKey = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const sets = (e) => isObj(e) && Array.isArray(e.sets) && e.sets.every(isObj);
const GOOD = {
  foods: (f) => isObj(f) && typeof f.name === 'string' && nums(f, 'kcal', 'p', 'f', 'c'),
  exercises: (e) => isObj(e) && typeof e.name === 'string',
  weights: (w) => isObj(w) && isKey(w.date) && nums(w, 'kg'),
  templates: (t) => isObj(t) && typeof t.name === 'string' && Array.isArray(t.exercises) && t.exercises.every(isObj),
  workouts: (w) => isObj(w) && nums(w, 'start') && Array.isArray(w.exercises) && w.exercises.every(sets),
  runs: (r) => isObj(r) && isKey(r.date) && nums(r, 'distKm', 'timeSec', 'paceSec'),
  chat: (m) => isObj(m) && typeof m.text === 'string',
  chats: (c) => isObj(c) && typeof c.id === 'string' && Array.isArray(c.msgs) && c.msgs.every((m) => isObj(m) && typeof m.text === 'string'),
};
const entryOk = (e) => isObj(e) && typeof e.id === 'string' && typeof e.name === 'string' && nums(e, 'g', 'kcal', 'p', 'f', 'c');
function cleanData(data) {
  const broken = () => { throw new Error('Файл копии повреждён — данные на телефоне не изменены'); };
  let skipped = 0;
  const keep = (list, ok) => list.filter((x) => ok(x) || (skipped++, false));
  for (const k of ['settings', 'profile', 'diary', 'foods', 'exercises']) if (data[k] != null && !isObj(data[k])) broken();
  for (const k of ['weights', 'templates', 'workouts', 'runs', 'chat', 'chats']) if (data[k] != null && !Array.isArray(data[k])) broken();
  if (data.profile) for (const k of Object.keys(DEFAULTS().profile)) if (typeof data.profile[k] !== typeof DEFAULTS().profile[k]) delete data.profile[k];
  for (const [d, list] of Object.entries(data.diary || {})) {
    if (!isKey(d) || !Array.isArray(list)) { delete data.diary[d]; skipped++; }
    else data.diary[d] = keep(list, entryOk);
  }
  for (const [k, ok] of Object.entries(GOOD)) {
    if (Array.isArray(data[k])) data[k] = keep(data[k], ok);
    else for (const id of Object.keys(data[k] || {})) if (!ok(data[k][id])) { delete data[k][id]; skipped++; }
  }
  if (data.activeWorkout && !GOOD.workouts(data.activeWorkout)) { data.activeWorkout = null; skipped++; }
  return skipped;
}

// Возвращает { thumbs, skipped }: превью из копии (их нужно положить в IndexedDB) и число пропущенных записей
export function importData(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Файл повреждён или это не резервная копия'); }
  if (!isObj(data) || data.v !== 1) throw new Error('Это не резервная копия Workout Companion');
  const thumbs = Object.fromEntries(Object.entries(data.thumbs || {})
    .filter(([k, v]) => /^\d+:\d+$/.test(k) && /^data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+$/.test(v)));
  delete data.thumbs;
  const skipped = cleanData(data);
  const old = { ...state };
  const fresh = merge(DEFAULTS(), data);
  const put = (next) => { for (const k of Object.keys(state)) delete state[k]; Object.assign(state, next); };
  put(fresh);
  if (!state.settings.geminiKey) state.settings.geminiKey = old.settings.geminiKey;
  if (!saveNow()) { put(old); saveNow(); throw new Error('Не хватило памяти телефона — данные не изменены'); }
  return { thumbs, skipped };
}

// Просим браузер не удалять данные при нехватке места
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
