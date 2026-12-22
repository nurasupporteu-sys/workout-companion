import { state, saveNow } from './store.js';
import { applyTheme } from './theme.js';
import { startI18n, tr } from './i18n.js';
import * as Nutrition from './nutrition.js';
import * as Strength from './strength.js';
import * as Running from './running.js';
import * as Coach from './coach.js';
import * as More from './more.js';
import * as Timer from './timer.js';
import { toast, todayKey } from './util.js';

const TABS = {
  food: Nutrition,
  gym: Strength,
  run: Running,
  coach: Coach,
  more: More,
};

let current = null;

// Стеклянная капсула под активной вкладкой: переезжает к выбранной с пружинкой
function movePill(instant) {
  const bar = document.querySelector('.tabbar'), pill = bar.querySelector('.tab-pill'), on = bar.querySelector('button.on');
  if (!on) return;
  if (instant) pill.style.transition = 'none';
  pill.style.width = on.offsetWidth + 'px';
  pill.style.transform = `translateX(${on.offsetLeft}px)`;
  if (instant) { void pill.offsetWidth; pill.style.transition = ''; }
}
window.addEventListener('resize', () => movePill(true));

// Шапки-островки: проявляются, как только экран прокручен от самого верха
// при открытой клавиатуре в чате страница заморожена — там за прокруткой следит само окно чата
const markScrolled = () => { if (!document.body.classList.contains('kb-open')) document.body.classList.toggle('scrolled', window.scrollY > 4); };
window.addEventListener('scroll', markScrolled, { passive: true });

function show(tab) {
  if (!TABS[tab]) tab = 'food';
  if (current === 'gym' && tab !== 'gym') Strength.leave();
  const order = Object.keys(TABS), dir = current ? Math.sign(order.indexOf(tab) - order.indexOf(current)) : 0;
  current = tab;
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.dataset.view !== tab));
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  movePill(!dir);
  if (dir) {
    // экран въезжает со стороны выбранной вкладки
    const v = document.querySelector(`.view[data-view="${tab}"]`);
    v.classList.remove('enter-l', 'enter-r'); void v.offsetWidth;
    v.classList.add(dir > 0 ? 'enter-r' : 'enter-l');
    v.addEventListener('animationend', () => v.classList.remove('enter-l', 'enter-r'), { once: true });
  }
  document.body.dataset.tab = tab;
  TABS[tab].render(document.querySelector(`.view[data-view="${tab}"]`));
  if (tab !== 'coach') window.scrollTo(0, 0);
  markScrolled();
  history.replaceState(null, '', '#' + tab);
}

document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.tab === current && b.dataset.tab === 'food') Nutrition.goToday();
  show(b.dataset.tab);
}));

// При возвращении в приложение (например, на следующий день) — обновить экран
// Перерисовываем, только если наступил новый день: выбранный в дневнике день и начатый ввод остаются на месте
let shownOn = todayKey();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && current && shownOn !== todayKey() && !document.querySelector('.sheet-wrap')) {
    shownOn = todayKey();
    Nutrition.goToday();
    TABS[current].render(document.querySelector(`.view[data-view="${current}"]`));
  }
});

startI18n();
applyTheme();
Timer.restore();
show(state.activeWorkout ? 'gym' : (location.hash.slice(1) || 'food'));

// Память телефона кончилась: первый раз — заметное окно, дальше — уведомления
let warned = 0;
window.addEventListener('wc-save-failed', () => {
  const text = 'Память приложения заполнена, новые данные не сохраняются. Сохраните резервную копию («Ещё» → «Резервная копия») и удалите старые чаты.';
  if (!warned) { warned = Date.now(); setTimeout(() => alert(tr(text)), 0); }
  else if (Date.now() - warned > 20000) { warned = Date.now(); toast(text, 8000); }
});

// Обновления: файлы новой версии скачиваются целиком и включаются разом. Если приложение только что
// открыли — просто перезапускаем, если уже пользуются — предлагаем кнопкой.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = !!navigator.serviceWorker.controller, t0 = performance.now();
  let touched = false;
  ['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, () => { touched = true; }, { once: true, capture: true }));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;                       // самая первая установка
    if (!touched && performance.now() - t0 < 15000) return location.reload();
    toast('Доступна новая версия', 10000, { action: 'Обновить', onAction: () => { saveNow(); location.reload(); } });
  });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}
