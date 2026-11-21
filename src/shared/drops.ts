/**
 * 바닥에 떨어진 아이템 더미.
 * 블록을 부수면 재료가 더미로 떨어지고, 플레이어가 상호작용 버튼으로 주워야 가방에 들어간다.
 *
 * 더미는 월드 좌표에서 중력으로 떨어지고, 지형 위에 얹히며, 물에서는 수면에 뜬다.
 * 선박 위에 떨어지면 그 선박에 붙어서 선박과 함께 움직인다 (선박 로컬 좌표를 가진다).
 * 같은 종류가 가까이 있으면 하나의 더미로 합쳐진다.
 */
import { BLOCK_SOLID, Block } from './blocks';
import { CONFIG } from './config';
import type { Ship } from './ship';
import type { World } from './world';
import { waterSurface } from './water';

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
  /** 붙어 있는 선박 id (0 = 월드) */
  ship: number;
  lx: number;
  ly: number;
  lz: number;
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

export const DROP_REST = 0.12; // 바닥 위에 얹힌 더미 중심의 높이
export const DROP_LIFETIME = 900; // 초
const MAX_DROPS = 600;
const MERGE_DIST = 0.9;

export interface DropEnv {
  world: World;
  ships: Ship[];
  getShip(id: number): Ship | undefined;
}

const solidAt = (world: World, x: number, y: number, z: number): boolean => {
  const id = world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
  return id > 0 && BLOCK_SOLID[id] === 1;
};
const v3 = { x: 0, y: 0, z: 0 };

/** 더미 하나를 한 틱 진행. 지워야 하면 false */
export function stepDrop(d: Drop, dt: number, env: DropEnv): boolean {
  d.age += dt;
  if (d.age > DROP_LIFETIME || d.n <= 0) return false;
  const world = env.world;

  // 선박에 붙어 있으면 선박을 따라간다
  if (d.ship) {
    const s = env.getShip(d.ship);
    if (!s || s.solid.length === 0) {
      d.ship = 0;
    } else {
      // 바로 아래 칸이 사라졌으면 떨어진다
      if (!s.isSolidCell(Math.floor(d.lx), Math.floor(d.ly - DROP_REST - 0.05), Math.floor(d.lz))) {
        s.velocityAt(d.x, d.y, d.z, v3);
        d.vx = v3.x;
        d.vy = v3.y;
        d.vz = v3.z;
        d.ship = 0;
      } else {
        // 선박이 기울어 칸 속으로 파묻히면 위로 올린다
        let guard = 0;
        while (s.isSolidCell(Math.floor(d.lx), Math.floor(d.ly), Math.floor(d.lz)) && guard++ < 4) d.ly = Math.floor(d.ly) + 1 + DROP_REST;
        s.localToWorld(d.lx, d.ly, d.lz, v3);
        d.x = v3.x;
        d.y = v3.y;
        d.z = v3.z;
        return true;
      }
    }
  }

  // 로드되지 않은 곳에서는 멈춰 기다린다
  if (world.getBlock(Math.floor(d.x), Math.floor(d.y), Math.floor(d.z)) === -1) return true;

  const inWater = world.getBlock(Math.floor(d.x), Math.floor(d.y), Math.floor(d.z)) === Block.Water;
  if (inWater) {
    const S = waterSurface(world, d.x, d.y, d.z);
    // 수면 쪽으로 떠오르고, 수면에서는 가볍게 흔들린다
    const target = S - 0.1;
    d.vy += (target - d.y) * 14 * dt;
    const k = Math.exp(-dt * 4);
    d.vy *= k;
    d.vx *= k;
    d.vz *= k;
  } else {
    d.vy -= CONFIG.ship.gravity * 1.2 * dt;
  }

  // 수평 이동 (벽에 막히면 그 축은 멈춘다)
  const nx = d.x + d.vx * dt;
  if (solidAt(world, nx, d.y + 0.1, d.z)) d.vx = 0;
  else d.x = nx;
  const nz = d.z + d.vz * dt;
  if (solidAt(world, d.x, d.y + 0.1, nz)) d.vz = 0;
  else d.z = nz;

  // 수직 이동과 착지
  let ny = d.y + d.vy * dt;
  if (d.vy <= 0) {
    // 지형
    if (solidAt(world, d.x, ny - DROP_REST, d.z)) {
      ny = Math.floor(ny - DROP_REST) + 1 + DROP_REST;
      d.vy = 0;
      const f = Math.exp(-dt * 10);
      d.vx *= f;
      d.vz *= f;
    } else {
      // 선박 위
      for (const s of env.ships) {
        if (s.solid.length === 0) continue;
        s.worldToLocal(d.x, ny - DROP_REST, d.z, v3);
        if (v3.x < s.minX - 1 || v3.x > s.maxX + 2 || v3.z < s.minZ - 1 || v3.z > s.maxZ + 2 || v3.y < s.minY - 1 || v3.y > s.maxY + 2) continue;
        if (!s.isSolidCell(Math.floor(v3.x), Math.floor(v3.y), Math.floor(v3.z))) continue;
        // 칸 위에 앉는다
        const cellTop = Math.floor(v3.y) + 1;
        if (s.isSolidCell(Math.floor(v3.x), cellTop, Math.floor(v3.z))) continue; // 위도 막혔으면 벽 옆면: 붙지 않는다
        d.ship = s.id;
        s.worldToLocal(d.x, ny, d.z, v3);
        d.lx = v3.x;
        d.lz = v3.z;
        d.ly = cellTop + DROP_REST;
        s.localToWorld(d.lx, d.ly, d.lz, v3);
        d.x = v3.x;
        d.y = v3.y;
        d.z = v3.z;
        d.vx = d.vy = d.vz = 0;
        return true;
      }
    }
  } else if (solidAt(world, d.x, ny + 0.1, d.z)) {
    d.vy = 0;
    ny = d.y;
  }
  d.y = ny;
  return true;
}

/** 가까운 같은 종류 더미를 합친다 (같은 곳에 붙어 있는 것끼리만) */
export function mergeDrops(drops: Drop[]): void {
  for (let i = 0; i < drops.length; i++) {
    const a = drops[i];
    if (a.n <= 0) continue;
    for (let j = i + 1; j < drops.length; j++) {
      const b = drops[j];
      if (b.n <= 0 || b.item !== a.item || b.ship !== a.ship) continue;
      if (Math.abs(a.vy) > 0.5 || Math.abs(b.vy) > 0.5) continue; // 떨어지는 중에는 합치지 않는다
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > MERGE_DIST) continue;
      a.n += b.n;
      a.age = Math.min(a.age, b.age);
      b.n = 0;
    }
  }
}

export const dropLimit = (): number => MAX_DROPS;
