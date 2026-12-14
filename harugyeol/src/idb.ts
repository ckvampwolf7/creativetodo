/** 아주 작은 IndexedDB 래퍼: kv(데이터 한 덩어리)와 backups(날짜별 자동 백업) */
const DB = 'harugyeol';
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('kv');
      req.result.createObjectStore('backups');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result as T);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

export const idbGet = <T>(store: string, key: string) => run<T | undefined>(store, 'readonly', (s) => s.get(key));
export const idbPut = (store: string, key: string, val: unknown) => run<IDBValidKey>(store, 'readwrite', (s) => s.put(val, key));
export const idbDel = (store: string, key: string) => run<undefined>(store, 'readwrite', (s) => s.delete(key));
export const idbKeys = (store: string) => run<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys());
