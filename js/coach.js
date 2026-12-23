// Вкладка «Тренер»: чат с Gemini о технике и питании.
import { state, save, saveNow } from './store.js';
import { icon } from './icons.js';
import * as G from './gemini.js';
import * as Agent from './agent.js';
import { dayTotals } from './nutrition.js';
import { latestWeight } from './more.js';
import * as Strength from './strength.js';
import * as Running from './running.js';
import * as Media from './media.js';
import * as MediaStore from './mediastore.js';
import { esc, todayKey, prettyDate, r0, toast, confirmSheet, sheet } from './util.js';
import { isEn, tr } from './i18n.js';
import * as Voice from './voice.js';

let root = null;
// Каждый чат отвечает сам по себе: id чата → идущий ответ { text, prev, ctl, since }.
// text — уже напечатанное, prev — ответ, который переписываем («Повторить»), ctl — для «Остановить»
const runs = new Map();
let editing = null;          // правка своего сообщения: { ts, saved } — saved вернётся в поле после неё
let keepAt = null;           // прокрутка, которую нужно сохранить при перерисовке (null — в конец чата)
let pending = [];            // вложения к следующему сообщению: { kind, label, thumb, parts } или { loading: true }
const mediaParts = new Map(); // ts сообщения -> части с файлами (только в памяти, до перезапуска)
const thumbCache = new Map(); // 'ts:i' -> data URL миниатюры из IndexedDB
let thumbsMigrated = false;
const drafts = new Map();    // id чата -> { text, pending, editing }: недописанное остаётся в своём чате

function keepDraft() {
  const inp = root && root.querySelector('.composer [data-input]');
  const text = inp ? inp.value : '';
  if (!state.chatId) return;
  if (text.trim() || pending.length || editing) drafts.set(state.chatId, { text, pending, editing });
  else drafts.delete(state.chatId);
}
function showDraft() {
  const d = drafts.get(state.chatId) || { text: '', pending: [] };
  drafts.delete(state.chatId);
  pending = d.pending;
  editing = d.editing || null;
  const inp = root && root.querySelector('.composer [data-input]');
  if (inp) inp.value = d.text;
  if (proxy) { proxy.value = ''; proxyBase = ''; }
}

// Переносим старые base64-превью из localStorage в IndexedDB, чтобы не забивать 5 МБ лимит Safari
function migrateThumbs() {
  if (thumbsMigrated) return;
  thumbsMigrated = true;
  const jobs = [];
  for (const c of state.chats || []) {
    for (const m of c.msgs || []) {
      (m.media || []).forEach((a, i) => {
        if (!a.thumb) return;
        const key = `${m.ts}:${i}`;
        const dataUrl = a.thumb;
        thumbCache.set(key, dataUrl);
        jobs.push(MediaStore.put('t:' + key, dataUrl).then(() => { a.hasThumb = true; delete a.thumb; }).catch(() => {}));
      });
    }
  }
  if (jobs.length) Promise.all(jobs).then(() => save());
}

// ---------- Чаты ----------
// Старый единый чат переносим в первый чат списка
function migrate() {
  if (!Array.isArray(state.chats)) state.chats = [];
  if (state.chat && state.chat.length && !state.chats.length) {
    const first = state.chat.find((m) => m.role === 'user');
    state.chats.push({ id: 'c' + Date.now().toString(36), title: autoTitle(first ? first.text : ''), ts: state.chat[state.chat.length - 1].ts, msgs: state.chat });
    state.chat = [];
    save();
  }
}
function autoTitle(text) {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  if (!t) return 'Новый чат';
  return t.length > 38 ? t.slice(0, 36).replace(/\s\S*$/, '') + '…' : t;
}
// Клавиатура iOS: поле ввода приклеено к ней и само не двигается.
// Пока клавиатура открыта, страница не прокручивается: чат листается внутри своего окна
// (высотой с видимую область), а поле стоит неподвижно прямо над клавиатурой.
let kbBound = false;
let lockedAt = 0;   // когда открылась клавиатура
// Поле и переписку поднимаем в тот же миг, когда стартует клавиатура, на запомненную с прошлого раза
// её высоту и с той же скоростью: кривые сняты покадрово с записи экрана iPhone (≈0,26 с).
const KB_KEY = 'wc-kb-h';
const KB_IN = '.26s cubic-bezier(.3, .7, .5, 1)', KB_OUT = '.26s cubic-bezier(.1, .1, .4, 1)';
let baseH = 0, compB0 = 0;
const kbGuess = () => +localStorage.getItem(KB_KEY) || Math.round(window.innerHeight * 0.42);
function kbAnim(tr) {
  const body = document.body;
  document.documentElement.style.setProperty('--kb-tr', tr);
  body.classList.add('kb-anim');
  clearTimeout(kbAnim.t);
  kbAnim.t = setTimeout(() => body.classList.remove('kb-anim'), 450);
}
// Невидимое поле вверху экрана. Касание поля ввода сначала фокусирует его: клавиатура открывается,
// а iOS не сдвигает страницу (сдвигать незачем — поле и так видно). Настоящее поле получает фокус,
// когда уже стоит над клавиатурой, — поэтому ничего не дёргается и курсор не отстаёт.
let proxy = null, proxyBase = '';
function kbProxy() {
  if (proxy) return proxy;
  proxy = document.createElement('textarea');
  proxy.className = 'kb-proxy';
  proxy.tabIndex = -1;
  proxy.setAttribute('aria-hidden', 'true');
  proxy.rows = 1;
  document.body.appendChild(proxy);
  // если печатать начали раньше, чем фокус перешёл в настоящее поле, текст сразу виден там
  proxy.addEventListener('input', () => {
    const inp = root.querySelector('.composer [data-input]');
    if (!inp) return;
    inp.value = proxyBase + proxy.value;
    inp.dispatchEvent(new Event('input'));
  });
  proxy.addEventListener('blur', () => setTimeout(() => { if (!kbFocused()) unlockKeyboard(); }, 0));
  return proxy;
}
const kbFocused = () => {
  const a = document.activeElement;
  return !!a && (a === proxy || a.matches('.composer [data-input]'));
};
function openKeyboard(input) {
  const px = kbProxy();
  proxyBase = input.value;
  px.value = '';
  px.focus({ preventScroll: true });
  lockKeyboard();
  const t = Date.now();
  const step = () => {
    if (document.activeElement !== px) return;
    const vv = window.visualViewport;
    const kbUp = vv ? baseH - vv.height > 150 : true;
    const visBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const ready = kbUp && Date.now() - lockedAt > 280 && input.getBoundingClientRect().bottom <= visBottom - 2;
    if (!ready && Date.now() - t < 1300) return setTimeout(step, 16);
    input.focus({ preventScroll: true });
    if (document.activeElement === input) {
      const n = input.value.length;
      try { input.setSelectionRange(n, n); } catch (e) {}
      px.value = '';
    }
  };
  setTimeout(step, 16);
}
function setGeom(vvt, vvh) {
  const d = document.documentElement.style, c = document.querySelector('.composer');
  d.setProperty('--vvt', vvt + 'px');
  d.setProperty('--vvh', vvh + 'px');
  if (c) d.setProperty('--comp-h', c.offsetHeight + 'px');
}
// Как в Telegram: всё, что видно над полем, сдвигается ровно на столько же, на сколько поле
const chatTop = () => { const ch = root.querySelector('.chat'); return ch ? ch.getBoundingClientRect().top : 0; };
// Плавно довести переписку от старого положения на экране до нового
function slideChat(from) {
  const chat = root.querySelector('.chat');
  if (!chat || Math.abs(from) < 2) return;
  chat.style.transition = 'none';
  chat.style.transform = `translateY(${from}px)`;
  chat.offsetHeight;
  chat.style.transition = 'transform ' + (getComputedStyle(document.documentElement).getPropertyValue('--kb-tr').trim() || KB_IN);
  chat.style.transform = '';
  setTimeout(() => { chat.style.transition = ''; }, 400);
}
function fitKeyboard() {
  if (!document.body.classList.contains('kb-open')) return;
  if (!kbFocused()) {
    if (Date.now() - lockedAt < 900) return;   // фокус вот-вот придёт
    return unlockKeyboard();
  }
  const vv = window.visualViewport;
  if (!vv) return setGeom(0, window.innerHeight);
  // высота клавиатуры не зависит от того, насколько iOS сдвинул экран (offsetTop)
  const kb = baseH - vv.height;
  if (kb > 150) localStorage.setItem(KB_KEY, String(Math.round(kb)));
  else if (Date.now() - lockedAt < 900 && vv.offsetTop < 2) return;   // клавиатура ещё не выехала — держим прогноз
  setGeom(Math.max(0, vv.offsetTop), vv.height);
}
function lockKeyboard() {
  const body = document.body;
  if (body.classList.contains('kb-open')) return;
  document.documentElement.style.setProperty('--lvh', document.documentElement.clientHeight + 'px');
  const c = root.querySelector(':scope > .composer');
  const y = window.scrollY;
  baseH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const cr = c ? c.getBoundingClientRect() : { top: baseH, bottom: baseH, height: 0 };
  compB0 = cr.bottom;
  const c0 = chatTop();
  lockedAt = Date.now();
  kbAnim(KB_IN);
  body.classList.add('kb-open');
  setGeom(0, baseH - kbGuess());
  // переписка поднимается ровно на подъём поля — над полем остаётся то же, что было видно
  const lift = Math.max(0, cr.top - (baseH - kbGuess() - 8 - cr.height));
  root.scrollTop = y;
  root.scrollTop += chatTop() - (c0 - lift);
  slideChat(c0 - chatTop());
  // островок в шапке: у самого верха чата — часть интерфейса, ниже — стеклянный островок
  const mark = () => body.classList.toggle('scrolled', root.scrollTop > 4);
  mark();
  if (!root._kbScroll) {
    root._kbScroll = true;
    root.addEventListener('scroll', () => { if (body.classList.contains('kb-open')) mark(); }, { passive: true });
  }
  // iOS может прислать итоговый размер одним событием или не прислать вовсе — сверяемся сами
  setTimeout(fitKeyboard, 650);
  setTimeout(fitKeyboard, 1100);
  if (!kbBound && window.visualViewport) {
    kbBound = true;
    visualViewport.addEventListener('resize', fitKeyboard);
    visualViewport.addEventListener('scroll', fitKeyboard);
  }
}
function unlockKeyboard() {
  const body = document.body;
  if (!body.classList.contains('kb-open')) return;
  const c = root && root.querySelector(':scope > .composer');
  if (!c) { body.classList.remove('kb-open'); return; }
  const cr = c.getBoundingClientRect();
  const c0 = chatTop(), st = root.scrollTop;
  kbAnim(KB_OUT);
  body.classList.remove('kb-open');
  // переписка опускается ровно на столько же, на сколько опускается поле
  const tb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tb-top'));
  const restTop = (tb ? tb - 12 : compB0) - cr.height;
  window.scrollTo(0, st);
  window.scrollBy(0, chatTop() - (c0 + Math.max(0, restTop - cr.top)));
  slideChat(c0 - chatTop());
}
// Прокрутка чата к концу — и в обычном режиме, и в окне при открытой клавиатуре
function scrollChatEnd() {
  if (root.hidden) return;         // открыта другая вкладка — её прокрутку не трогаем
  if (document.body.classList.contains('kb-open')) root.scrollTop = root.scrollHeight;
  else window.scrollTo(0, document.body.scrollHeight);
}
function nearBottom() {
  if (document.body.classList.contains('kb-open')) return root.scrollHeight - root.scrollTop - root.clientHeight < 140;
  return document.documentElement.scrollHeight - window.scrollY - window.innerHeight < 140;
}
// Перерисовка на том же месте: если вы читаете середину переписки, в конец не перебрасываем
function rerender() {
  if (!root.hidden && !nearBottom()) keepAt = document.body.classList.contains('kb-open') ? root.scrollTop : window.scrollY;
  render();
}

// После первого ответа тренер сам придумывает короткое название чата (в фоне, не мешая переписке)
async function nameChat(chat) {
  chat.aiTitle = true;
  const first = chat.msgs.find((m) => m.role === 'user'), reply = chat.msgs.find((m) => m.role === 'model');
  if (!first || !reply) return;
  try {
    const t = await G.generate({
      system: 'Придумай название для чата: 2–4 слова, суть разговора, на языке пользователя. Без кавычек, точки и эмодзи. Ответь только названием.',
      contents: [{ role: 'user', parts: [{ text: `Пользователь: ${(first.text || '[фото/файл]').slice(0, 600)}\n\nТренер: ${(reply.text || '').slice(0, 600)}` }] }],
      temperature: 0.3, quick: true,
    });
    const title = (t || '').split('\n')[0].replace(/^["«'\s]+|["»'.\s]+$/g, '').trim();
    if (!title || title.length > 40 || chat.named) return;
    chat.title = title.charAt(0).toUpperCase() + title.slice(1);
    save();
    if (root && root.isConnected && cur() === chat) {
      const h = root.querySelector('.chat-name');
      if (h) h.textContent = chat.title;
    }
  } catch { /* остаётся название по первому сообщению */ }
}
// Пустые чаты, из которых ушли, не копятся в списке
function dropEmpty(keepId) {
  const before = state.chats.length;
  state.chats = state.chats.filter((c) => c.msgs.length || c.id === keepId || runs.has(c.id) || drafts.has(c.id));
  return before !== state.chats.length;
}
function newChat() {
  dropEmpty(null);
  const c = { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), title: 'Новый чат', ts: Date.now(), msgs: [] };
  state.chats.unshift(c);
  state.chatId = c.id;
  save();
  return c;
}
// Текущий чат (создаётся, если чатов ещё нет)
function cur() {
  migrate();
  migrateThumbs();
  return state.chats.find((c) => c.id === state.chatId) || state.chats[0] || newChat();
}
function openChat(id) {
  keepDraft();
  dropEmpty(id);
  state.chatId = id; save(); showDraft(); render(true);
}
function deleteMedia(c) {
  for (const m of c.msgs) {
    mediaParts.delete(m.ts);
    (m.media || []).forEach((_, i) => {
      const k = `${m.ts}:${i}`;
      thumbCache.delete(k);
      MediaStore.del(k).catch(() => {});
      MediaStore.del('t:' + k).catch(() => {});
    });
  }
}
async function deleteChat(id) {
  const c = state.chats.find((x) => x.id === id);
  if (!c) return false;
  if (c.msgs.length && !(await confirmSheet(`Удалить чат «${c.title}»? Сообщения и прикреплённые файлы удалятся.`, 'Удалить чат'))) return false;
  deleteMedia(c);
  state.chats = state.chats.filter((x) => x.id !== id);
  drafts.delete(id);
  if (state.chatId === id) { state.chatId = state.chats[0] ? state.chats[0].id : null; showDraft(); }
  save();
  return true;
}
function whenStr(ts) {
  const d = new Date(ts), k = todayKey(d), t = todayKey();
  if (k === t) return d.toLocaleTimeString(isEn ? 'en-GB' : 'ru-RU', { hour: '2-digit', minute: '2-digit' });
  return prettyDate(k);
}

// Список чатов
function openList() {
  const s = sheet(`
    <div class="chats-head"><h2>Чаты</h2><button class="btn primary sm" data-new>${icon('compose')} Новый чат</button></div>
    <div class="chat-list" data-list></div>`, { tall: true });
  const list = s.el.querySelector('[data-list]');
  const draw = () => {
    const cs = [...state.chats].sort((a, b) => b.ts - a.ts);
    list.innerHTML = cs.map((c) => {
      const last = c.msgs[c.msgs.length - 1];
      const prev = last ? last.text.replace(/[*#_]/g, '').replace(/\s+/g, ' ').slice(0, 90) : '';
      return `<div class="cl-row${c.id === state.chatId ? ' on' : ''}${runs.has(c.id) ? ' busy' : ''}">
        <button class="cl-main" data-open="${c.id}">
          <span class="cl-top"><b data-notr>${esc(c.title)}</b><small>${whenStr(c.ts)}</small></span>
          ${runs.has(c.id) ? '<span class="cl-prev">печатает…</span>' : last ? `<span class="cl-prev">${last.role === 'user' ? 'Вы: ' : ''}<span data-notr>${esc(prev)}</span></span>` : '<span class="cl-prev">Пустой чат</span>'}
        </button>
        <button class="icon-btn sm" data-ren="${c.id}" aria-label="Переименовать чат">${icon('edit')}</button>
        <button class="icon-btn sm" data-del="${c.id}" aria-label="Удалить чат">${icon('trash')}</button>
      </div>`;
    }).join('') || '<p class="muted center">Чатов пока нет.</p>';
  };
  list.addEventListener('click', async (ev) => {
    const r = ev.target.closest('[data-ren]');
    if (r) return renameInline(r.closest('.cl-row'), r.dataset.ren, draw);
    if (ev.target.closest('.cl-edit')) return;
    const o = ev.target.closest('[data-open]'), d = ev.target.closest('[data-del]');
    if (o) { s.close(); if (o.dataset.open !== state.chatId) openChat(o.dataset.open); return; }
    if (d) {
      if (runs.has(d.dataset.del)) return toast('Подождите, тренер ещё отвечает в этом чате');
      if (await deleteChat(d.dataset.del)) { draw(); render(true); }
    }
  });
  s.el.querySelector('[data-new]').addEventListener('click', () => { s.close(); startNew(); });
  draw();
}
// Переименование прямо в строке списка: название превращается в поле ввода
function renameInline(row, id, redraw) {
  const c = state.chats.find((x) => x.id === id);
  if (!c || row.querySelector('.cl-edit')) return;
  const main = row.querySelector('.cl-main');
  const box = document.createElement('div');
  box.className = 'cl-edit';
  box.innerHTML = `<input value="${esc(c.title)}" maxlength="60" autocomplete="off" enterkeyhint="done"><button class="btn primary sm" data-ok>${icon('check')}</button>`;
  main.replaceWith(box);
  row.querySelectorAll('.icon-btn').forEach((b) => (b.hidden = true));
  const inp = box.querySelector('input');
  inp.focus(); inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const t = inp.value.trim();
    if (ok && t && t !== c.title) { c.title = t; c.named = true; save(); render(); toast('Чат переименован'); }
    redraw();
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') finish(false); });
  box.querySelector('[data-ok]').addEventListener('pointerdown', (e) => e.preventDefault());
  box.querySelector('[data-ok]').addEventListener('click', () => finish(true));
  inp.addEventListener('blur', () => setTimeout(() => finish(true), 120));
}

function startNew() {
  const c = cur();
  if (!c.msgs.length) { toast('Это уже новый чат'); return; }
  keepDraft(); newChat(); showDraft(); render(true);
}
// Меню текущего чата: переименовать, удалить
function chatMenu() {
  const c = cur();
  const s = sheet(`
    <h2>Переименовать чат</h2>
    <label class="field"><span>Название</span><input data-title value="${esc(c.title)}" maxlength="60" autocomplete="off"></label>
    <button class="btn primary block" data-save>Сохранить</button>
    <button class="btn danger-text block" data-del>${icon('trash')} Удалить чат</button>`);
  const ti = s.el.querySelector('[data-title]');
  ti.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); s.el.querySelector('[data-save]').click(); } });
  s.el.querySelector('[data-save]').addEventListener('click', () => {
    const t = s.el.querySelector('[data-title]').value.trim();
    if (!t) return toast('Введите название');
    c.title = t; c.named = true; save(); s.close(); render();
  });
  s.el.querySelector('[data-del]').addEventListener('click', async () => {
    if (runs.has(c.id)) return toast('Подождите, тренер ещё отвечает');
    s.close();
    if (await deleteChat(c.id)) render(true);
  });
}

// Мини-markdown: **жирный**, *курсив*, `код`, списки, заголовки, таблицы
function inlineMd(s) {
  return s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>');
}
function splitCells(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => inlineMd(c.trim()));
}
function md(text) {
  const lines = esc(text).split('\n');
  let html = '', inList = false;
  const closeList = () => { if (inList) { html += '</ul>'; inList = false; } };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    // Блок кода ``` ... ``` — и записанный в одну строку
    const one = raw.match(/^\s*```(.+?)```\s*$/);
    if (one) { closeList(); html += `<pre><code>${one[1].trim()}</code></pre>`; continue; }
    if (/^\s*```/.test(raw)) {
      closeList();
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      html += `<pre><code>${code.join('\n')}</code></pre>`;
      continue;
    }
    // Таблица Markdown: строка с | + строка-разделитель | --- | --- |
    if (raw.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
      closeList();
      const head = splitCells(raw);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitCells(lines[i]));
        i++;
      }
      i--;
      html += `<div class="md-table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, j) => `<td>${r[j] || ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      continue;
    }
    const line = inlineMd(raw);
    const li = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (li) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${li[1]}</li>`;
      continue;
    }
    closeList();
    const h = line.match(/^#{1,4}\s+(.*)/);
    html += h ? `<p><b>${h[1]}</b></p>` : line.trim() ? `<p>${line}</p>` : '';
  }
  closeList();
  return html;
}

function contextText() {
  const p = state.profile;
  const t = dayTotals(todayKey());
  const lastW = latestWeight();
  return [
    `Цель: ${p.goal === 'gain' ? 'набор массы' : p.goal === 'loss' ? 'похудение' : 'поддержание'}. Пол ${p.sex === 'm' ? 'м' : 'ж'}, ${p.age} лет, рост ${p.height} см, вес ${lastW ? lastW.kg : p.weight} кг.`,
    `Норма: ${p.kcal} ккал, Б ${p.p} / Ж ${p.f} / У ${p.c} г.`,
    `Сегодня съедено: ${r0(t.kcal)} ккал, Б ${r0(t.p)} / Ж ${r0(t.f)} / У ${r0(t.c)}.`,
    `План силовых по дням недели: ${Strength.planSummary() || 'не задан'}.`,
    'Последние силовые:\n' + (Strength.contextSummary() || 'нет'),
    'Последние пробежки:\n' + (Running.contextSummary() || 'нет'),
  ].join('\n');
}

// Есть текст или вложение — микрофон уезжает в поле и превращается в «Отправить».
// Пока тренер отвечает в этом чате, та же кнопка — всегда квадрат «Остановить»: новый вопрос только после остановки или ответа
function syncComposer() {
  const c = root && root.querySelector(':scope > .composer');
  if (!c) return;
  const inp = c.querySelector('[data-input]');
  const has = !!inp.value.trim() || pending.length > 0 || !!editing;
  // во время записи и расшифровки поле тоже «развёрнуто»: микрофон уехал, внутри — кнопки
  const voice = c.classList.contains('rec') || c.classList.contains('transcribing');
  const stop = runs.has(cur().id), sb = c.querySelector('[data-send]');
  c.classList.toggle('answering', stop);
  c.classList.toggle('has-text', has || voice || stop);
  sb.setAttribute('aria-label', stop ? 'Остановить' : 'Отправить');
  const grow = () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 140) + 'px'; };
  grow();
  document.documentElement.style.setProperty('--comp-h', c.offsetHeight + 'px');
  if (document.body.classList.contains('kb-open')) fitKeyboard();
}

// Голосовой ввод: пока идёт запись — в поле «волна», справа «стоп» и «отправить».
// «Стоп» — текст появится в поле, «отправить» — расшифровка сразу уходит тренеру.
const BARS = 17;
const ENV = Array.from({ length: BARS }, (_, i) => 0.35 + 0.65 * Math.sin(Math.PI * (i + 0.5) / BARS) ** 1.6);
let voiceBase = '';
function setVoiceState(st) {
  const c = root.querySelector(':scope > .composer'), inp = c.querySelector('[data-input]');
  c.classList.toggle('rec', st === 'rec');
  c.classList.toggle('transcribing', st === 'busy');
  inp.placeholder = st === 'busy' ? 'Распознаю…' : 'Вопрос тренеру…';
  if (st === 'rec') { navigator.vibrate && navigator.vibrate(12); if (document.activeElement === inp) inp.blur(); }
  syncComposer();
}
function drawLevel(level) {
  const bars = root.querySelectorAll('.wave i');
  const t = performance.now() / 160;
  bars.forEach((b, i) => {
    const wob = 0.75 + 0.25 * Math.sin(t + i * 1.7);
    b.style.transform = `scaleY(${Math.max(0.16, Math.min(1, level * ENV[i] * wob * 1.6 + 0.16 * ENV[i]))})`;
  });
}
function startVoice() {
  const c = root.querySelector(':scope > .composer'), inp = c.querySelector('[data-input]'), id = cur().id;
  voiceBase = inp.value.trim() ? inp.value.replace(/\s*$/, ' ') : '';
  Voice.start({
    onState: setVoiceState,
    onLevel: drawLevel,
    onText: (t, sendNow) => {
      // чат успели сменить — надиктованное остаётся черновиком в своём
      if (cur().id !== id) return void drafts.set(id, { pending: [], ...drafts.get(id), text: voiceBase + t });
      inp.value = voiceBase + t;
      syncComposer();
      if (sendNow) send(inp.value);
    },
    transcribe: (b64, mime) => G.transcribe(b64, mime),
    onError: (msg) => toast(msg, 4000),
  });
}

function wireComposer() {
  const input = root.querySelector('[data-input]');
  // Пока печатаешь: над клавиатурой только поле ввода, меню-островок плавно уезжает вниз
  input.addEventListener('focus', lockKeyboard);
  // Касание (не прокрутка и не долгое нажатие) по неактивному полю открывает клавиатуру через
  // невидимое поле вверху — так iOS не сдвигает весь экран (см. openKeyboard)
  let t0 = null;
  input.addEventListener('touchstart', (e) => {
    t0 = document.activeElement === input || e.touches.length > 1 ? null
      : { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now() };
  }, { passive: true });
  input.addEventListener('touchmove', (e) => {
    if (t0 && Math.hypot(e.touches[0].clientX - t0.x, e.touches[0].clientY - t0.y) > 10) t0 = null;
  }, { passive: true });
  input.addEventListener('touchend', (e) => {
    const ok = t0 && document.activeElement !== input && Date.now() - t0.at < 500;
    t0 = null;
    if (!ok) return;
    e.preventDefault();
    openKeyboard(input);
  }, { passive: false });
  // страховка: режим клавиатуры не должен оставаться включённым без фокуса в поле
  if (!document._kbGuard) {
    document._kbGuard = true;
    const guard = () => setTimeout(() => {
      if (!document.body.classList.contains('kb-open')) return;
      if (kbFocused() || Date.now() - lockedAt < 900) return;
      unlockKeyboard();
    }, 120);
    document.addEventListener('focusout', guard);
    document.addEventListener('touchend', guard, { passive: true });
    document.addEventListener('visibilitychange', guard);
  }
  input.addEventListener('blur', () => setTimeout(() => { if (!kbFocused()) unlockKeyboard(); }, 0));
  input.addEventListener('input', syncComposer);
  // Нажатие «Отправить», скрепки и микрофона не убирает клавиатуру
  root.querySelectorAll('[data-send],[data-attach],[data-mic],[data-editstop]').forEach((b) => b.addEventListener('pointerdown', (e) => { if (kbFocused()) e.preventDefault(); }));
  root.querySelector('[data-send]').addEventListener('click', () => {
    const run = runs.get(cur().id);
    if (run) {                                         // тренер отвечает — кнопка только останавливает
      // второе касание сразу после «Отправить» не в счёт
      if (performance.now() - run.since > 400) { navigator.vibrate && navigator.vibrate(10); run.ctl.abort(); }
      return;
    }
    if (Voice.active()) return Voice.stop(true);       // во время записи — расшифровать и сразу отправить
    if (root.querySelector('.composer.transcribing')) return;
    send(input.value);
  });
  root.querySelector('[data-stoprec]').addEventListener('click', () => Voice.stop(false));
  root.querySelector('[data-attach]').addEventListener('click', attach);
  root.querySelector('[data-mic]').addEventListener('click', startVoice);
  // высота экрана для расчёта места поля (без клавиатуры; при открытой не обновляем)
  // место строки в обычном режиме считаем от настоящего верха таб-бара (высота экрана в PWA бывает неточной)
  const setLvh = () => {
    if (document.body.classList.contains('kb-open')) return;
    const d = document.documentElement.style, tb = document.querySelector('.tabbar');
    d.setProperty('--lvh', document.documentElement.clientHeight + 'px');
    if (tb) d.setProperty('--tb-top', tb.offsetTop + 'px');
  };
  setLvh();
  window.addEventListener('resize', setLvh);
  syncComposer();
  root.querySelector('[data-editstop]').addEventListener('click', stopEdit);
  bindHold();
  // Нажатие на пустое место в чате (не на кнопку, ссылку или поле) убирает клавиатуру
  if (!root._tapToClose) {
    root._tapToClose = true;
    // Важно, где палец коснулся, а не где отпустил: при открытии клавиатуры поле сдвигается,
    // и «клик» может прийтись на чат — тогда клавиатура тут же закрылась бы
    let downOk = false;
    const skip = '.composer, button, a, input, textarea, select, [role=button], .msg-media';
    root.addEventListener('pointerdown', (e) => { downOk = !e.target.closest(skip) && Date.now() - lockedAt > 500; }, true);
    root.addEventListener('click', (e) => {
      if (!document.body.classList.contains('kb-open')) return;
      if (!downOk || Date.now() - lockedAt < 500) return;
      if (e.target.closest(skip)) return;
      if (kbFocused()) document.activeElement.blur();
      unlockKeyboard();
    });
  }
}

export function render(el, switched) {
  if (el && el.nodeType === 1) root = el; else if (el === true) switched = true;
  const chat = cur();
  const run = runs.get(chat.id), typing = !!run;
  const msgs = typing && run.prev ? chat.msgs.filter((m) => m !== run.prev) : chat.msgs;
  const others = state.chats.length - 1;
  const html = `
    <header class="top coach-top island-hdr">
      <button class="coach-ava${G.hasKey() ? ' live' : ''}" data-chats aria-label="Все чаты"><svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></svg>${others > 0 ? `<em class="chats-n">${state.chats.length}</em>` : ''}</button>
      <div class="coach-title" data-chats role="button" tabindex="0">${msgs.length ? `<h1 class="chat-name" data-notr>${esc(chat.title)}</h1>` : '<h1>Тренер</h1>'}<small>${!G.hasKey() ? 'нужен ключ Gemini' : typing ? 'печатает…' : msgs.length ? 'Тренер · Gemini' : 'Gemini · на связи'}</small></div>
      <button class="icon-btn sm" data-new aria-label="Новый чат">${icon('compose')}</button>
      ${msgs.length ? `<button class="icon-btn sm" data-menu aria-label="Меню чата">${icon('more')}</button>` : ''}
    </header>
    ${!G.hasKey() ? `<section class="card"><p>Чтобы задавать вопросы, добавьте бесплатный ключ Gemini API: <b>Ещё → Настройки</b>. Там же инструкция, где его взять.</p></section>` : ''}
    <div class="chat${switched ? ' chat-in' : ''}" data-chat>
      ${msgs.length ? '' : `<div class="chat-empty">
        <p class="muted">Спросите про технику, программу или питание. Например:</p>
        ${['Как правильно делать румынскую тягу?', 'Чем добрать 150 г белка за день?', 'Почему не растёт жим лёжа?'].map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
      </div>`}
      ${msgs.map((m, idx) => `<div class="msg ${m.role}"${m.role === 'user' ? ` data-mine="${m.ts}"` : ''}>${mediaHtml(m)}${m.role === 'user' ? esc(m.text).replace(/\n/g, '<br>') : md(m.text)}${actionsHtml(m, msgs)}${msgFootHtml(m, idx === msgs.length - 1, typing)}</div>`).join('')}
      ${typing ? (run.text ? `<div class="msg model streaming" data-stream>${md(run.text)}</div>` : '<div class="msg model typing" data-stream><span></span><span></span><span></span></div>') : ''}
      ${!typing && unanswered(chat) ? `<div class="msg model no-reply"><p class="msg-cut">${tr('Тренер не ответил')}</p><div class="msg-foot"><button class="mf-btn" data-again aria-label="Повторить">${icon('refresh')}</button></div></div>` : ''}
    </div>`;
  const composerHtml = `
    <div class="composer">
      <button class="c-btn attach" data-attach aria-label="Прикрепить фото, видео или PDF">${icon('plus')}</button>
      <div class="c-field">
        <div class="edit-bar" data-editbar hidden>${icon('edit')}<span><b>Изменение сообщения</b><small data-notr data-edittext></small></span><button class="icon-btn sm" data-editstop aria-label="Отмена">${icon('close')}</button></div>
        <div class="attach-row" data-attach-row></div>
        <textarea data-input rows="1" placeholder="Вопрос тренеру…"></textarea>
        <div class="wave" aria-hidden="true">${'<i></i>'.repeat(BARS)}</div>
        <button class="stop-rec" data-stoprec aria-label="Остановить запись">${icon('stop')}</button>
        <button class="send" data-send aria-label="Отправить">${icon('up')}<i class="send-stop"></i><span class="send-spin"></span></button>
      </div>
      <button class="c-btn mic" data-mic aria-label="Голосовой ввод">${icon('mic')}</button>
    </div>`;
  // Поле ввода не пересоздаём: иначе при отправке пропадает фокус и клавиатура закрывается посреди перерисовки
  const keep = root.querySelector(':scope > .composer');
  if (keep) {
    [...root.children].forEach((ch) => { if (ch !== keep) ch.remove(); });
    keep.insertAdjacentHTML('beforebegin', html);
  } else {
    root.innerHTML = html + composerHtml;
    wireComposer();
  }
  root.querySelectorAll('[data-chats]').forEach((b) => b.addEventListener('click', openList));
  root.querySelector('[data-new]').addEventListener('click', startNew);
  const mn = root.querySelector('[data-menu]');
  mn && mn.addEventListener('click', chatMenu);
  drawPending();
  loadThumbs();
  root.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => view(b.dataset.view)));
  root.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => send(b.dataset.q)));
  root.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => {
    const m = cur().msgs.find((x) => String(x.ts) === b.dataset.copy);
    if (m) copyText(m.text);
  }));
  root.querySelectorAll('[data-retry]').forEach((b) => b.addEventListener('click', () => retryLast(b.dataset.retry)));
  const on = (sel, fn) => { const b = root.querySelector(sel); b && b.addEventListener('click', fn); };
  on('[data-again]', () => { if (ready()) answer(cur()); });
  root.querySelectorAll('[data-undo]').forEach((b) => b.addEventListener('click', async () => {
    const m = cur().msgs.find((x) => String(x.ts) === b.dataset.undo);
    if (!m || !(await confirmSheet('Отменить все изменения из этого ответа?', 'Отменить изменения'))) return;
    if (Agent.undo(m.ts)) { m.undone = true; save(); toast('Изменения отменены'); }
    else toast('Отменить нельзя: вы уже изменили эти же записи', 3500);
    rerender();
  }));
  const at = keepAt;
  keepAt = null;
  const place = at === null ? scrollChatEnd : () => {
    if (document.body.classList.contains('kb-open')) root.scrollTop = at; else window.scrollTo(0, at);
  };
  if (at !== null) place();
  requestAnimationFrame(place);
}

function mediaHtml(m) {
  if (!m.media || !m.media.length) return '';
  return `<div class="msg-media">${m.media.map((a, i) => {
    const key = `${m.ts}:${i}`;
    const src = a.thumb || thumbCache.get(key) || '';
    const inner = src ? `<img src="${src}" alt="">`
      : a.hasThumb ? `<img data-thumb="${key}" data-label="${esc(a.label)}" alt="">`
      : `${icon('doc')}<small>${esc(a.label)}</small>`;
    return `<button class="thumb ${a.kind}${src || a.hasThumb ? '' : ' file'}" data-view="${key}" aria-label="Открыть ${esc(a.label)}">${inner}</button>`;
  }).join('')}</div>`;
}

function loadThumbs() {
  if (!root) return;
  root.querySelectorAll('img[data-thumb]').forEach((img) => {
    const key = img.dataset.thumb;
    // превью нет (например, копия восстановлена на новом телефоне) — показываем значок файла
    const noThumb = () => {
      const b = img.closest('.thumb');
      if (!b) return;
      b.classList.add('file');
      b.innerHTML = `${icon('doc')}<small>${esc(img.dataset.label)}</small>`;
    };
    MediaStore.get('t:' + key).then((src) => {
      if (!src) return noThumb();
      thumbCache.set(key, src);
      if (img.isConnected) img.src = src;
    }).catch(noThumb);
  });
}

function msgFootHtml(m, isLast, typing) {
  if (m.role !== 'model') return '';
  const note = m.stopped ? 'Ответ остановлен' : m.cut ? 'Ответ оборвался' : '';
  return `${note ? `<p class="msg-cut">${tr(note)}</p>` : ''}<div class="msg-foot">
    <button class="mf-btn" data-copy="${m.ts}" aria-label="Скопировать">${icon('copy')}</button>
    ${isLast && !typing ? `<button class="mf-btn" data-retry="${m.ts}" aria-label="Повторить">${icon('refresh')}</button>` : ''}
  </div>`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch {}
    ta.remove();
  }
  toast('Скопировано', 1600);
}

// Просмотр вложения: фото, видео или PDF из IndexedDB
async function view(key) {
  let rec = null, err = '';
  try { rec = await MediaStore.get(key); } catch (e) { err = e && e.message; }
  if (!rec) {
    const [ts, i] = key.split(':');
    const item = state.chats.flatMap((c) => c.msgs).find((m) => String(m.ts) === ts)?.media?.[+i];
    return toast(err ? 'Не удалось открыть хранилище: ' + err
      : item && item.saved === false ? 'Оригинал удалён при очистке памяти — осталось только превью'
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
  const bar = root.querySelector('[data-editbar]'), em = editing && cur().msgs.find((m) => m.ts === editing.ts);
  if (editing && !em) editing = null;
  bar.hidden = !em;
  if (em) bar.querySelector('[data-edittext]').textContent = em.text;
  syncComposer();
  row.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { pending.splice(+b.dataset.rm, 1); drawPending(); }));
}

async function attach() {
  if (editing) return toast('Сначала закончите изменение сообщения');
  const files = await Media.pickFiles();
  const list = pending;            // файлы остаются в том чате, где их выбрали
  const free = Math.max(0, 6 - list.length);
  if (files.length > free) toast('В одном сообщении — не больше 6 вложений', 3500);
  for (const f of files.slice(0, free)) {
    const slot = { loading: true };
    list.push(slot); drawPending();
    try {
      const prepared = await Media.prepare(f);
      // байты читаем сразу, пока iOS держит выбранный файл доступным
      const data = await f.arrayBuffer();
      Object.assign(slot, prepared, { loading: false, file: { data, name: f.name, type: f.type } });
    } catch (e) {
      const at = list.indexOf(slot);
      if (at >= 0) list.splice(at, 1);
      toast(e.message, 4000);
    }
    drawPending();
  }
}

function actionsHtml(m, msgs) {
  if (!m.actions || !m.actions.length) return '';
  const last = msgs.filter((x) => x.actions && x.actions.length).pop() === m;
  return `<div class="actions">${m.actions.map((a) => `<div>${esc(a)}</div>`).join('')}
    ${m.undone ? `<p class="undone">${tr('Изменения отменены')}</p>` : last && Agent.canUndo(m.ts) ? `<button class="undo" data-undo="${m.ts}">${icon('undo')} ${tr('Отменить')}</button>` : ''}</div>`;
}

// Обновляет «живой» пузырь ответа во время стриминга без полной перерисовки чата
function updateStream(chat, text) {
  const run = runs.get(chat.id);
  if (run) run.text = text;
  if (!root || !root.isConnected || cur() !== chat) return;
  const el = root.querySelector('[data-stream]');
  if (!el) return;
  const stick = nearBottom();
  if (text) {
    el.classList.remove('typing');
    el.classList.add('streaming');
    el.innerHTML = md(text);
  } else {
    el.classList.remove('streaming');
    el.classList.add('typing');
    el.innerHTML = '<span></span><span></span><span></span>';
  }
  if (stick) scrollChatEnd();
}

let lastTag = 0;
// Диалог с Gemini: модель может вызывать функции приложения, мы их выполняем и возвращаем результат
async function ask(history, contextText, onDelta, signal) {
  const contents = [];
  for (const m of history.slice(-30)) {
    const parts = [];
    if (mediaParts.has(m.ts)) parts.push(...mediaParts.get(m.ts));
    else if (m.media && m.media.length) parts.push({ text: `[Ранее были вложения: ${m.media.map((a) => a.label).join(', ')} — сейчас они недоступны]` });
    // пустой текст Gemini не принимает (сообщение из одних вложений)
    if (m.text && m.text.trim()) parts.push({ text: m.text });
    if (!parts.length) parts.push({ text: m.role === 'user' ? '(вложение)' : '…' });
    // Если подряд идут два сообщения одной роли (напр. после частичного сбоя), склеиваем их для API
    const prev = contents[contents.length - 1];
    if (prev && prev.role === m.role) prev.parts.push(...parts);
    else contents.push({ role: m.role, parts });
  }
  const actions = [];
  const tag = lastTag = Math.max(Date.now(), lastTag + 1);   // чаты отвечают одновременно — метки не должны совпасть
  let snapped = false;
  try {
    for (let step = 0; step < 8; step++) {
      onDelta && onDelta('');
      const { content, cut } = await G.generateWithTools({
        system: Agent.systemPrompt(contextText), contents, tools: Agent.TOOLS, temperature: 0.4,
        onText: onDelta, signal,
      });
      contents.push(content); // ответ модели целиком, вместе с подписями мыслей
      const calls = content.parts.filter((p) => p.functionCall);
      if (!calls.length) {
        const text = content.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
        return { text: text || (actions.length ? 'Готово.' : '…'), actions, tag, cut };
      }
      onDelta && onDelta('');
      const responses = [];
      const changes = calls.some((p) => Agent.isMutating(p.functionCall.name));
      if (signal && signal.aborted) throw Object.assign(new Error('Ответ остановлен'), { stopped: true });
      if (changes) { Agent.snapshot(tag); snapped = true; }
      for (const { functionCall: fc } of calls) {
        const out = Agent.runTool(fc.name, fc.args);
        if (out.actions) actions.push(...out.actions);
        responses.push({ functionResponse: { name: fc.name, ...(fc.id ? { id: fc.id } : {}), response: out.result } });
      }
      if (changes) Agent.markAfter(tag);
      contents.push({ role: 'user', parts: responses });
    }
    return { text: 'Сделал, что успел. Проверьте результат.', actions, tag };
  } catch (e) {
    // Откатываем начатое, чтобы повтор вопроса не записал всё дважды. Но если за это время вы сами
    // что-то записали, откат стёр бы и ваше — тогда оставляем как есть и показываем, что сделано.
    if (snapped && !Agent.undo(tag) && actions.length) {
      return { text: `Не получилось закончить ответ: ${e.message}. Но часть уже записана — проверьте список ниже.`, actions, tag, failed: true };
    }
    e.snapped = snapped;
    throw e;
  }
}

// Можно ли сейчас спрашивать тренера
function ready() {
  if (runs.has(cur().id)) { toast('Тренер ещё отвечает'); return false; }
  if (!G.hasKey()) { toast('Добавьте ключ Gemini в «Ещё» → «Настройки»', 3500); return false; }
  return true;
}
// Последнее сообщение — ваше, а ответа нет: сбой, «Остановить» или приложение закрыли раньше времени
const unanswered = (chat) => !runs.has(chat.id) && chat.msgs.length > 0 && chat.msgs[chat.msgs.length - 1].role === 'user';

// Файлы вложений после перезапуска достаём из памяти телефона, чтобы вопрос ушёл вместе с ними
async function restoreMedia(m) {
  if (!m || !m.media || !m.media.length || mediaParts.has(m.ts)) return;
  const parts = [];
  for (const [i, a] of m.media.entries()) {
    if (!a.saved) continue;
    try {
      const r = await MediaStore.get(`${m.ts}:${i}`);
      if (r && r.data) parts.push(...(await Media.prepare(new File([r.data], r.name || 'file', { type: r.type || '' }))).parts);
    } catch { /* файл недоступен — спросим без него */ }
  }
  if (parts.length) mediaParts.set(m.ts, parts);
}

// Спросить тренера по переписке чата. prev — прежний ответ, который переписываем («Повторить»).
// Вопрос никогда не пропадает: при сбое он остаётся в чате с кнопкой «Повторить».
async function answer(chat, prev = null) {
  const ctl = new AbortController(), run = { text: '', prev, ctl, since: performance.now() };
  runs.set(chat.id, run);
  if (Voice.active() && cur() === chat) Voice.stop(false);       // «Повторить» во время записи: надиктованное останется в поле
  render();
  const history = prev ? chat.msgs.filter((m) => m !== prev) : chat.msgs;
  let ok = false, fail = null;
  try {
    await restoreMedia(history[history.length - 1]);
    const r = await ask(history, state.settings.shareContext ? contextText() : '', (txt) => updateStream(chat, txt), ctl.signal);
    if (prev && !r.failed) chat.msgs = chat.msgs.filter((m) => m !== prev);
    chat.msgs.push({ role: 'model', text: r.text, ts: r.tag, actions: r.actions.length ? r.actions : undefined, cut: r.cut || undefined });
    chat.ts = Date.now();
    ok = true;
  } catch (e) {
    fail = e;
    // остановили посреди ответа: то, что уже написано, оставляем
    if (e.stopped && !prev && !e.snapped && run.text.trim()) {
      chat.msgs.push({ role: 'model', text: run.text.trim(), ts: Date.now(), stopped: true });
      chat.ts = Date.now();
    }
  }
  runs.delete(chat.id);
  save();
  const here = cur() === chat;
  if (ok && !chat.named && !chat.aiTitle) nameChat(chat);
  if (ok && !here) toast(`Тренер ответил в чате «${chat.title}»`, 3000);
  if (fail && !fail.stopped) toast(here ? fail.message : `Тренер не ответил в чате «${chat.title}»: ${fail.message}`, 4500);
  if (root.isConnected) rerender();
}

function retryLast(tsStr) {
  if (!ready()) return;
  const chat = cur();
  const prev = chat.msgs[chat.msgs.length - 1];
  if (!prev || prev.role !== 'model' || String(prev.ts) !== String(tsStr)) return;
  if (prev.actions && prev.actions.length && !prev.undone) return toast('Сначала отмените изменения этого ответа', 3000);
  // Прежний ответ только прячем и заменяем, когда готов новый: закроете приложение — он останется
  answer(chat, prev);
}

// ---------- Своё сообщение: зажать → «Изменить» / «Скопировать» ----------
// Пока палец на сообщении, на экране нечего выделять: иначе iPhone выделит текст рядом или в самом меню
const noSelect = (on) => {
  document.body.classList.toggle('no-select', on);
  if (on) { const sel = getSelection(); if (sel && !kbFocused()) sel.removeAllRanges(); }
};
function bindHold() {
  if (root._hold) return;
  root._hold = true;
  let timer = null, from = null, held = false;
  const drop = () => {
    clearTimeout(timer); timer = null;
    root.querySelectorAll('.msg.holding').forEach((x) => x.classList.remove('holding'));
    if (!document.querySelector('.msg-menu-bg')) noSelect(false);
  };
  const open = (el) => {
    clearTimeout(timer); timer = null; held = true;
    // «нажатие» от отпускания пальца приходит сразу же; дальше обычные нажатия не трогаем
    const up = () => { ['pointerup', 'pointercancel'].forEach((t) => window.removeEventListener(t, up)); setTimeout(() => { held = false; }, 60); };
    ['pointerup', 'pointercancel'].forEach((t) => window.addEventListener(t, up));
    navigator.vibrate && navigator.vibrate(12);
    msgMenu(el);
    drop();
  };
  root.addEventListener('pointerdown', (e) => {
    held = false;
    const el = e.target.closest('[data-mine]');
    if (!el || e.button) return;
    from = { x: e.clientX, y: e.clientY };
    el.classList.add('holding');
    noSelect(true);
    timer = setTimeout(() => open(el), 420);
  });
  root.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) drop(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => root.addEventListener(t, drop));
  // меню открыто, а палец ещё на экране: чат под ним не прокручиваем, отпускание — не нажатие
  root.addEventListener('touchmove', (e) => { if (held && e.cancelable) e.preventDefault(); }, { passive: false });
  root.addEventListener('touchend', (e) => { if (held && e.cancelable) e.preventDefault(); }, { passive: false });
  root.addEventListener('click', (e) => { if (held) { held = false; e.preventDefault(); e.stopPropagation(); } }, true);
  root.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('[data-mine]');
    if (!el) return;
    e.preventDefault();
    if (!document.querySelector('.msg-menu-bg')) open(el);
  });
}
// Как в Telegram: всё вокруг размыто, чёткими остаются само сообщение (его копия над размытием) и меню под ним
function msgMenu(el) {
  const m = cur().msgs.find((x) => String(x.ts) === el.dataset.mine);
  if (!m) return;
  noSelect(true);
  const cs = getComputedStyle(el), w = parseFloat(cs.width), full = parseFloat(cs.height), box = el.getBoundingClientRect();
  const y0 = box.top + box.height / 2 - full / 2;       // место без учёта лёгкого сжатия при зажатии
  const right = Math.max(12, window.innerWidth - (box.left + box.width / 2 + w / 2));
  const bg = document.createElement('div');
  bg.className = 'msg-menu-bg';
  bg.innerHTML = `<div class="msg-menu-blur"></div><div class="msg-menu" role="menu">
      <button role="menuitem" data-m="edit">${icon('edit')} Изменить</button>
      <button role="menuitem" data-m="copy">${icon('copy')} Скопировать</button></div>`;
  const copy = el.cloneNode(true), menu = bg.querySelector('.msg-menu');
  copy.removeAttribute('data-mine');
  copy.classList.remove('holding');
  copy.classList.add('msg-lift');
  bg.insertBefore(copy, menu);
  document.body.appendChild(bg);
  // сообщение сдвигается, только если вместе с меню не помещается на экран; очень длинное — обрезается
  const vv = window.visualViewport, H = (vv && document.body.classList.contains('kb-open') ? vv.height : window.innerHeight) - 24;
  const minTop = 56, gap = 8, mh = menu.offsetHeight, room = Math.max(80, H - minTop - gap - mh), h = Math.min(full, room);
  const y = Math.max(minTop, Math.min(y0, H - mh - gap - h));
  copy.classList.toggle('cut', h < full);
  Object.assign(copy.style, { top: y + 'px', right: right + 'px', width: w + 'px', height: h + 'px' });
  Object.assign(menu.style, { top: y + h + gap + 'px', right: right + 'px' });
  const place = (dy, k) => { copy.style.transform = `translateY(${dy}px) scale(${k})`; };
  place(y0 - y, .96);
  el.style.visibility = 'hidden';
  void copy.offsetWidth;
  bg.classList.add('in');
  place(0, 1);
  let gone = false;
  const close = (now) => {
    if (gone) return;
    gone = true;
    window.removeEventListener('hashchange', onHash);
    bg.classList.remove('in');
    noSelect(false);
    const done = () => { el.style.visibility = ''; bg.remove(); };
    if (now) return done();
    place(y0 - y, 1);
    setTimeout(done, 260);
  };
  const onHash = () => close(true);
  window.addEventListener('hashchange', onHash);
  // закрываем по нажатию мимо; отпускание зажатого пальца сюда не приходит
  let fresh = false;
  bg.addEventListener('pointerdown', (e) => { fresh = true; if (kbFocused()) e.preventDefault(); });
  bg.addEventListener('contextmenu', (e) => e.preventDefault());
  bg.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  bg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!fresh && e.detail) return;
    close(b && b.dataset.m === 'edit');
    if (!b) return;
    if (b.dataset.m === 'copy') copyText(m.text); else startEdit(m);
  });
}
function startEdit(m) {
  if (runs.has(cur().id)) return toast('Сначала остановите ответ');
  if (pending.length) return toast('Сначала отправьте или уберите вложения', 3000);
  if (Voice.active()) Voice.cancel();
  const inp = root.querySelector('.composer [data-input]');
  editing = { ts: m.ts, saved: editing ? editing.saved : inp.value };
  inp.value = m.text;
  if (proxy) { proxy.value = ''; proxyBase = m.text; }
  drawPending();
  if (!kbFocused()) { if (matchMedia('(pointer: coarse)').matches) openKeyboard(inp); else inp.focus(); }
  if (document.activeElement === inp) inp.setSelectionRange(m.text.length, m.text.length);
}
function stopEdit() {
  if (!editing) return;
  const inp = root.querySelector('.composer [data-input]');
  inp.value = editing.saved || '';
  if (proxy) { proxy.value = ''; proxyBase = inp.value; }
  editing = null;
  drawPending();
}
// Отправка правки: сообщение меняется на месте (вложения остаются), всё, что было после него, заменяет новый ответ
async function sendEdit(text) {
  const chat = cur(), ed = editing, at = chat.msgs.findIndex((m) => m.ts === ed.ts), m = chat.msgs[at];
  if (!m) return stopEdit();
  if (!text) return toast('Введите текст сообщения');
  if (!ready()) return;
  const after = chat.msgs.slice(at + 1);
  const wrote = after.some((x) => x.actions && x.actions.length && !x.undone);
  if (wrote || after.length > 1) {
    const q = 'Сообщения после этого удалятся, тренер ответит заново.' + (wrote ? ' То, что он уже записал в приложение, останется.' : '');
    if (!(await confirmSheet(q, 'Изменить'))) return;
    if (editing !== ed || cur() !== chat || runs.has(chat.id)) return;
  }
  deleteMedia({ msgs: after });
  chat.msgs = chat.msgs.slice(0, at + 1);
  m.text = text;
  if (at === 0 && !chat.named) { chat.title = autoTitle(text); chat.aiTitle = false; }
  chat.ts = Date.now();
  stopEdit();
  saveNow();
  answer(chat);
}

async function send(text) {
  text = (text || '').trim();
  if (runs.has(cur().id)) return ready();
  if (editing) return sendEdit(text);
  if (pending.some((a) => a.loading)) return toast('Подождите, файл ещё обрабатывается');
  if (!text && !pending.length) return;
  if (!ready()) return;
  const files = pending;
  const size = files.reduce((a, f) => a + f.parts.reduce((b, p) => b + (p.inline_data ? p.inline_data.data.length : 0), 0), 0);
  if (size > 18 * 1024 * 1024) return toast('Вложения слишком большие для одного сообщения — отправьте по одному', 4000);
  const chat = cur();              // ответ придёт в этот чат, даже если вы переключитесь
  const ts = Date.now();
  if (files.length) mediaParts.set(ts, files.flatMap((f) => f.parts));
  files.forEach((f, i) => { if (f.thumb) thumbCache.set(`${ts}:${i}`, f.thumb); });
  const msg = {
    role: 'user', text: text || 'Посмотри вложение.', ts,
    media: files.length ? files.map((f) => ({ kind: f.kind, label: f.label, hasThumb: !!f.thumb })) : undefined,
  };
  chat.msgs.push(msg);
  if (!chat.named && chat.msgs.filter((m) => m.role === 'user').length === 1) chat.title = autoTitle(text || (files[0] && files[0].label));
  chat.ts = ts;
  pending = [];
  const inp = root.querySelector('[data-input]');
  if (inp) { inp.value = ''; inp.style.height = 'auto'; }
  if (proxy) { proxy.value = ''; proxyBase = ''; }
  if (Voice.active()) Voice.cancel();
  saveNow();                       // вопрос не потеряется, даже если приложение сразу закроют
  keepFiles(files, msg);
  answer(chat);
  syncComposer();
}
// Сохраняем оригиналы и превью в IndexedDB, чтобы localStorage не переполнялся
async function keepFiles(files, msg) {
  for (const [i, f] of files.entries()) {
    if (f.thumb) MediaStore.put(`t:${msg.ts}:${i}`, f.thumb).catch(() => {});
    if (!f.file) continue;
    try { await MediaStore.put(`${msg.ts}:${i}`, f.file); msg.media[i].saved = true; }
    catch (e) { toast('Файл не сохранился на телефоне: ' + ((e && e.message) || 'нет места'), 4000); }
  }
  if (files.length) save();
}
