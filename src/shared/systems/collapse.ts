/**
 * 구조 붕괴: 지탱을 잃은 블록 덩어리를 잔해(구조물)로 떼어 내고, 몸체가 갈라지면 나누고,
 * 가만히 놓인 잔해는 월드 블록으로 다시 굳힌다.
 */
import { Block, isLogBlock } from '../world/blocks';
import { rotateBlockBy } from '../world/blockmodels';
import { Ship } from '../ships/ship';
import { extractBody } from '../ships/shipBuilder';
import type { Sim } from '../sim';
import { findUnsupported, groupCells, isLeaf, isStruct } from '../world/structure';
import { isLeafBlock } from '../world/blocks';

export class CollapseSystem {
  /** 잔해를 굳히는 중에는 월드 변경 알림으로 잠든 구조물을 깨우지 않는다 */
  solidifying = false;

  constructor(private readonly sim: Sim) {}

  /**
   * 굳어서 땅에 누워 있던 통나무(한 층에 놓인 작은 덩어리)의 한가운데를 자르면, 남은 조각들을 다시 물리 몸체로 깨운다.
   * 서로 멀어지는 쪽으로 살짝 밀려 나가고, 멈추면 다시 월드 블록으로 굳는다.
   */
  reactivateLying(x: number, y: number, z: number): void {
    const dirs: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
    for (const [dx, , dz] of dirs) {
      const sx = x + dx, sz = z + dz;
      if (!isLogBlock(this.sim.world.getBlock(sx, y, sz))) continue;
      // 같은 층에서 이어진 구조 블록 모으기 (위·아래로 이어지면 서 있는 구조물이므로 대상이 아니다)
      const seen = new Set<number>();
      const cells: number[] = [];
      const stack: [number, number][] = [[sx, sz]];
      let lying = true;
      while (stack.length && lying) {
        const [cx, cz] = stack.pop()!;
        const k = cx * 100003 + cz;
        if (seen.has(k)) continue;
        seen.add(k);
        cells.push(cx, y, cz);
        if (cells.length > 16 * 3) lying = false;
        if (isStruct(this.sim.world.getBlock(cx, y + 1, cz)) || isStruct(this.sim.world.getBlock(cx, y - 1, cz))) lying = false;
        for (const [ex, , ez] of dirs) if (isStruct(this.sim.world.getBlock(cx + ex, y, cz + ez))) stack.push([cx + ex, cz + ez]);
      }
      if (!lying || !cells.length) continue;
      const ship = extractBody(this.sim.world, cells, this.sim.nextShipId++);
      ship.vx = dx * 0.6;
      ship.vz = dz * 0.6;
      this.sim.ships.push(ship);
    }
  }


    cardinal(dx: number, dz: number): { x: number; z: number } {
    if (Math.abs(dx) >= Math.abs(dz)) return { x: dx >= 0 ? 1 : -1, z: 0 };
    return { x: 0, z: dz >= 0 ? 1 : -1 };
  }

  /** 월드에서 칸 하나가 사라진 뒤, 주변 구조 블록의 지탱을 다시 확인해 무너뜨린다 */
  afterWorldRemoval(x: number, y: number, z: number, push: { x: number; z: number }): void {
    const seeds: [number, number, number][] = [
      [x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1],
    ];
    const bad = findUnsupported(this.sim.world, seeds);
    if (bad.length) this.collapse(bad, push);
  }

  /**
   * 쓰러지는 줄기 덩어리(g)의 잎을 모두 함께 떨어뜨리려고, 이웃 나무의 잎과 얽힌 수관을 나눈다.
   * 모든 통나무에서 잎을 따라 가장 가까운 통나무(잎 칸 수로 센 거리)를 찾아 잎마다 임자를 정하고,
   * 쓰러지는 덩어리의 통나무가 임자인 잎을 덩어리에 더한다 (이웃 나무의 임자인 잎은 그대로 선다).
   */
  private crownOf(g: number[]): number[] {
    const world = this.sim.world;
    const R = 8;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const mine = new Set<number>();
    const key = (x: number, y: number, z: number) => ((x - 100000) * 4096 + y) * 262144 + (z + 100000); // 겹치지 않는 정수 키
    for (let i = 0; i < g.length; i += 3) {
      x0 = Math.min(x0, g[i]); x1 = Math.max(x1, g[i]);
      y0 = Math.min(y0, g[i + 1]); y1 = Math.max(y1, g[i + 1]);
      z0 = Math.min(z0, g[i + 2]); z1 = Math.max(z1, g[i + 2]);
      mine.add(key(g[i], g[i + 1], g[i + 2]));
    }
    // 시작점: 영역 안의 모든 통나무 (임자 1 = 쓰러지는 덩어리, 0 = 이웃)
    const owner = new Map<number, number>();
    const queue: [number, number, number][] = [];
    for (let x = x0 - R; x <= x1 + R; x++)
      for (let y = y0 - R; y <= y1 + R; y++)
        for (let z = z0 - R; z <= z1 + R; z++) {
          if (!isLogBlock(world.getBlock(x, y, z))) continue;
          owner.set(key(x, y, z), mine.has(key(x, y, z)) ? 1 : 0);
          queue.push([x, y, z]);
        }
    // 잎은 대각선으로 이어진 것도 한 수관으로 본다 (야자수 잎은 비스듬히 뻗는다)
    const D26: number[][] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (a || b || c) D26.push([a, b, c]);
    const extra: number[] = [];
    for (let qi = 0; qi < queue.length; qi++) {
      const [x, y, z] = queue[qi];
      const o = owner.get(key(x, y, z))!;
      for (const [dx, dy, dz] of D26) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        const k = key(nx, ny, nz);
        if (owner.has(k) || !isLeafBlock(world.getBlock(nx, ny, nz))) continue;
        owner.set(k, o);
        queue.push([nx, ny, nz]);
        if (o === 1 && !mine.has(k)) extra.push(nx, ny, nz);
      }
    }
    return extra;
  }

  /** 지탱을 잃은 칸들을 덩어리별로 잔해 선박으로 떼어 낸다. 잎뿐인 덩어리는 시든다 */
  private collapse(flat: number[], push: { x: number; z: number }): void {
    for (let g of groupCells(flat)) {
      // 앞선 덩어리가 수관으로 가져간 칸은 빼고 본다
      const alive: number[] = [];
      for (let i = 0; i < g.length; i += 3) if (isStruct(this.sim.world.getBlock(g[i], g[i + 1], g[i + 2]))) alive.push(g[i], g[i + 1], g[i + 2]);
      g = alive;
      if (!g.length) continue;
      let allLeaves = true;
      for (let i = 0; i < g.length; i += 3) if (!isLeaf(this.sim.world.getBlock(g[i], g[i + 1], g[i + 2]))) allLeaves = false;
      if (allLeaves) {
        for (let i = 0; i < g.length; i += 3) this.sim.world.setBlock(g[i], g[i + 1], g[i + 2], Block.Air);
        continue;
      }
      g = [...g, ...this.crownOf(g)]; // 이웃 나무와 얽힌 수관도 이 줄기에 달린 잎은 함께 쓰러진다
      const ship = extractBody(this.sim.world, g, this.sim.nextShipId++);
      // 꼭대기가 push 쪽으로 넘어가도록 살짝 밀고 돌린다 (ω = 위 × push)
      ship.vx = push.x * 0.4;
      ship.vz = push.z * 0.4;
      ship.wx = push.z * 0.5;
      ship.wz = -push.x * 0.5;
      this.sim.ships.push(ship);
    }
  }

  /** 선박 몸체가 이어지지 않은 둘 이상으로 갈라졌으면, 작은 쪽을 잔해로 떼어 낸다 */
  splitShip(ship: Ship): void {
    ship.refresh();
    const sol = ship.solid;
    const n = sol.length / 3;
    if (n < 2) return;
    const key = (x: number, y: number, z: number) => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);
    const at = new Map<number, number>();
    for (let i = 0; i < n; i++) at.set(key(sol[i * 3], sol[i * 3 + 1], sol[i * 3 + 2]), i);
    const seen = new Uint8Array(n);
    const comps: number[][] = [];
    for (let i0 = 0; i0 < n; i0++) {
      if (seen[i0]) continue;
      const comp: number[] = [];
      const stack = [i0];
      seen[i0] = 1;
      while (stack.length) {
        const i = stack.pop()!;
        comp.push(i);
        const x = sol[i * 3], y = sol[i * 3 + 1], z = sol[i * 3 + 2];
        for (let dz = -1; dz <= 1; dz++)
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const j = at.get(key(x + dx, y + dy, z + dz));
              if (j !== undefined && !seen[j]) {
                seen[j] = 1;
                stack.push(j);
              }
            }
      }
      comps.push(comp);
    }
    if (comps.length < 2) return;
    // 조타륜이 있는 쪽(없으면 가장 큰 쪽)이 원래 선박으로 남는다
    const helmKey = ship.helm ? key(ship.helm[0], ship.helm[1], ship.helm[2]) : -1;
    let mainIdx = 0;
    comps.forEach((c, k) => {
      if (helmKey >= 0 && c.some((i) => key(sol[i * 3], sol[i * 3 + 1], sol[i * 3 + 2]) === helmKey)) mainIdx = k;
      else if (helmKey < 0 && c.length > comps[mainIdx].length) mainIdx = k;
    });
    const origin = { ...ship.localToWorld(0, 0, 0, { x: 0, y: 0, z: 0 }) };
    comps.forEach((comp, k) => {
      if (k === mainIdx) return;
      const child = new Ship(this.sim.nextShipId++);
      child.debris = true;
      const cells = comp.map((i) => [sol[i * 3], sol[i * 3 + 1], sol[i * 3 + 2]]);
      for (const [x, y, z] of cells) {
        child.body.setBlock(x, y, z, ship.body.getBlock(x, y, z));
        const dmg = ship.body.getDamage(x, y, z);
        if (dmg > 0) child.body.addDamage(x, y, z, dmg);
        ship.body.moveState(x, y, z, child.body, x, y, z); // 내용물이 있는 블록의 상태도 함께
      }
      for (const [x, y, z] of cells) ship.body.setBlock(x, y, z, Block.Air);
      child.refresh();
      child.q.copy(ship.q);
      child.updateR();
      // 로컬 원점이 부모와 같은 월드 점에 오도록 질량중심 위치를 정한다
      const R = child.R;
      child.x = origin.x + R[0] * child.comX + R[1] * child.comY + R[2] * child.comZ;
      child.y = origin.y + R[3] * child.comX + R[4] * child.comY + R[5] * child.comZ;
      child.z = origin.z + R[6] * child.comX + R[7] * child.comY + R[8] * child.comZ;
      const v = ship.velocityAt(child.x, child.y, child.z, { x: 0, y: 0, z: 0 });
      child.vx = v.x;
      child.vy = v.y;
      child.vz = v.z;
      child.wx = ship.wx;
      child.wy = ship.wy;
      child.wz = ship.wz;
      child.px = child.x;
      child.py = child.y;
      child.pz = child.z;
      child.pq.copy(child.q);
      this.sim.ships.push(child);
    });
  }

  /** 지형과 세게 부딪힌 충격을 양쪽 블록의 누적 피해로 나눈다. 약한 재료가 더 많이 상한다 */
  /**
   * 잠든 잔해가 땅 위에 축 방향으로 놓여 있으면 월드 블록으로 굳힌다.
   * 축에 맞지 않거나, 놓일 자리가 막혔거나, 굳은 뒤 지탱이 안 되면 잔해로 그대로 둔다.
   */
  trySolidify(ship: Ship): boolean {
    this.solidifying = true;
    try {
      return this.solidify(ship);
    } finally {
      this.solidifying = false;
    }
  }

  private solidify(ship: Ship): boolean {
    const R = ship.R;
    const S: number[] = [];
    const usedCol = new Set<number>();
    for (let r = 0; r < 3; r++) {
      let best = 0;
      for (let c = 1; c < 3; c++) if (Math.abs(R[r * 3 + c]) > Math.abs(R[r * 3 + best])) best = c;
      if (Math.abs(R[r * 3 + best]) < 0.985 || usedCol.has(best)) {
        ship.noSolidify = true;
        return false;
      }
      usedCol.add(best);
      for (let c = 0; c < 3; c++) S[r * 3 + c] = c === best ? Math.sign(R[r * 3 + best]) : 0;
    }
    const sol = ship.solid;
    const cells: { x: number; y: number; z: number; id: number; dmg: number; from: [number, number, number] }[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < sol.length; i += 3) {
      const lx = sol[i] + 0.5 - ship.comX, ly = sol[i + 1] + 0.5 - ship.comY, lz = sol[i + 2] + 0.5 - ship.comZ;
      const wx = Math.floor(ship.x + S[0] * lx + S[1] * ly + S[2] * lz);
      const wy = Math.floor(ship.y + S[3] * lx + S[4] * ly + S[5] * lz);
      const wz = Math.floor(ship.z + S[6] * lx + S[7] * ly + S[8] * lz);
      const cur = this.sim.world.getBlock(wx, wy, wz);
      const k = (wx * 7919 + wy) * 104729 + wz;
      if ((cur !== Block.Air && cur !== Block.Water) || seen.has(k)) {
        ship.noSolidify = true;
        return false;
      }
      seen.add(k);
      cells.push({ x: wx, y: wy, z: wz, id: rotateBlockBy(ship.body.getBlock(sol[i], sol[i + 1], sol[i + 2]), S), dmg: ship.body.getDamage(sol[i], sol[i + 1], sol[i + 2]), from: [sol[i], sol[i + 1], sol[i + 2]] });
    }
    for (const c of cells) {
      this.sim.world.setBlock(c.x, c.y, c.z, c.id);
      if (c.dmg > 0) this.sim.world.addDamage(c.x, c.y, c.z, c.dmg);
      ship.body.moveState(c.from[0], c.from[1], c.from[2], this.sim.world, c.x, c.y, c.z);
    }
    if (findUnsupported(this.sim.world, cells.map((c) => [c.x, c.y, c.z] as [number, number, number])).length) {
      for (const c of cells) {
        this.sim.world.setBlock(c.x, c.y, c.z, Block.Air); // 되돌린다: 땅에 닿지 않는다
        this.sim.world.moveState(c.x, c.y, c.z, ship.body, c.from[0], c.from[1], c.from[2]);
      }
      ship.noSolidify = true;
      return false;
    }
    this.sim.ships = this.sim.ships.filter((s) => s !== ship);
    return true;
  }
}
