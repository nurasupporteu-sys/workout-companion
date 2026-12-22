import { state } from './store.js';
import { applyTheme } from './theme.js';
import { startI18n } from './i18n.js';
import * as Nutrition from './nutrition.js';
import * as Strength from './strength.js';
import * as Running from './running.js';
import * as Coach from './coach.js';
import * as More from './more.js';
import * as Timer from './timer.js';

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
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && current && !document.querySelector('.sheet-wrap')) {
    if (current === 'food') Nutrition.goToday();
    TABS[current].render(document.querySelector(`.view[data-view="${current}"]`));
  }
});

startI18n();
applyTheme();
Timer.restore();
show(state.activeWorkout ? 'gym' : (location.hash.slice(1) || 'food'));

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
