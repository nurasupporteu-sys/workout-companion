// Вложения для Тренера: фото, видео, PDF. Готовит части запроса для Gemini и маленькие превью для чата.
// Сами файлы не сохраняются (в памяти телефона мало места) — в истории остаётся только превью.
import { fileToJpegBase64 } from './util.js';

const MB = 1024 * 1024;
const VIDEO_INLINE_MAX = 9 * MB;  // видео до этого размера уходит целиком (Gemini видит движение и звук)
const PDF_MAX = 12 * MB;
const FRAMES = 16;                // больше — раскладываем на кадры

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('Не удалось прочитать файл'));
    r.readAsDataURL(file);
  });
}

const wait = (el, ev, ms = 8000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => { el.removeEventListener(ev, ok); reject(new Error('timeout')); }, ms);
  const ok = () => { clearTimeout(t); resolve(); };
  el.addEventListener(ev, ok, { once: true });
});

function drawFrame(video, maxSide, quality = 0.72) {
  const k = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(video.videoWidth * k);
  c.height = Math.round(video.videoHeight * k);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

// Кадры из видео через <video> + canvas: равномерно по всей длине
export async function videoFrames(file, count, maxSide) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await wait(v, 'loadedmetadata');
    try { await v.play(); v.pause(); } catch {}   // iOS отдаёт кадры только после «запуска»
    if (!Number.isFinite(v.duration)) {           // у некоторых webm длина неизвестна, пока не дойдёшь до конца
      v.currentTime = 1e7;
      try { await wait(v, 'seeked', 4000); } catch {}
    }
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
    const frames = [];
    for (let i = 0; i < count; i++) {
      v.currentTime = Math.min(dur - 0.05, (dur * (i + 0.5)) / count);
      await wait(v, 'seeked');
      frames.push(drawFrame(v, maxSide));
    }
    return { frames, duration: dur };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const imgPart = (dataUrl) => ({ inline_data: { mime_type: 'image/jpeg', data: dataUrl.split(',')[1] } });
const videoMime = (t) => (t === 'video/quicktime' ? 'video/mov' : t || 'video/mp4');

async function thumbOf(file) {
  const b64 = await fileToJpegBase64(file, 200);
  return 'data:image/jpeg;base64,' + b64;
}

// Возвращает { kind, label, thumb, parts }
export async function prepare(file) {
  const type = file.type || '';
  const sizeMb = Math.max(0.1, file.size / MB).toFixed(1).replace('.', ',');

  if (type.startsWith('image/')) {
    const b64 = await fileToJpegBase64(file, 1600);
    return { kind: 'image', label: 'фото', thumb: await thumbOf(file), parts: [{ inline_data: { mime_type: 'image/jpeg', data: b64 } }] };
  }

  if (type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(file.name)) {
    if (file.size <= VIDEO_INLINE_MAX) {
      let thumb = '';
      try { thumb = (await videoFrames(file, 1, 200)).frames[0]; } catch {}
      return { kind: 'video', label: `видео ${sizeMb} МБ`, thumb, parts: [{ inline_data: { mime_type: videoMime(type), data: await readBase64(file) } }] };
    }
    // Большое видео: отправляем раскадровку
    let res;
    try { res = await videoFrames(file, FRAMES, 768); }
    catch { throw new Error('Не удалось обработать видео. Попробуйте обрезать его до 10–20 секунд.'); }
    const sec = Math.round(res.duration);
    return {
      kind: 'video', label: `видео ${sec} с (кадры)`, thumb: res.frames[0] ? await shrink(res.frames[0], 200) : '',
      parts: [{ text: `[Видео длиной ${sec} с, ниже ${res.frames.length} кадров по порядку, равномерно по всей длине]` }, ...res.frames.map(imgPart)],
    };
  }

  if (type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    if (file.size > PDF_MAX) throw new Error('PDF слишком большой (больше 12 МБ)');
    return { kind: 'pdf', label: file.name || 'PDF', thumb: '', parts: [{ inline_data: { mime_type: 'application/pdf', data: await readBase64(file) } }] };
  }

  throw new Error('Этот тип файла не поддерживается: можно фото, видео или PDF');
}

function shrink(dataUrl, maxSide) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

export function pickFiles() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,video/*,application/pdf';
    input.multiple = true;
    input.addEventListener('change', () => resolve([...input.files]));
    input.click();
  });
}
