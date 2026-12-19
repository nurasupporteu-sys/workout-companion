import { state } from './store.js';
import { applyTheme } from './theme.js';
import { startI18n } from './i18n.js';
startI18n();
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

function show(tab) {
  if (!TABS[tab]) tab = 'food';
  current = tab;
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.dataset.view !== tab));
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  document.body.dataset.tab = tab;
  TABS[tab].render(document.querySelector(`.view[data-view="${tab}"]`));
  if (tab !== 'coach') window.scrollTo(0, 0);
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

applyTheme();
Timer.restore();
show(state.activeWorkout ? 'gym' : (location.hash.slice(1) || 'food'));

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
