// Таймер отдыха: плашка над нижним меню. Хранит время окончания, поэтому переживает
// переключение вкладок и сворачивание приложения.
import { fmtDuration, vibrate, esc } from './util.js';

const KEY = 'wc-rest-timer';
let end = 0, total = 0, label = '', iv = null, bar = null, audio = null;

function el() {
  if (bar) return bar;
  bar = document.createElement('div');
  bar.className = 'rest-bar';
  bar.innerHTML = `<div class="rest-progress"><i></i></div>
    <div class="rest-main"><span class="rest-label"></span><b class="rest-time"></b></div>
    <button data-d="-15">−15</button><button data-d="15">+15</button><button data-skip>Пропустить</button>`;
  document.body.appendChild(bar);
  bar.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
    end += +b.dataset.d * 1000; total = Math.max(total + +b.dataset.d, 1); persist(); draw();
  }));
  bar.querySelector('[data-skip]').addEventListener('click', stop);
  return bar;
}

function persist() {
  localStorage.setItem(KEY, JSON.stringify({ end, total, label }));
}

// iOS разрешает звук только после касания — «разогреваем» аудио при старте таймера
function unlockAudio() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch {}
}
function beep() {
  if (!audio) return;
  try {
    [0, 0.25, 0.5].forEach((t) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.25, audio.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + t + 0.2);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + t);
      o.stop(audio.currentTime + t + 0.2);
    });
  } catch {}
}

function draw() {
  const left = Math.ceil((end - Date.now()) / 1000);
  const b = el();
  if (left <= 0) {
    beep(); vibrate([200, 100, 200]);
    b.querySelector('.rest-time').textContent = 'Пора!';
    b.classList.add('done');
    clearInterval(iv);
    setTimeout(stop, 4000);
    return;
  }
  b.classList.remove('done');
  b.querySelector('.rest-time').textContent = fmtDuration(left);
  b.querySelector('.rest-label').textContent = label;
  b.querySelector('.rest-progress i').style.width = `${Math.max(0, Math.min(100, (left / total) * 100))}%`;
}

export function start(sec, lbl = 'Отдых') {
  unlockAudio();
  total = sec; end = Date.now() + sec * 1000; label = lbl;
  persist();
  run();
}
function run() {
  el().classList.add('show');
  document.body.classList.add('has-timer');
  clearInterval(iv);
  iv = setInterval(draw, 250);
  draw();
}
export function stop() {
  clearInterval(iv);
  end = 0;
  localStorage.removeItem(KEY);
  if (bar) bar.classList.remove('show', 'done');
  document.body.classList.remove('has-timer');
}
export function restore() {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (t && t.end > Date.now()) { ({ end, total, label } = t); run(); }
    else localStorage.removeItem(KEY);
  } catch {}
}
