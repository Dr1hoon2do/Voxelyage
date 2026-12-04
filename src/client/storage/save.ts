/**
 * IndexedDB 세이브: 세계 여러 개 (마인크래프트처럼 목록에서 고른다).
 *  worlds  세계 목록 (id -> 이름, 시드, 모드, 마지막 저장 시각 ...). 목록 화면은 이것만 읽는다.
 *  snaps   세계 id -> 시뮬레이션 스냅샷
 *  wchunks [세계 id, 청크 키] -> 플레이어가 수정한 청크,  wdamage 는 채굴 피해
 * 이전 버전의 세이브(세계 한 칸)는 처음 열 때 세계 하나로 옮겨진다.
 */
import type { SimSnapshot } from '../../shared/sim';

const DB_NAME = 'voxelyage';
const DB_VERSION = 4;

/** 목록에 보이는 세계 정보 */
export interface WorldInfo {
  id: string;
  name: string;
  seed: number;
  creative: boolean;
  pvp: boolean;
  maxPlayers: number;
  savedAt: number;
}

export interface SavedWorld {
  snapshot: SimSnapshot;
  chunks: Map<number, Uint8Array>;
  damage: Map<number, Float32Array>;
  savedAt: number;
}

export const newWorldId = (): string => `w${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      const tx = req.transaction!;
      for (const s of ['worlds', 'snaps', 'wchunks', 'wdamage']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
      if (ev.oldVersion >= 2 && ev.oldVersion < 4 && db.objectStoreNames.contains('meta')) migrateOld(db, tx);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** 세계 한 칸('main')이던 이전 세이브를 세계 하나로 옮긴다 (업그레이드 트랜잭션 안) */
function migrateOld(db: IDBDatabase, tx: IDBTransaction): void {
  const id = newWorldId();
  const metaReq = tx.objectStore('meta').get('main');
  metaReq.onsuccess = () => {
    const m = metaReq.result as { snapshot: SimSnapshot; savedAt: number } | undefined;
    if (!m) return;
    const snap = m.snapshot;
    const info: WorldInfo = { id, name: '이전 세계', seed: snap.seed, creative: !!snap.creative, pvp: !!snap.room?.pvp, maxPlayers: snap.room?.maxPlayers ?? 4, savedAt: m.savedAt };
    tx.objectStore('worlds').put(info, id);
    tx.objectStore('snaps').put(snap, id);
    const copy = (from: string, to: string) => {
      if (!db.objectStoreNames.contains(from)) return;
      const cur = tx.objectStore(from).openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) return;
        tx.objectStore(to).put(c.value, [id, c.key]);
        c.continue();
      };
    };
    copy('chunks', 'wchunks');
    copy('damage', 'wdamage');
  };
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** 한 세계의 키 범위: [id, -무한] ~ [id, 무한] */
const range = (id: string) => IDBKeyRange.bound([id, -Infinity], [id, Infinity]);

export class SaveStore {
  /** 저장소를 쓸 수 있는가 (시크릿 창 등에서는 false) */
  available = true;

  /** 세계 목록 (최근에 한 것이 먼저) */
  async list(): Promise<WorldInfo[]> {
    try {
      const db = await open();
      const all = await req(db.transaction('worlds', 'readonly').objectStore('worlds').getAll() as IDBRequest<WorldInfo[]>);
      db.close();
      return all.sort((a, b) => b.savedAt - a.savedAt);
    } catch (e) {
      this.available = false;
      console.warn('[voxelyage] 세계 목록을 불러오지 못했습니다', e);
      return [];
    }
  }

  async load(id: string): Promise<SavedWorld | null> {
    try {
      const db = await open();
      const tx = db.transaction(['worlds', 'snaps', 'wchunks', 'wdamage'], 'readonly');
      const infoReq = tx.objectStore('worlds').get(id);
      const snapReq = tx.objectStore('snaps').get(id);
      const chunks = new Map<number, Uint8Array>();
      const damage = new Map<number, Float32Array>();
      const scan = <V>(store: string, into: Map<number, V>) => {
        const cur = tx.objectStore(store).openCursor(range(id));
        cur.onsuccess = () => {
          const c = cur.result;
          if (c) {
            into.set((c.key as [string, number])[1], c.value as V);
            c.continue();
          }
        };
      };
      scan('wchunks', chunks);
      scan('wdamage', damage);
      await done(tx);
      db.close();
      const snapshot = snapReq.result as SimSnapshot | undefined;
      const info = infoReq.result as WorldInfo | undefined;
      return snapshot && info ? { snapshot, chunks, damage, savedAt: info.savedAt } : null;
    } catch (e) {
      this.available = false;
      console.warn('[voxelyage] 세이브를 불러오지 못했습니다', e);
      return null;
    }
  }

  /** 새 세계 칸을 만든다 (스냅샷은 첫 저장 때 들어간다) */
  async create(info: Omit<WorldInfo, 'savedAt'>): Promise<void> {
    try {
      const db = await open();
      const tx = db.transaction('worlds', 'readwrite');
      tx.objectStore('worlds').put({ ...info, savedAt: Date.now() }, info.id);
      await done(tx);
      db.close();
    } catch (e) {
      this.available = false;
      console.warn('[voxelyage] 세계를 만들지 못했습니다', e);
    }
  }

  async save(id: string, snapshot: SimSnapshot, chunks: [number, Uint8Array][], damage: [number, Float32Array | null][] = []): Promise<void> {
    try {
      const db = await open();
      const tx = db.transaction(['worlds', 'snaps', 'wchunks', 'wdamage'], 'readwrite');
      const ws = tx.objectStore('worlds');
      const infoReq = ws.get(id);
      infoReq.onsuccess = () => {
        const info = infoReq.result as WorldInfo | undefined;
        if (info) ws.put({ ...info, seed: snapshot.seed, creative: !!snapshot.creative, pvp: !!snapshot.room?.pvp, maxPlayers: snapshot.room?.maxPlayers ?? 4, savedAt: Date.now() }, id);
      };
      tx.objectStore('snaps').put(snapshot, id);
      const cs = tx.objectStore('wchunks');
      for (const [k, v] of chunks) cs.put(v, [id, k]);
      const ds = tx.objectStore('wdamage');
      for (const [k, v] of damage) {
        if (v) ds.put(v, [id, k]);
        else ds.delete([id, k]); // 피해가 모두 사라진 청크는 기록을 지운다
      }
      await done(tx);
      db.close();
    } catch (e) {
      this.available = false;
      console.warn('[voxelyage] 저장 실패', e);
    }
  }

  async rename(id: string, name: string): Promise<void> {
    try {
      const db = await open();
      const tx = db.transaction('worlds', 'readwrite');
      const ws = tx.objectStore('worlds');
      const r = ws.get(id);
      r.onsuccess = () => {
        if (r.result) ws.put({ ...(r.result as WorldInfo), name }, id);
      };
      await done(tx);
      db.close();
    } catch (e) {
      console.warn('[voxelyage] 이름을 바꾸지 못했습니다', e);
    }
  }

  async remove(id: string): Promise<void> {
    try {
      const db = await open();
      const tx = db.transaction(['worlds', 'snaps', 'wchunks', 'wdamage'], 'readwrite');
      tx.objectStore('worlds').delete(id);
      tx.objectStore('snaps').delete(id);
      tx.objectStore('wchunks').delete(range(id));
      tx.objectStore('wdamage').delete(range(id));
      await done(tx);
      db.close();
    } catch (e) {
      console.warn('[voxelyage] 세계를 지우지 못했습니다', e);
    }
  }
}
