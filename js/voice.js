// Голосовой ввод: запись с микрофона (с живыми уровнями громкости для «волны») и расшифровка через Gemini.
// Встроенное распознавание iOS в приложении с экрана «Домой» почти не работает, поэтому всегда так.
// Звук перед отправкой переводим в WAV 16 кГц моно — формат, который Gemini точно принимает.
import { blobToBase64 } from './util.js';

let cur = null;   // { stop(send), cancel() }

export const active = () => !!cur;
export function stop(send = false) { cur && cur.stop(send); }
export function cancel() { cur && cur.cancel(); }

export async function start(opts) {
  if (cur) return;
  if (!navigator.mediaDevices || !window.MediaRecorder) return opts.onError('Голосовой ввод не поддерживается на этом устройстве');
  let aborted = false;
  cur = { stop: () => { aborted = true; }, cancel: () => { aborted = true; } };
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    cur = null;
    return opts.onError('Нет доступа к микрофону — разрешите его в настройках iPhone для этого приложения');
  }
  if (aborted) {
    stream.getTracks().forEach((t) => t.stop());
    cur = null;
    return opts.onState('idle');
  }
  // Уровень громкости для полосок
  const AC = window.AudioContext || window.webkitAudioContext;
  let ac = null, raf = 0;
  try {
    ac = new AC();
    const an = ac.createAnalyser();
    an.fftSize = 512;
    ac.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const loop = () => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += ((v - 128) / 128) ** 2;
      opts.onLevel && opts.onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4.5));
      raf = requestAnimationFrame(loop);
    };
    loop();
  } catch { /* без полосок — запись всё равно идёт */ }

  const mr = new MediaRecorder(stream);
  const chunks = [];
  let cancelled = false, sendAfter = false;
  const limit = setTimeout(() => mr.state === 'recording' && mr.stop(), 60000);
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  mr.onstop = async () => {
    clearTimeout(limit);
    cancelAnimationFrame(raf);
    ac && ac.close && ac.close().catch(() => {});
    stream.getTracks().forEach((t) => t.stop());
    if (cancelled || !chunks.length) { cur = null; return opts.onState('idle'); }
    opts.onState('busy');
    let text = '';
    try {
      const wav = await toWav(new Blob(chunks, { type: mr.mimeType || chunks[0].type }));
      text = await opts.transcribe(await blobToBase64(wav), 'audio/wav');
      if (!text) opts.onError('Не расслышал — попробуйте ещё раз');
    } catch (e) {
      opts.onError((e && e.message) || 'Не удалось распознать речь');
    }
    cur = null;
    opts.onState('idle');
    if (text) opts.onText(text, sendAfter);
  };
  cur = {
    stop: (send) => { sendAfter = !!send; mr.state === 'recording' && mr.stop(); },
    cancel: () => { cancelled = true; mr.state === 'recording' && mr.stop(); },
  };
  mr.start();
  opts.onState('rec');
}

// Любая запись -> WAV 16 кГц, моно, 16 бит
async function toWav(blob) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  let buf;
  try {
    buf = await new Promise((res, rej) => blob.arrayBuffer().then((ab) => ac.decodeAudioData(ab, res, rej), rej));
  } finally {
    ac.close && ac.close().catch(() => {});
  }
  const rate = 16000, ratio = buf.sampleRate / rate, n = Math.floor(buf.length / ratio);
  const chs = [...Array(buf.numberOfChannels)].map((_, i) => buf.getChannelData(i));
  const out = new DataView(new ArrayBuffer(44 + n * 2));
  const w = (o, s) => [...s].forEach((ch, i) => out.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const c of chs) v += c[Math.floor(i * ratio)] || 0;
    v = Math.max(-1, Math.min(1, v / chs.length));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
