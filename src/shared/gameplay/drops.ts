/**
 * 바닥에 떨어진 아이템 더미 (게임 데이터와 병합 규칙).
 * 블록을 부수면 재료가 더미로 떨어지고, 플레이어가 상호작용 버튼으로 주워야 가방에 들어간다.
 *
 * 움직임은 물리 엔진이 맡는다 (physics/dropBodies.ts): 작은 공 강체로 중력으로 떨어지고, 지형·구조물에 얹히고,
 * 구조물이 움직이면 마찰로 같이 실려 가고, 물에서는 수면에 뜬다.
 * 같은 종류가 가까이 있으면 하나의 더미로 합쳐진다.
 */

export interface Drop {
  id: number;
  item: number;
  n: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 몇 초째 떨어져 있나 */
  age: number;
  /** 얹혀 있는 구조물 id (0 = 지형·공중). 병합 묶음과 저장 대상을 가른다 */
  ship: number;
}

export interface DropSnapshot {
  id: number;
  item: number;
  n: number;
  x: number;
  y: number;
  z: number;
  age: number;
}

export const DROP_LIFETIME = 900; // 초
const MAX_DROPS = 600;
const MERGE_DIST = 0.9;

/** 가까운 같은 종류 더미를 합친다 (같은 곳에 얹힌 것끼리만, 떨어지는 중에는 합치지 않는다) */
export function mergeDrops(drops: Drop[]): void {
  for (let i = 0; i < drops.length; i++) {
    const a = drops[i];
    if (a.n <= 0) continue;
    for (let j = i + 1; j < drops.length; j++) {
      const b = drops[j];
      if (b.n <= 0 || b.item !== a.item || b.ship !== a.ship) continue;
      if (Math.abs(a.vy) > 0.5 || Math.abs(b.vy) > 0.5) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > MERGE_DIST) continue;
      a.n += b.n;
      a.age = Math.min(a.age, b.age);
      b.n = 0;
    }
  }
}

export const dropLimit = (): number => MAX_DROPS;
