const DB_NAME = 'voxelyage';
const STORE = 'chunks';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** 플레이어가 수정한 청크를 모두 불러온다. IndexedDB를 못 쓰면 빈 결과. */
export async function loadSavedChunks(): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (cur) {
          out.set(String(cur.key), cur.value as Uint8Array);
          cur.continue();
        } else resolve();
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch (e) {
    console.warn('[voxelyage] 저장된 청크를 불러오지 못했습니다', e);
  }
  return out;
}

export async function saveChunks(entries: [string, Uint8Array][]): Promise<void> {
  if (entries.length === 0) return;
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      for (const [k, v] of entries) store.put(v, k);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (e) {
    console.warn('[voxelyage] 청크 저장 실패', e);
  }
}
