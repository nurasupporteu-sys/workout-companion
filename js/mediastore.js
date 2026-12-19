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
      r.onerror = () => reject(r.error);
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
export const put = (key, value) => tx('readwrite', (s) => s.put(value, key));
export const get = (key) => tx('readonly', (s) => s.get(key));
export const del = (key) => tx('readwrite', (s) => s.delete(key));
export const clear = () => tx('readwrite', (s) => s.clear());
