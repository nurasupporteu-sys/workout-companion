import { state } from './store.js';

const mq = window.matchMedia('(prefers-color-scheme: dark)');

export function applyTheme() {
  const t = state.settings.theme;
  const dark = t === 'dark' || (t === 'system' && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.bg = state.settings.bg === 'color' ? 'color' : 'plain';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? '#07080c' : '#f2f3f7';
}
mq.addEventListener('change', applyTheme);
