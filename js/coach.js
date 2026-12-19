// Вкладка «Тренер»: чат с Gemini о технике и питании.
import { state, save } from './store.js';
import { icon } from './icons.js';
import * as G from './gemini.js';
import * as Agent from './agent.js';
import { dayTotals } from './nutrition.js';
import * as Strength from './strength.js';
import * as Running from './running.js';
import * as Media from './media.js';
import * as MediaStore from './mediastore.js';
import { esc, todayKey, r0, toast, confirmSheet, sheet } from './util.js';

let root = null;
let busy = false;
let pending = [];            // вложения к следующему сообщению: { kind, label, thumb, parts } или { loading: true }
const mediaParts = new Map(); // ts сообщения -> части с файлами (только в памяти, до перезапуска)

// Мини-markdown: **жирный**, списки, заголовки, переносы строк
function md(text) {
  const lines = esc(text).split('\n');
  let html = '', inList = false;
  for (let line of lines) {
    line = line.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>');
    const li = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (li) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${li[1]}</li>`;
      continue;
    }
    if (inList) { html += '</ul>'; inList = false; }
    const h = line.match(/^#{1,4}\s+(.*)/);
    html += h ? `<p><b>${h[1]}</b></p>` : line.trim() ? `<p>${line}</p>` : '';
  }
  return html + (inList ? '</ul>' : '');
}

function contextText() {
  const p = state.profile;
  const t = dayTotals(todayKey());
  const lastW = state.weights[state.weights.length - 1];
  return [
    `Цель: ${p.goal === 'gain' ? 'набор массы' : p.goal === 'loss' ? 'похудение' : 'поддержание'}. Пол ${p.sex === 'm' ? 'м' : 'ж'}, ${p.age} лет, рост ${p.height} см, вес ${lastW ? lastW.kg : p.weight} кг.`,
    `Норма: ${p.kcal} ккал, Б ${p.p} / Ж ${p.f} / У ${p.c} г.`,
    `Сегодня съедено: ${r0(t.kcal)} ккал, Б ${r0(t.p)} / Ж ${r0(t.f)} / У ${r0(t.c)}.`,
    'Последние силовые:\n' + (Strength.contextSummary() || 'нет'),
    'Последние пробежки:\n' + (Running.contextSummary() || 'нет'),
  ].join('\n');
}

export function render(el) {
  root = el || root;
  const msgs = state.chat;
  root.innerHTML = `
    <header class="top coach-top island-hdr">
      <span class="coach-ava${G.hasKey() ? ' live' : ''}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></svg></span>
      <div class="grow coach-title"><h1>Тренер</h1><small>${!G.hasKey() ? 'нужен ключ Gemini' : busy ? 'печатает…' : 'Gemini · на связи'}</small></div>
      ${msgs.length ? `<button class="icon-btn sm" data-clear aria-label="Очистить чат">${icon('trash')}</button>` : ''}
    </header>
    ${!G.hasKey() ? `<section class="card"><p>Чтобы задавать вопросы, добавьте бесплатный ключ Gemini API: <b>Ещё → Настройки</b>. Там же инструкция, где его взять.</p></section>` : ''}
    <div class="chat" data-chat>
      ${msgs.length ? '' : `<div class="chat-empty">
        <p class="muted">Спросите про технику, программу или питание. Например:</p>
        ${['Как правильно делать румынскую тягу?', 'Чем добрать 150 г белка за день?', 'Почему не растёт жим лёжа?'].map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
      </div>`}
      ${msgs.map((m) => `<div class="msg ${m.role}">${mediaHtml(m)}${m.role === 'user' ? esc(m.text).replace(/\n/g, '<br>') : md(m.text)}${actionsHtml(m)}</div>`).join('')}
      ${busy ? '<div class="msg model typing"><span></span><span></span><span></span></div>' : ''}
    </div>
    <div class="composer">
      <div class="attach-row" data-attach-row></div>
      <button class="attach" data-attach aria-label="Прикрепить фото, видео или PDF">+</button>
      <textarea data-input rows="1" placeholder="Вопрос тренеру…"></textarea>
      <button class="send" data-send aria-label="Отправить" ${busy ? 'disabled' : ''}>${icon('up')}</button>
    </div>`;
  const input = root.querySelector('[data-input]');
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; };
  input.addEventListener('input', grow);
  root.querySelector('[data-send]').addEventListener('click', () => send(input.value));
  root.querySelector('[data-attach]').addEventListener('click', attach);
  drawPending();
  root.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => view(b.dataset.view)));
  root.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => send(b.dataset.q)));
  root.querySelectorAll('[data-undo]').forEach((b) => b.addEventListener('click', async () => {
    const m = state.chat.find((x) => String(x.ts) === b.dataset.undo);
    if (!m || !(await confirmSheet('Отменить все изменения из этого ответа?', 'Отменить изменения'))) return;
    if (Agent.undo(m.ts)) { m.undone = true; save(); toast('Изменения отменены'); }
    else toast('Отменить нельзя: после этого данные менялись вручную', 3500);
    render();
  }));
  const clr = root.querySelector('[data-clear]');
  clr && clr.addEventListener('click', async () => {
    if (await confirmSheet('Очистить историю чата? Прикреплённые файлы тоже удалятся.', 'Очистить')) { state.chat = []; save(); MediaStore.clear().catch(() => {}); render(); }
  });
  requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
}

function mediaHtml(m) {
  if (!m.media || !m.media.length) return '';
  return `<div class="msg-media">${m.media.map((a, i) => `<button class="thumb ${a.kind}${a.thumb ? '' : ' file'}" data-view="${m.ts}:${i}" aria-label="Открыть ${esc(a.label)}">${a.thumb
    ? `<img src="${a.thumb}" alt="">`
    : `${icon('doc')}<small>${esc(a.label)}</small>`}</button>`).join('')}</div>`;
}

// Просмотр вложения: фото, видео или PDF из IndexedDB
async function view(key) {
  let rec = null, err = '';
  try { rec = await MediaStore.get(key); } catch (e) { err = e && e.message; }
  if (!rec) {
    const [ts, i] = key.split(':');
    const item = state.chat.find((m) => String(m.ts) === ts)?.media?.[+i];
    return toast(err ? 'Не удалось открыть хранилище: ' + err
      : item && item.saved ? 'Файл пропал из памяти приложения — пришлите его заново'
      : 'Это вложение отправлено до обновления — сам файл тогда не сохранялся', 4000);
  }
  const blob = rec.data ? new Blob([rec.data], { type: rec.type || '' }) : rec.blob;
  const url = URL.createObjectURL(blob);
  const t = rec.type || blob.type || '';
  const body = t.startsWith('image/') ? `<img class="viewer-img" src="${url}" alt="">`
    : t.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(rec.name || '') ? `<video class="viewer-video" src="${url}" controls playsinline autoplay></video>`
    : `<iframe class="viewer-pdf" src="${url}" title="PDF"></iframe>
       <a class="btn ghost block" href="${url}" target="_blank" rel="noopener">Открыть ${esc(rec.name || 'PDF')} целиком</a>`;
  sheet(`<h2 class="viewer-title">${esc(rec.name || 'Вложение')}</h2>${body}`, { tall: true, onClose: () => setTimeout(() => URL.revokeObjectURL(url), 1000) });
}

function drawPending() {
  const row = root && root.querySelector('[data-attach-row]');
  if (!row) return;
  row.innerHTML = pending.map((a, i) => a.loading
    ? '<span class="thumb loading"><span class="spinner"></span></span>'
    : `<span class="thumb ${a.kind}">${a.thumb ? `<img src="${a.thumb}" alt="">` : icon('doc')}<button data-rm="${i}" aria-label="Убрать">${icon('close')}</button></span>`).join('');
  row.classList.toggle('show', pending.length > 0);
  row.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { pending.splice(+b.dataset.rm, 1); drawPending(); }));
}

async function attach() {
  const files = await Media.pickFiles();
  for (const f of files.slice(0, 6 - pending.length)) {
    const slot = { loading: true };
    pending.push(slot); drawPending();
    try {
      const prepared = await Media.prepare(f);
      // байты читаем сразу, пока iOS держит выбранный файл доступным
      const data = await f.arrayBuffer();
      Object.assign(slot, prepared, { loading: false, file: { data, name: f.name, type: f.type } });
    } catch (e) {
      pending.splice(pending.indexOf(slot), 1);
      toast(e.message, 4000);
    }
    drawPending();
  }
}

function actionsHtml(m) {
  if (!m.actions || !m.actions.length) return '';
  const last = state.chat.filter((x) => x.actions && x.actions.length).pop() === m;
  return `<div class="actions">${m.actions.map((a) => `<div>${esc(a)}</div>`).join('')}
    ${m.undone ? '<p class="undone">Изменения отменены</p>' : last && Agent.canUndo(m.ts) ? `<button class="undo" data-undo="${m.ts}">${icon('undo')} Отменить</button>` : ''}</div>`;
}

// Диалог с Gemini: модель может вызывать функции приложения, мы их выполняем и возвращаем результат
async function ask(history, contextText) {
  const contents = history.slice(-30).map((m) => {
    const parts = [];
    if (mediaParts.has(m.ts)) parts.push(...mediaParts.get(m.ts));
    else if (m.media && m.media.length) parts.push({ text: `[Ранее были вложения: ${m.media.map((a) => a.label).join(', ')} — сейчас они недоступны]` });
    parts.push({ text: m.text });
    return { role: m.role, parts };
  });
  const actions = [];
  const tag = Date.now();
  let snapped = false;
  for (let step = 0; step < 8; step++) {
    const content = await G.generateWithTools({ system: Agent.systemPrompt(contextText), contents, tools: Agent.TOOLS, temperature: 0.4 });
    contents.push(content); // ответ модели целиком, вместе с подписями мыслей
    const calls = content.parts.filter((p) => p.functionCall);
    if (!calls.length) {
      const text = content.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
      return { text: text || (actions.length ? 'Готово.' : '…'), actions, tag };
    }
    const responses = [];
    for (const { functionCall: fc } of calls) {
      if (Agent.isMutating(fc.name) && !snapped) { Agent.snapshot(tag); snapped = true; }
      const out = Agent.runTool(fc.name, fc.args);
      if (out.actions) actions.push(...out.actions);
      responses.push({ functionResponse: { name: fc.name, ...(fc.id ? { id: fc.id } : {}), response: out.result } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  return { text: 'Сделал, что успел. Проверьте результат.', actions, tag };
}

async function send(text) {
  text = (text || '').trim();
  if (busy) return;
  if (pending.some((a) => a.loading)) return toast('Подождите, файл ещё обрабатывается');
  if (!text && !pending.length) return;
  if (!G.hasKey()) return toast('Добавьте ключ Gemini в «Ещё» → «Настройки»', 3500);
  const files = pending;
  const size = files.reduce((a, f) => a + f.parts.reduce((b, p) => b + (p.inline_data ? p.inline_data.data.length : 0), 0), 0);
  if (size > 18 * 1024 * 1024) return toast('Вложения слишком большие для одного сообщения — отправьте по одному', 4000);
  const ts = Date.now();
  if (files.length) mediaParts.set(ts, files.flatMap((f) => f.parts));
  state.chat.push({
    role: 'user', text: text || 'Посмотри вложение.', ts,
    media: files.length ? files.map((f) => ({ kind: f.kind, label: f.label, thumb: f.thumb })) : undefined,
  });
  pending = [];
  busy = true; save(); render();
  // Сохраняем оригиналы сразу, чтобы их можно было пересмотреть
  const msg = state.chat[state.chat.length - 1];
  for (const [i, f] of files.entries()) {
    if (!f.file) continue;
    try { await MediaStore.put(`${ts}:${i}`, f.file); msg.media[i].saved = true; }
    catch (e) { toast('Файл не сохранился на телефоне: ' + ((e && e.message) || 'нет места'), 4000); }
  }
  save();
  try {
    const r = await ask(state.chat, state.settings.shareContext ? contextText() : '');
    state.chat.push({ role: 'model', text: r.text, ts: r.tag, actions: r.actions.length ? r.actions : undefined });
    if (r.actions.length) Agent.markAfter(r.tag);
  } catch (e) {
    state.chat.pop();
    pending = files;                // вложения возвращаем, чтобы можно было отправить ещё раз
    mediaParts.delete(ts);
    files.forEach((f, i) => MediaStore.del(`${ts}:${i}`).catch(() => {}));
    toast(e.message, 4000);
    busy = false; save(); render();
    root.querySelector('[data-input]').value = text;
    return;
  }
  busy = false; save();
  if (root.isConnected) render();
}
