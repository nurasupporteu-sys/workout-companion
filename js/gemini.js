// Работа с Gemini API напрямую с телефона. Ключ хранится только в localStorage.
import { state, save } from './store.js';
import { isEn } from './i18n.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const FALLBACK_MODEL = 'gemini-flash-latest';

export function hasKey() {
  return !!state.settings.geminiKey;
}

// Пауза между повторами; «Остановить» прерывает её сразу
const sleep = (ms, signal) => new Promise((r) => {
  const t = setTimeout(r, ms);
  signal && signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
});
const checkStop = (signal) => { if (signal && signal.aborted) throw Object.assign(new Error('Ответ остановлен'), { stopped: true }); };
const WAIT = [1500, 4000, 8000];

function apiError(res, data) {
  const msg = data?.error?.message || res.statusText || '';
  if (res.status === 400 && /API key/i.test(msg)) return new Error('Ключ Gemini не подходит. Проверьте его в настройках.');
  const daily = res.status === 429 && /per ?day|daily|PerDay/i.test(msg);
  const transient = res.status >= 500 || (res.status === 429 && !daily);
  let text = 'Gemini: ' + msg;
  if (daily) text = 'Дневной лимит бесплатного Gemini исчерпан — завтра снова заработает (или выберите другую модель в настройках).';
  else if (res.status === 429) text = 'Слишком много запросов к Gemini подряд — подождите минуту.';
  else if (res.status === 503) text = 'Gemini сейчас перегружен — попробуйте через минуту.';
  else if (res.status >= 500) text = `Сбой на стороне Gemini (${res.status}) — попробуйте ещё раз.`;
  const hint = +((msg.match(/retry in ([\d.]+)s/i) || [])[1] || 0) * 1000;
  return Object.assign(new Error(text), { status: res.status, transient, hint });
}

// Запрос к Gemini с повторами: перегрузка (5xx), лимит в минуту (429), обрыв связи и зависание
// — частые временные сбои, после короткой паузы запрос обычно проходит.
async function call(path, body, retries = 3) {
  const key = state.settings.geminiKey;
  if (!key) throw new Error('Добавьте ключ Gemini API в разделе «Ещё» → «Настройки»');
  for (let attempt = 0; ; attempt++) {
    let res;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 90000);
    try {
      res = await fetch(BASE + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (attempt < retries) { await sleep(WAIT[attempt] || WAIT[WAIT.length - 1]); await awake(); continue; }
      throw Object.assign(new Error(e && e.name === 'AbortError' ? 'Gemini долго не отвечает, попробуйте ещё раз' : 'Нет связи с Gemini — проверьте интернет'), { transient: true });
    }
    clearTimeout(timer);
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    const err = apiError(res, data);
    if (err.transient && attempt < retries) {
      await sleep(Math.min(err.hint || WAIT[attempt] || WAIT[WAIT.length - 1], 20000));
      await awake();
      continue;
    }
    throw err;
  }
}

// Пока приложение свёрнуто или телефон заблокирован, повторять запрос бесполезно — ждём возвращения
function awake(signal) {
  if (!document.hidden || (signal && signal.aborted)) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (document.hidden && !(signal && signal.aborted)) return;
      document.removeEventListener('visibilitychange', check);
      resolve();
    };
    document.addEventListener('visibilitychange', check);
    signal && signal.addEventListener('abort', check, { once: true });
  });
}

// Потоковый запрос (SSE): текст приходит по частям и сразу отображается в чате.
// Оборвался посреди ответа — спрашиваем заново: функции приложения выполняются только после
// полного ответа, поэтому повтор ничего не запишет дважды.
async function callStream(path, body, onText, signal, retries = 3) {
  const key = state.settings.geminiKey;
  if (!key) throw new Error('Добавьте ключ Gemini API в разделе «Ещё» → «Настройки»');
  let cuts = 0;
  for (let attempt = 0; ; attempt++) {
    checkStop(signal);
    let res;
    const ctl = new AbortController();
    const halt = () => ctl.abort();
    signal && signal.addEventListener('abort', halt, { once: true });
    let timer = setTimeout(() => ctl.abort(), 90000);
    const bump = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), 90000); };
    try {
      res = await fetch(BASE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      checkStop(signal);
      if (attempt < retries) { await sleep(WAIT[attempt] || WAIT[WAIT.length - 1], signal); await awake(signal); continue; }
      throw Object.assign(new Error(e && e.name === 'AbortError' ? 'Gemini долго не отвечает, попробуйте ещё раз' : 'Нет связи с Gemini — проверьте интернет'), { transient: true });
    }
    if (!res.ok) {
      clearTimeout(timer);
      const data = await res.json().catch(() => ({}));
      const err = apiError(res, data);
      if (err.transient && attempt < retries) {
        await sleep(Math.min(err.hint || WAIT[attempt] || WAIT[WAIT.length - 1], 20000), signal);
        await awake(signal);
        continue;
      }
      throw err;
    }
    if (!res.body || !res.body.getReader) {
      clearTimeout(timer);
      const data = await res.json().catch(() => ({}));
      const content = data?.candidates?.[0]?.content;
      const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || '';
      return { content, reason, blocked: !!data?.promptFeedback?.blockReason };
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder('utf-8');
    let buf = '', visible = '', reason = '', blocked = false;
    const parts = [];
    const feed = (chunk) => {
      if (chunk?.promptFeedback?.blockReason) { reason = chunk.promptFeedback.blockReason; blocked = true; }
      const cand = chunk?.candidates?.[0];
      if (cand?.finishReason) reason = cand.finishReason;
      for (const p of cand?.content?.parts || []) {
        const last = parts[parts.length - 1];
        if (p.text !== undefined && !p.functionCall && !p.thoughtSignature && last && last.text !== undefined && !last.functionCall && !last.thoughtSignature && !!last.thought === !!p.thought) {
          last.text += p.text;
        } else {
          parts.push({ ...p });
        }
        if (p.text && !p.thought) { visible += p.text; onText(visible); }
      }
    };
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bump();
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try { feed(JSON.parse(payload)); } catch {}
        }
      }
      if (buf.trim().startsWith('data:')) {
        try { feed(JSON.parse(buf.trim().slice(5).trim())); } catch {}
      }
      // Последняя часть всегда приходит с finishReason: без неё ответ обрезан на полуслове
      const cut = parts.length > 0 && !reason;
      // недополученный вызов функций не выполняем никогда, а оборванный текст после двух повторов отдаём с пометкой
      if (cut && ((cuts < 2 && attempt < retries) || parts.some((p) => p.functionCall))) { cuts++; throw new Error('stream cut'); }
      clearTimeout(timer);
      return { content: parts.length ? { role: 'model', parts } : null, reason, blocked, cut: cut || reason === 'MAX_TOKENS' };
    } catch (e) {
      clearTimeout(timer);
      checkStop(signal);
      if (attempt < retries) { onText(''); await sleep(WAIT[attempt] || WAIT[WAIT.length - 1], signal); await awake(signal); continue; }
      throw Object.assign(new Error(e && e.name === 'AbortError' ? 'Gemini долго не отвечает, попробуйте ещё раз' : 'Нет связи с Gemini — проверьте интернет'), { transient: true });
    }
  }
}

// Модель пропала (Google отключает старые версии — 404 «not found / no longer available»):
// берём свежий список моделей, выбираем новую flash и запоминаем её. Перегружена — пробуем запасные.
const gone = (e) => e.status === 404 || (e.status === 400 && /not (be )?found|no longer|not supported|deprecated/i.test(e.message));
const SPARE = ['gemini-flash-latest'];
// Короткие служебные запросы (название чата, расшифровка голоса) — с низким уровнем размышлений.
// Ответы Тренера идут с обычным: на низком они заметно слабее. Модели без этой настройки спрашиваем без неё.
const noThinking = new Set();
async function quickly(m, body, send) {
  if (noThinking.has(m)) return send(body);
  try {
    return await send({ ...body, generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel: 'low' } } });
  } catch (e) {
    if (e.status !== 400 || !/think/i.test(e.message)) throw e;
    noThinking.add(m);
    return send(body);
  }
}

async function withModel(fn) {
  const m = await model();
  try {
    return await fn(m);
  } catch (e) {
    if (!(e.transient || gone(e))) throw e;
    const tried = new Set([m]);
    if (gone(e)) {
      let fresh = '';
      try { fresh = pickDefaultModel((await listModels()).filter((x) => x.id !== m)); } catch { /* список недоступен — идём к запасным */ }
      if (fresh && !tried.has(fresh)) {
        tried.add(fresh);
        try {
          const r = await fn(fresh);
          state.settings.geminiModel = fresh; save();   // новая модель работает — дальше сразу она
          return r;
        } catch (e2) { if (!(e2.transient || gone(e2))) throw e2; }
      }
    }
    for (const alt of SPARE.filter((x) => !tried.has(x))) {
      try { return await fn(alt); } catch (e2) { if (!(e2.transient || gone(e2))) throw e2; }
    }
    throw e;
  }
}

// Список моделей, которые умеют generateContent, — для выбора в настройках
export async function listModels() {
  const out = [];
  let token = '';
  do {
    const data = await call('/models?pageSize=100' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    for (const m of data.models || []) {
      if ((m.supportedGenerationMethods || []).includes('generateContent')) {
        out.push({ id: m.name.replace(/^models\//, ''), label: m.displayName || m.name });
      }
    }
    token = data.nextPageToken;
  } while (token);
  return out;
}

// Выбираем самую новую стабильную «flash»-модель: быстрая и дешёвая, умеет фото
export function pickDefaultModel(models) {
  const ok = models.filter((m) => /^gemini-[\d.]+-flash$/.test(m.id) ||
    /^gemini-[\d.]+-flash-\d{3}$/.test(m.id));
  const ver = (id) => parseFloat(id.match(/gemini-([\d.]+)/)[1]);
  ok.sort((a, b) => ver(b.id) - ver(a.id));
  if (ok[0]) return ok[0].id;
  const any = models.find((m) => /flash/.test(m.id) && !/(lite|image|tts|live|audio|thinking)/.test(m.id));
  return any ? any.id : FALLBACK_MODEL;
}

async function model() {
  if (state.settings.geminiModel) return state.settings.geminiModel;
  try {
    const m = pickDefaultModel(await listModels());
    state.settings.geminiModel = m;
    save();
    return m;
  } catch {
    return FALLBACK_MODEL;
  }
}

function textOf(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const t = parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
  if (!t) {
    const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason;
    throw new Error('Gemini не дал ответа' + (reason ? ` (${reason})` : ''));
  }
  return t;
}

// Сырой запрос с инструментами (function calling), текст приходит по мере генерации.
// Возвращает { content, cut }: cut — ответ оборвался на полуслове
export async function generateWithTools({ system, contents, tools, temperature, onText, signal }) {
  const body = {
    contents,
    tools: [{ functionDeclarations: tools }],
    toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
    generationConfig: temperature !== undefined ? { temperature } : {},
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  // Иногда модель возвращает пустой ответ или «сломанный» вызов инструмента — тогда спрашиваем ещё раз
  let reason = '';
  for (let i = 0; i < 2; i++) {
    const r = await withModel((m) => callStream(`/models/${m}:streamGenerateContent?alt=sse`, body, onText, signal));
    if (r.content && r.content.parts && r.content.parts.length) return r;
    reason = r.reason;
    if (r.blocked || reason === 'SAFETY') break;
  }
  throw new Error('Gemini не дал ответа' + (reason ? ` (${reason})` : '') + ' — попробуйте переформулировать');
}

export async function generate({ system, contents, json = false, temperature, quick = false }) {
  const body = { contents };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  body.generationConfig = {};
  if (json) body.generationConfig.responseMimeType = 'application/json';
  if (temperature !== undefined) body.generationConfig.temperature = temperature;
  const send = (m) => (b) => call(`/models/${m}:generateContent`, b);
  const data = await withModel((m) => (quick ? quickly(m, body, send(m)) : send(m)(body)));
  const text = textOf(data);
  if (!json) return text;
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '').trim());
  } catch {
    throw new Error('Gemini вернул ответ в неожиданном формате, попробуйте ещё раз');
  }
}

// Голосовое сообщение -> текст (запасной путь, когда распознавание речи в iOS недоступно)
export async function transcribe(b64, mime = 'audio/wav') {
  const t = await generate({
    temperature: 0, quick: true,
    system: 'Ты дословно расшифровываешь голосовые сообщения. Язык — тот, на котором говорят (обычно русский, украинский или английский). Отвечай только текстом сказанного, без пояснений и кавычек. Если речи нет — ответь пустой строкой.',
    contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mime, data: b64 } }, { text: 'Расшифруй.' }] }],
  }).catch((e) => { if (/не дал ответа/.test(e.message)) return ''; throw e; });
  return t.trim();
}

const image = (b64) => ({ inline_data: { mime_type: 'image/jpeg', data: b64 } });

// 1) Фото этикетки -> КБЖУ на 100 г
export async function readLabel(b64) {
  const r = await generate({
    json: true,
    temperature: 0,
    system: 'Ты распознаёшь таблицы пищевой ценности на упаковках продуктов (чешский, украинский, английский, немецкий, польский языки). Отвечай только JSON.',
    contents: [{
      role: 'user',
      parts: [image(b64), { text: `Найди на фото пищевую ценность и верни JSON:
{"name": "название продукта и бренд, если видно, на языке упаковки", "per100": {"kcal": число, "p": белки г, "f": жиры г, "c": углеводы г} или null, "perServing": {"g": масса порции в граммах, "kcal":…, "p":…, "f":…, "c":…} или null, "found": true/false}
Правила: калории бери в ккал (kcal), не в кДж; если указаны только кДж — раздели на 4.184. Белки = bílkoviny/білки/protein, жиры = tuky/жири/fat, углеводы = sacharidy/вуглеводи/carbohydrate (общие, не «из них сахара»). Числа с запятой переведи в точку. Если таблицы на фото нет, found=false.` }],
    }],
  });
  if (!r || r.found === false) throw new Error('Не удалось найти таблицу КБЖУ на фото. Попробуйте снять ближе и ровнее.');
  let per100 = r.per100;
  if (!per100 && r.perServing && r.perServing.g) {
    const k = 100 / r.perServing.g;
    per100 = { kcal: r.perServing.kcal * k, p: r.perServing.p * k, f: r.perServing.f * k, c: r.perServing.c * k };
  }
  if (!per100) throw new Error('Не удалось прочитать цифры КБЖУ');
  return { name: r.name || '', ...per100, servingG: r.perServing?.g || null };
}

const ESTIMATE_JSON = `Верни JSON: {"items":[{"name":"${isEn ? 'name in English' : 'название по-русски'}","g": общая масса в граммах,"n": сколько штук или null,"kcal": ккал на всю массу,"p": белки г на всю массу,"f": жиры г,"c": углеводы г}]}. Если масса не указана — оцени типичную порцию. n заполняй, только если еду естественно считать штуками или кусками (яйца, булочки, котлеты, фрукты, куски хлеба); g при этом — масса всех штук вместе. Для супов, каш, напитков, салатов n = null.`;

// 2) Описание еды текстом -> список позиций (приблизительно)
export async function estimateText(text) {
  const r = await generate({
    json: true,
    temperature: 0.2,
    system: 'Ты диетолог-нутрициолог. Оцениваешь КБЖУ блюд по описанию, учитывая типичные рецепты Украины и Чехии. Отвечай только JSON.',
    contents: [{ role: 'user', parts: [{ text: `Что съедено: «${text}». ${ESTIMATE_JSON}` }] }],
  });
  return r.items || [];
}

// 3) Фото готовой еды -> список позиций (очень приблизительно)
export async function estimatePhoto(b64, hint) {
  const r = await generate({
    json: true,
    temperature: 0.2,
    system: 'Ты диетолог-нутрициолог. Оцениваешь по фото, что на тарелке, массу и КБЖУ. Отвечай только JSON.',
    contents: [{ role: 'user', parts: [image(b64), { text: `${hint ? 'Подсказка: ' + hint + '. ' : ''}Определи блюда на фото. ${ESTIMATE_JSON}` }] }],
  });
  return r.items || [];
}
