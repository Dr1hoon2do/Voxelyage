/** IndexedDB 세이브: 세계 한 칸 ('main'). meta = 시뮬레이션 스냅샷, chunks = 플레이어가 수정한 청크 */
import type { SimSnapshot } from '../shared/sim';

const DB_NAME = 'voxelyage';
const DB_VERSION = 2;
const META_KEY = 'main';

export interface SavedWorld {
  snapshot: SimSnapshot;
  chunks: Map<number, Uint8Array>;
  savedAt: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // v1(문자열 키 청크)과는 호환되지 않으므로 새로 만든다
      if (db.objectStoreNames.contains('chunks')) db.deleteObjectStore('chunks');
      db.createObjectStore('chunks');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

export class SaveStore {
  /** 저장소를 쓸 수 있는가 (시크릿 창 등에서는 false) */
  available = true;

  async load(): Promise<SavedWorld | null> {
    try {
      const db = await open();
      const out = await new Promise<SavedWorld | null>((resolve, reject) => {
        const tx = db.transaction(['meta', 'chunks'], 'readonly');
        const metaReq = tx.objectStore('meta').get(META_KEY);
        const chunks = new Map<number, Uint8Array>();
        const cur = tx.objectStore('chunks').openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (c) {
            chunks.set(c.key as number, c.value as Uint8Array);
            c.continue();
          }
        };
        tx.oncomplete = () => {
          const m = metaReq.result as { snapshot: SimSnapshot; savedAt: number } | undefined;
          resolve(m ? { snapshot: m.snapshot, chunks, savedAt: m.savedAt } : null);
        };
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return out;
    } catch (e) {
      this.available = false;
      console.warn('[voxelyage] 세이브를 불러오지 못했습니다', e);
      return null;
    }
  }

  async save(snapshot: SimSnapshot, chunks: [number, Uint8Array][]): Promise<void> {
    try {
      const db = await open();
      const tx = db.transaction(['meta', 'chunks'], 'readwrite');
      tx.objectStore('meta').put({ snapshot, savedAt: Date.now() }, META_KEY);
      const cs = tx.objectStore('chunks');
      for (const [k, v] of chunks) cs.put(v, k);
      await done(tx);
      db.close();
    } catch (e) {
      this.available = false;
      console.warn('[voxelyage] 저장 실패', e);
    }
  }

  async clear(): Promise<void> {
    try {
      const db = await open();
      const tx = db.transaction(['meta', 'chunks'], 'readwrite');
      tx.objectStore('meta').clear();
      tx.objectStore('chunks').clear();
      await done(tx);
      db.close();
    } catch (e) {
      console.warn('[voxelyage] 세이브 삭제 실패', e);
    }
  }
}
