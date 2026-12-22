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
export function saveNow() {
  clearTimeout(timer);
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    alert('Не удалось сохранить данные: ' + e.message);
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

// Возвращает превью из копии — их нужно положить в IndexedDB (MediaStore.putThumbs)
export function importData(text) {
  const data = JSON.parse(text);
  if (!data || data.v !== 1) throw new Error('Это не резервная копия Workout Companion');
  const thumbs = Object.fromEntries(Object.entries(data.thumbs || {})
    .filter(([k, v]) => /^\d+:\d+$/.test(k) && /^data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+$/.test(v)));
  delete data.thumbs;
  const key = state.settings.geminiKey;
  const fresh = merge(DEFAULTS(), data);
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, fresh);
  if (!state.settings.geminiKey) state.settings.geminiKey = key;
  saveNow();
  return thumbs;
}

// Просим браузер не удалять данные при нехватке места
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
