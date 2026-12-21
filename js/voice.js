// Голосовой ввод. Сначала — встроенное распознавание речи (текст появляется прямо во время речи).
// Если его нет или iOS не даёт им пользоваться в приложении с экрана «Домой», записываем звук
// и расшифровываем его через Gemini (WAV 16 кГц моно — формат, который Gemini точно принимает).
let cur = null;   // { kind: 'sr' | 'rec', stop(), cancel() }

export const active = () => !!cur;
export function stop() { cur && cur.stop(); }
export function cancel() { cur && cur.cancel(); }

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let srBroken = false;   // встроенное распознавание отказало — дальше сразу запись

export function start(opts) {
  if (cur) return;
  if (SR && !srBroken) startSR(opts); else startRec(opts);
}

function startSR(opts) {
  const r = new SR();
  r.lang = opts.lang; r.continuous = true; r.interimResults = true;
  let finalText = '', heard = false, cancelled = false, fellBack = false;
  cur = { kind: 'sr', stop: () => r.stop(), cancel: () => { cancelled = true; r.abort(); } };
  r.onstart = () => opts.onState('rec');
  r.onresult = (e) => {
    heard = true;
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalText += t; else interim += t;
    }
    if (!cancelled) opts.onText((finalText + interim).replace(/\s+/g, ' ').trimStart());
  };
  r.onerror = (e) => {
    if (e.error === 'aborted' || e.error === 'no-speech') return;
    if (e.error === 'not-allowed' && !heard) {
      // В приложении с экрана «Домой» iOS часто не пускает к распознаванию — пробуем запись
      srBroken = true; fellBack = true;
      return;
    }
    if ((e.error === 'service-not-allowed' || e.error === 'network' || e.error === 'language-not-supported') && !heard) { srBroken = true; fellBack = true; return; }
    opts.onError('Голосовой ввод: ' + e.error);
  };
  r.onend = () => {
    cur = null;
    opts.onState('idle');
    if (fellBack && !cancelled) startRec(opts);
  };
  try { r.start(); } catch { cur = null; srBroken = true; startRec(opts); }
}

async function startRec(opts) {
  if (!navigator.mediaDevices || !window.MediaRecorder) return opts.onError('Голосовой ввод не поддерживается на этом устройстве');
  let stream;
  cur = { kind: 'rec', stop: () => {}, cancel: () => {} };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    cur = null;
    return opts.onError('Нет доступа к микрофону — разрешите его в настройках iPhone для этого приложения');
  }
  const mr = new MediaRecorder(stream);
  const chunks = [];
  let cancelled = false;
  const limit = setTimeout(() => mr.state === 'recording' && mr.stop(), 60000);
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  mr.onstop = async () => {
    clearTimeout(limit);
    stream.getTracks().forEach((t) => t.stop());
    if (cancelled || !chunks.length) { cur = null; return opts.onState('idle'); }
    opts.onState('busy');
    try {
      const wav = await toWav(new Blob(chunks, { type: mr.mimeType || chunks[0].type }));
      const text = await opts.transcribe(await b64(wav), 'audio/wav');
      if (text) opts.onText(text); else opts.onError('Не расслышал — попробуйте ещё раз');
    } catch (e) {
      opts.onError((e && e.message) || 'Не удалось распознать речь');
    }
    cur = null;
    opts.onState('idle');
  };
  cur = { kind: 'rec', stop: () => mr.state === 'recording' && mr.stop(), cancel: () => { cancelled = true; mr.state === 'recording' && mr.stop(); } };
  mr.start();
  opts.onState('rec');
}

// Любая запись -> WAV 16 кГц, моно, 16 бит
async function toWav(blob) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const buf = await new Promise((res, rej) => blob.arrayBuffer().then((ab) => ac.decodeAudioData(ab, res, rej)));
  ac.close && ac.close();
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

function b64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}
