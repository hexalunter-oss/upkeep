/** A tiny key-value store on IndexedDB. Falls back to memory when the browser blocks it. */
const mem = new Map<string, unknown>();
let db: Promise<IDBDatabase | null> | undefined;
const open = () => (db ??= new Promise(res => {
  try {
    const r = indexedDB.open('upkeep', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(null);
  } catch { res(null); }
}));
const tx = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> => {
  const d = await open();
  if (!d) return undefined;
  return new Promise(res => {
    try { const r = fn(d.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); } catch { res(undefined); }
  });
};
export const kv = {
  async get<T>(k: string): Promise<T | undefined> { return (mem.get(k) as T) ?? ((await tx('readonly', s => s.get(k))) as T | undefined); },
  async set(k: string, v: unknown) { if (!(await open())) mem.set(k, v); await tx('readwrite', s => s.put(v, k)); },
  async del(k: string) { mem.delete(k); await tx('readwrite', s => s.delete(k)); },
};
