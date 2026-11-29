/**
 * 구조 지탱 규칙 (모든 구조물에 적용).
 *
 * 땅(풀·흙·모래·돌)은 앵커다. 판자·통나무·잎·돛·조타륜·등불 같은 '구조 블록'은 앵커에 이어져 있어야 서 있을 수 있다.
 * 안정도는 앵커에서 1로 시작해 블록을 건널 때마다 재료별 비용만큼 줄고, 0 이하가 되면 지탱하지 못한다
 * (레이저·7DTD 방식). 비용은 방향에 따라 다르다:
 *   v    아래에서 받쳐 줄 때 (쌓아 올리기: 싸다)
 *   h    옆에서 이어질 때 (돌출: 비싸다)
 *   hang 위에서 매달릴 때
 * 그래서 판자는 땅에서 옆으로 3칸까지, 통나무는 8칸까지 내밀 수 있고, 잎은 통나무에서 4칸 안에서만 붙어 있다.
 */
import { BLOCK_BASE, Block, isLeafBlock, isLogBlock } from './blocks';
import type { World } from './world';

interface Cost {
  v: number;
  h: number;
  hang: number;
}

const COST: Record<number, Cost> = {
  [Block.Planks]: { v: 0.03, h: 0.25, hang: 0.15 },
  [Block.Log]: { v: 0.02, h: 0.12, hang: 0.1 },
  [Block.Leaves]: { v: 0.2, h: 0.2, hang: 0.2 },
  [Block.Sail]: { v: 0.3, h: 0.3, hang: 0.08 },
  [Block.Helm]: { v: 0.1, h: 0.35, hang: 0.35 },
  [Block.Rudder]: { v: 0.1, h: 0.3, hang: 0.3 },
  [Block.Vane]: { v: 0.3, h: 0.3, hang: 0.1 },
  [Block.Keel]: { v: 0.02, h: 0.1, hang: 0.1 },
  [Block.Anchor]: { v: 0.05, h: 0.2, hang: 0.2 },
  [Block.Oar]: { v: 0.1, h: 0.2, hang: 0.2 },
  [Block.Lamp]: { v: 0.3, h: 0.3, hang: 0.15 },
  [Block.Stove]: { v: 0.03, h: 0.3, hang: 0.2 },
  [Block.WaterBarrel]: { v: 0.04, h: 0.3, hang: 0.2 },
  [Block.RainCatcher]: { v: 0.04, h: 0.3, hang: 0.2 },
  [Block.Distiller]: { v: 0.04, h: 0.3, hang: 0.2 },
  [Block.CartBox]: { v: 0.04, h: 0.3, hang: 0.2 },
  [Block.Ramp]: { v: 0.03, h: 0.25, hang: 0.15 },
  [Block.CartWheel]: { v: 0.03, h: 0.3, hang: 0.2 },
  [Block.CartHandle]: { v: 0.03, h: 0.2, hang: 0.2 },
  [Block.Cannon]: { v: 0.04, h: 0.25, hang: 0.2 },
  // 목재 종류별 통나무, 판자, 잎은 야자수와 같은 규칙을 따른다 (무게와 내구는 다르다)
  [Block.PineLog]: { v: 0.02, h: 0.12, hang: 0.1 },
  [Block.OakLog]: { v: 0.02, h: 0.12, hang: 0.1 },
  [Block.Bamboo]: { v: 0.02, h: 0.12, hang: 0.1 },
  [Block.PinePlanks]: { v: 0.03, h: 0.25, hang: 0.15 },
  [Block.OakPlanks]: { v: 0.03, h: 0.25, hang: 0.15 },
  [Block.BambooPlanks]: { v: 0.03, h: 0.25, hang: 0.15 },
  [Block.PineLeaves]: { v: 0.2, h: 0.2, hang: 0.2 },
  [Block.OakLeaves]: { v: 0.2, h: 0.2, hang: 0.2 },
};

/** 지탱이 필요한 구조 블록인가 */
export const isStruct = (id: number): boolean => COST[BLOCK_BASE[id]] !== undefined;
/** 앵커(땅)인가 */
export const isAnchor = (id: number): boolean => id === Block.Grass || id === Block.Dirt || id === Block.Stone || id === Block.Sand;
/** 잎만으로 이루어진 덩어리는 잔해가 되지 않고 시든다 */
export const isLeaf = (id: number): boolean => isLeafBlock(id);

const D6: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const key = (x: number, y: number, z: number): number => ((x + 8192) * 16384 + (y + 8192)) * 16384 + (z + 8192);

/**
 * seeds(바뀐 칸 주변)에 이어진 구조 블록 덩어리를 모아 안정도를 다시 계산하고,
 * 지탱하지 못하는 칸의 좌표를 [x,y,z,...] 로 돌려준다. 덩어리가 limit 보다 크면 안정으로 본다.
 * 로드되지 않은 칸은 앵커로 취급한다 (경계에서 멀쩡한 구조물이 무너지는 일을 막는다).
 */
export function findUnsupported(world: World, seeds: ReadonlyArray<readonly [number, number, number]>, limit = 4000): number[] {
  const index = new Map<number, number>();
  const cells: number[] = [];
  const stack: number[] = [];
  for (const [x, y, z] of seeds) {
    if (isStruct(world.getBlock(x, y, z)) && !index.has(key(x, y, z))) {
      index.set(key(x, y, z), -1);
      stack.push(x, y, z);
    }
  }
  while (stack.length) {
    const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
    index.set(key(x, y, z), cells.length / 3);
    cells.push(x, y, z);
    if (cells.length / 3 > limit) return [];
    for (const [dx, dy, dz] of D6) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (index.has(key(nx, ny, nz))) continue;
      if (isStruct(world.getBlock(nx, ny, nz))) {
        index.set(key(nx, ny, nz), -1);
        stack.push(nx, ny, nz);
      }
    }
  }
  const n = cells.length / 3;
  if (n === 0) return [];

  const s = new Float64Array(n).fill(0);
  // 최대 힙 (안정도가 높은 칸부터 퍼뜨린다)
  const heap: number[] = [];
  const less = (a: number, b: number) => s[a] < s[b];
  const push = (i: number) => {
    heap.push(i);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (!less(heap[p], heap[c])) break;
      [heap[p], heap[c]] = [heap[c], heap[p]];
      c = p;
    }
  };
  const pop = (): number => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1, r = l + 1;
        let m = c;
        if (l < heap.length && less(heap[m], heap[l])) m = l;
        if (r < heap.length && less(heap[m], heap[r])) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]];
        c = m;
      }
    }
    return top;
  };

  // 앵커에 닿은 칸에서 시작
  for (let i = 0; i < n; i++) {
    const x = cells[i * 3], y = cells[i * 3 + 1], z = cells[i * 3 + 2];
    const c = COST[BLOCK_BASE[world.getBlock(x, y, z)]];
    let best = 0;
    for (const [dx, dy, dz] of D6) {
      const nb = world.getBlock(x + dx, y + dy, z + dz);
      if (nb !== -1 && !isAnchor(nb)) continue;
      // 잎은 땅에 직접 붙어 있지 못한다: 통나무를 거쳐서만 지탱된다 (언덕에 닿은 잎이 쓰러진 나무의 잎을 허공에 붙잡아 두지 않게).
      // 아직 로드되지 않은 칸(-1)은 경계 보호용 앵커라서 그대로 둔다
      if (nb !== -1 && isLeaf(world.getBlock(x, y, z))) continue;
      if (dy !== -1 && isLogBlock(world.getBlock(x, y, z))) continue; // 통나무는 땅에 박혀 서야 한다: 비탈 옆면에 닿아도 받쳐지지 않는다
      const cost = dy === -1 ? c.v : dy === 1 ? c.hang : c.h;
      best = Math.max(best, 1 - cost);
    }
    if (best > s[i]) {
      s[i] = best;
      push(i);
    }
  }
  while (heap.length) {
    const i = pop();
    const x = cells[i * 3], y = cells[i * 3 + 1], z = cells[i * 3 + 2];
    for (const [dx, dy, dz] of D6) {
      const j = index.get(key(x + dx, y + dy, z + dz));
      if (j === undefined || j < 0) continue;
      const c = COST[BLOCK_BASE[world.getBlock(x + dx, y + dy, z + dz)]];
      // 이웃 j 의 입장에서: i 가 아래에 있으면 받쳐 주는 것(v), 위에 있으면 매다는 것(hang)
      const cost = dy === 1 ? c.v : dy === -1 ? c.hang : c.h;
      // 잎은 자기 무게만 매달 뿐, 다른 블록(통나무·판자)을 받쳐 주지 못한다
      if (isLeaf(world.getBlock(x, y, z)) && !isLeaf(world.getBlock(x + dx, y + dy, z + dz))) continue;
      const v = s[i] - cost;
      if (v > s[j] + 1e-9) {
        s[j] = v;
        push(j);
      }
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (s[i] <= 1e-9) out.push(cells[i * 3], cells[i * 3 + 1], cells[i * 3 + 2]);
  return out;
}

/** 좌표 목록(flat)을 6방향으로 이어진 덩어리로 나눈다 */
export function groupCells(flat: number[]): number[][] {
  const left = new Map<number, number>();
  for (let i = 0; i < flat.length; i += 3) left.set(key(flat[i], flat[i + 1], flat[i + 2]), i);
  const groups: number[][] = [];
  for (const [k0, i0] of [...left]) {
    if (!left.has(k0)) continue;
    const g: number[] = [];
    const stack = [i0];
    left.delete(k0);
    while (stack.length) {
      const i = stack.pop()!;
      const x = flat[i], y = flat[i + 1], z = flat[i + 2];
      g.push(x, y, z);
      for (const [dx, dy, dz] of D6) {
        const k = key(x + dx, y + dy, z + dz);
        const j = left.get(k);
        if (j !== undefined) {
          left.delete(k);
          stack.push(j);
        }
      }
    }
    groups.push(g);
  }
  return groups;
}
