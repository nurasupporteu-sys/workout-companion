// Хранилище вложений Тренера в IndexedDB: файлы целиком, чтобы их можно было пересмотреть.
// localStorage для этого мал (~5 МБ), IndexedDB на iPhone вмещает сотни мегабайт.
const DB = 'wc-media', STORE = 'files';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { dbp = null; reject(r.error); };
    });
    // просим браузер не вычищать данные при нехватке места
    navigator.storage?.persist?.().catch(() => {});
  }
  return dbp;
}

function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req && req.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Не хватило места для файла'));
  }));
}

// value: { data: ArrayBuffer, name, type } — именно байты: File из галереи iOS в IndexedDB сохраняется ненадёжно
// превью (thumb) хранятся под ключом 't:' + key как data URL
export const put = (key, value) => tx('readwrite', (s) => s.put(value, key));
export const get = (key) => tx('readonly', (s) => s.get(key));
export const del = (key) => tx('readwrite', (s) => s.delete(key));

// Все превью чатов: { 'ts:i': dataURL } — для резервной копии
const THUMBS = () => IDBKeyRange.bound('t:', 't;', false, true);
export function thumbs() {
  return db().then((d) => new Promise((resolve, reject) => {
    const out = {};
    const t = d.transaction(STORE, 'readonly');
    const req = t.objectStore(STORE).openCursor(THUMBS());
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      if (typeof c.value === 'string') out[String(c.key).slice(2)] = c.value;
      c.continue();
    };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
  }));
}
export const putThumbs = (map) => tx('readwrite', (s) => { for (const [k, v] of Object.entries(map)) s.put(v, 't:' + k); });

// Копия данных перед восстановлением из файла — чтобы можно было вернуться
const SAFETY = 'backup:before-import';
export const putSafety = (json) => put(SAFETY, { json, ts: Date.now() });
export const getSafety = () => get(SAFETY);
export const dropSafety = () => del(SAFETY);

// Подсчёт размера файлов в IndexedDB: { files, fileBytes, thumbBytes }
export function stats() {
  return db().then((d) => new Promise((resolve, reject) => {
    const out = { files: 0, fileBytes: 0, thumbBytes: 0 };
    const t = d.transaction(STORE, 'readonly');
    const req = t.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      const k = String(c.key), v = c.value;
      if (k.startsWith('backup:')) { /* запасная копия — не файл из чата */ }
      else if (k.startsWith('t:')) {
        out.thumbBytes += typeof v === 'string' ? v.length : 0;
      } else {
        out.files++;
        out.fileBytes += v?.data?.byteLength || v?.blob?.size || 0;
      }
      c.continue();
    };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
  }));
}

// Удаляет оригиналы вложений, оставляя лёгкие миниатюры для истории чатов
export function clearOriginals() {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, 'readwrite');
    const req = t.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      if (!/^(t|backup):/.test(String(c.key))) c.delete();
      c.continue();
    };
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  }));
}
