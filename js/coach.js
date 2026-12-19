// Вкладка «Тренер»: чат с Gemini о технике и питании.
import { state, save } from './store.js';
import * as G from './gemini.js';
import * as Agent from './agent.js';
import { dayTotals } from './nutrition.js';
import * as Strength from './strength.js';
import * as Running from './running.js';
import { esc, todayKey, r0, toast, confirmSheet } from './util.js';

let root = null;
let busy = false;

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
    <header class="top">
      <h1 class="grow">Тренер</h1>
      ${msgs.length ? '<button class="icon-btn sm" data-clear aria-label="Очистить чат">🗑</button>' : ''}
    </header>
    ${!G.hasKey() ? `<section class="card"><p>Чтобы задавать вопросы, добавьте бесплатный ключ Gemini API: <b>Ещё → Настройки</b>. Там же инструкция, где его взять.</p></section>` : ''}
    <div class="chat" data-chat>
      ${msgs.length ? '' : `<div class="chat-empty">
        <p class="muted">Спросите про технику, программу или питание. Например:</p>
        ${['Как правильно делать румынскую тягу?', 'Чем добрать 150 г белка за день?', 'Почему не растёт жим лёжа?'].map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
      </div>`}
      ${msgs.map((m) => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.text).replace(/\n/g, '<br>') : md(m.text)}${actionsHtml(m)}</div>`).join('')}
      ${busy ? '<div class="msg model typing"><span></span><span></span><span></span></div>' : ''}
    </div>
    <div class="composer">
      <label class="ctx-toggle"><input type="checkbox" data-ctx ${state.settings.shareContext ? 'checked' : ''}> мои данные</label>
      <textarea data-input rows="1" placeholder="Вопрос тренеру…"></textarea>
      <button class="send" data-send aria-label="Отправить" ${busy ? 'disabled' : ''}>↑</button>
    </div>`;
  const input = root.querySelector('[data-input]');
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; };
  input.addEventListener('input', grow);
  root.querySelector('[data-send]').addEventListener('click', () => send(input.value));
  root.querySelector('[data-ctx]').addEventListener('change', (e) => { state.settings.shareContext = e.target.checked; save(); });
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
    if (await confirmSheet('Очистить историю чата?', 'Очистить')) { state.chat = []; save(); render(); }
  });
  requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
}

function actionsHtml(m) {
  if (!m.actions || !m.actions.length) return '';
  const last = state.chat.filter((x) => x.actions && x.actions.length).pop() === m;
  return `<div class="actions">${m.actions.map((a) => `<div>${esc(a)}</div>`).join('')}
    ${m.undone ? '<p class="undone">Изменения отменены</p>' : last && Agent.canUndo(m.ts) ? `<button class="undo" data-undo="${m.ts}">↶ Отменить</button>` : ''}</div>`;
}

// Диалог с Gemini: модель может вызывать функции приложения, мы их выполняем и возвращаем результат
async function ask(history, contextText) {
  const contents = history.slice(-30).map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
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
  if (!text || busy) return;
  if (!G.hasKey()) return toast('Добавьте ключ Gemini в «Ещё» → «Настройки»', 3500);
  state.chat.push({ role: 'user', text, ts: Date.now() });
  busy = true; save(); render();
  try {
    const r = await ask(state.chat, state.settings.shareContext ? contextText() : '');
    state.chat.push({ role: 'model', text: r.text, ts: r.tag, actions: r.actions.length ? r.actions : undefined });
    if (r.actions.length) Agent.markAfter(r.tag);
  } catch (e) {
    state.chat.pop();
    toast(e.message, 4000);
    busy = false; save(); render();
    root.querySelector('[data-input]').value = text;
    return;
  }
  busy = false; save();
  if (root.isConnected) render();
}
