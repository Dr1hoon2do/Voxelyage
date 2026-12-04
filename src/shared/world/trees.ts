/**
 * 나무 모양: 월드 생성과 묘목이 자랄 때 같은 모양을 쓴다.
 * h 는 뿌리 칸(땅 블록)의 y, 줄기는 h+1 부터 올라간다.
 */
import { Block } from './blocks';

export interface TreeWriter {
  set(x: number, y: number, z: number, id: number): void;
  get(x: number, y: number, z: number): number;
}
type Rnd = (k: number) => number;

/** 야자수: 가늘고 긴 줄기 위에 잎이 사방으로 펼쳐진다 */
export function palm(w: TreeWriter, x: number, z: number, h: number, rnd: Rnd): void {
  const th = 5 + Math.floor(rnd(70) * 4);
  for (let k = 1; k <= th; k++) w.set(x, h + k, z, Block.Log);
  const top = h + th;
  const leaf = (xx: number, yy: number, zz: number) => {
    if (w.get(xx, yy, zz) === Block.Air) w.set(xx, yy, zz, Block.Leaves);
  };
  leaf(x, top + 1, z);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    leaf(x + dx, top + 1, z + dz);
    leaf(x + dx * 2, top, z + dz * 2);
    leaf(x + dx * 3, top - 1, z + dz * 3);
  }
  for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) leaf(x + dx, top, z + dz);
}

/** 소나무: 곧은 줄기와 아래로 갈수록 넓어지는 뾰족한 잎 */
export function pine(w: TreeWriter, x: number, z: number, h: number, rnd: Rnd): void {
  const th = 7 + Math.floor(rnd(72) * 5);
  for (let k = 1; k <= th; k++) w.set(x, h + k, z, Block.PineLog);
  const top = h + th;
  for (let y = top + 1; y >= h + 3; y--) {
    const rad = Math.min(3, Math.floor((top + 1 - y) / 2));
    for (let dz = -rad; dz <= rad; dz++)
      for (let dx = -rad; dx <= rad; dx++) {
        if (dx * dx + dz * dz > rad * rad + 1) continue;
        if (!dx && !dz && y <= top) continue; // 줄기
        if (w.get(x + dx, y, z + dz) === Block.Air) w.set(x + dx, y, z + dz, Block.PineLeaves);
      }
  }
}

/** 참나무: 굵지 않지만 둥근 수관이 넓다 */
export function oak(w: TreeWriter, x: number, z: number, h: number, rnd: Rnd): void {
  const th = 4 + Math.floor(rnd(74) * 3);
  for (let k = 1; k <= th; k++) w.set(x, h + k, z, Block.OakLog);
  const top = h + th;
  for (let dy = -1; dy <= 3; dy++)
    for (let dz = -3; dz <= 3; dz++)
      for (let dx = -3; dx <= 3; dx++) {
        const r = dx * dx + dz * dz + (dy - 1) * (dy - 1) * 1.6;
        if (r > 10) continue;
        if (!dx && !dz && dy <= 0) continue;
        if (w.get(x + dx, top + dy, z + dz) === Block.Air) w.set(x + dx, top + dy, z + dz, Block.OakLeaves);
      }
}
