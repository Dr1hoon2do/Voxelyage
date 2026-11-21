/**
 * 플레이어 시뮬레이션 (대구멍 강하의 player.js 를 바탕으로 수영·선박을 더했다).
 * DOM/Three.js 에 의존하지 않으며 고정 dt 로 호출된다.
 *
 * 선박 위에서 걷기: 플레이어는 항상 월드 좌표로 움직이고, 선박 칸과도 충돌한다.
 * 발밑이 선박이면(groundShip) 매 틱 그 선박이 움직인 만큼 같이 옮겨 준다 (움직이는 발판 방식).
 */
import { CONFIG } from './config';
import { headingOf, wrapAngle } from './math3d';
import type { Ship } from './ship';
import { Block } from './blocks';
import { waterSurface } from './water';
import type { World } from './world';

export interface PlayerState {
  id: number;
  /** 발 위치 */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  onGround: boolean;
  fly: boolean;
  inWater: boolean;
  headUnder: boolean;
  /** 발밑 선박 (0 = 없음). 서 있는 동안 vx/vz 는 선박 기준 상대 속도 */
  groundShip: number;
  /** 조타륜을 잡고 있는 선박 (0 = 없음) */
  mounted: number;
  /** 물에서 나온 직후 남은 시간(초). 이 동안은 벽을 기어오를 수 있다 */
  wetT: number;
  // 직전 틱 위치 (렌더 보간용)
  px: number;
  py: number;
  pz: number;
}

export interface PlayerInput {
  /** 우측 +1 */
  moveX: number;
  /** 전진 +1 */
  moveZ: number;
  jump: boolean;
  down: boolean;
  sprint: boolean;
  toggleFly: boolean;
  /** 조타륜에서 내리기 */
  dismount: boolean;
}

export interface PlayerContext {
  world: World;
  ships: Ship[];
  getShip(id: number): Ship | undefined;
}

export function createPlayer(id = 1, x = 0, y = 0, z = 0): PlayerState {
  return {
    id, x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    onGround: false, fly: false, inWater: false, headUnder: false, groundShip: 0, mounted: 0, wetT: 0,
    px: x, py: y, pz: z,
  };
}

export const emptyInput = (): PlayerInput => ({
  moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false,
});

const SNAP_DOWN = 0.12;
/** 걷는 중 올라설 수 있는 턱 높이. 기운 갑판은 월드 수평으로 걸으면 오르막이라 이 정도는 올라타야 안 끼인다 */
const STEP_UP = 0.4;
const HALF = CONFIG.player.width / 2;
const HEIGHT = CONFIG.player.height;
const tmp = { x: 0, y: 0, z: 0 };
const tmp2 = { x: 0, y: 0, z: 0 };

/** 발 위치 (px,py,pz) 에 몸을 두면 월드 블록이나 선박과 겹치는가 */
export function collidesAt(ctx: PlayerContext, px: number, py: number, pz: number): boolean {
  const w = ctx.world;
  const x0 = Math.floor(px - HALF), x1 = Math.floor(px + HALF);
  const y0 = Math.floor(py), y1 = Math.floor(py + HEIGHT - 0.001);
  const z0 = Math.floor(pz - HALF), z1 = Math.floor(pz + HALF);
  for (let y = y0; y <= y1; y++)
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) if (w.isSolid(x, y, z)) return true;
  for (const s of ctx.ships) {
    if (Math.hypot(px - s.x, py - s.y, pz - s.z) > s.radius + 3) continue;
    if (s.overlapsBody(px, py, pz, HALF, HEIGHT - 0.001)) return true;
  }
  return false;
}

/** 한 축으로 이동. 0.25칸씩 나눠 움직이고, 막히면 이분 탐색으로 표면에 바짝 붙는다. 막히면 true */
function moveAxis(ctx: PlayerContext, p: PlayerState, axis: 0 | 1 | 2, delta: number): boolean {
  if (delta === 0) return false;
  const steps = Math.ceil(Math.abs(delta) / 0.25);
  const st = delta / steps;
  for (let s = 0; s < steps; s++) {
    const nx = p.x + (axis === 0 ? st : 0), ny = p.y + (axis === 1 ? st : 0), nz = p.z + (axis === 2 ? st : 0);
    if (collidesAt(ctx, nx, ny, nz)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 5; i++) {
        const mid = (lo + hi) / 2;
        if (collidesAt(ctx, p.x + (axis === 0 ? st * mid : 0), p.y + (axis === 1 ? st * mid : 0), p.z + (axis === 2 ? st * mid : 0))) hi = mid;
        else lo = mid;
      }
      if (axis === 0) p.x += st * lo;
      else if (axis === 1) p.y += st * lo;
      else p.z += st * lo;
      return true;
    }
    p.x = nx;
    p.y = ny;
    p.z = nz;
  }
  return false;
}

/**
 * 수평 이동 + 스텝업. 막혔고 땅에 서 있었다면, STEP_UP 만큼 올린 자리에서 같은 이동을 다시 시도해
 * 더 멀리 갈 수 있으면 그 위로 올라타고 바닥에 다시 붙는다.
 */
function moveHoriz(ctx: PlayerContext, p: PlayerState, axis: 0 | 2, delta: number, canStep: boolean): boolean {
  const x = p.x, y = p.y, z = p.z;
  const blocked = moveAxis(ctx, p, axis, delta);
  if (!blocked || !canStep) return blocked;
  const bx = p.x, bz = p.z;
  const moved1 = Math.abs(axis === 0 ? bx - x : bz - z);
  p.x = x;
  p.y = y + STEP_UP;
  p.z = z;
  if (collidesAt(ctx, p.x, p.y, p.z)) {
    p.x = bx;
    p.y = y;
    p.z = bz;
    return true;
  }
  const blocked2 = moveAxis(ctx, p, axis, delta);
  const moved2 = Math.abs(axis === 0 ? p.x - x : p.z - z);
  if (blocked2 && moved2 <= moved1 + 1e-4) {
    p.x = bx;
    p.y = y;
    p.z = bz;
    return true;
  }
  moveAxis(ctx, p, 1, -STEP_UP); // 올라선 자리의 바닥에 다시 붙는다
  return false;
}

/** (x,y,z) 가 물속인가. 선체 안쪽(건조 영역)은 물이 아니다 */
export function inWater(ctx: PlayerContext, x: number, y: number, z: number): boolean {
  if (ctx.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) !== Block.Water) return false;
  for (const s of ctx.ships) if (s.isDryWorld(x, y, z)) return false;
  return true;
}

/** 발밑 선박이 이번 틱에 움직인 만큼 플레이어를 옮긴다 (위치와 시선 방향) */
export function carryPlayer(ctx: PlayerContext, p: PlayerState): void {
  if (!p.groundShip) return;
  const s = ctx.getShip(p.groundShip);
  if (!s) {
    p.groundShip = 0;
    return;
  }
  const rel = s.pq.rotateInv(p.x - s.px, p.y - s.py, p.z - s.pz, tmp);
  const now = s.q.rotate(rel.x, rel.y, rel.z, tmp2);
  p.x = s.x + now.x;
  p.y = s.y + now.y;
  p.z = s.z + now.z;
  p.yaw += wrapAngle(headingOf(s.q) - headingOf(s.pq));
}

export function stepPlayer(ctx: PlayerContext, p: PlayerState, input: PlayerInput, dt: number): void {
  const C = CONFIG.player;
  if (input.toggleFly) {
    p.fly = !p.fly;
    p.vy = 0;
    if (p.fly) p.mounted = 0;
  }

  // ---- 조타륜을 잡은 상태: 선박을 조종하고 키 자리에 고정된다 ----
  if (p.mounted) {
    const ship = ctx.getShip(p.mounted);
    if (!ship || !ship.helm || input.dismount) {
      if (ship) ship.steer = 0;
      p.mounted = 0;
    } else {
      const S = CONFIG.ship;
      ship.throttle = Math.max(S.throttleMin, Math.min(1, ship.throttle + input.moveZ * S.throttleRate * dt));
      ship.steer = input.moveX;
      const [hx, hy, hz] = ship.helm;
      // 조타륜 오른쪽 옆에 선다 (돛대가 정면을 가리지 않는다)
      const w = ship.localToWorld(hx + 2.1, hy + 0.01, hz + 0.5, tmp);
      p.x = w.x;
      p.y = w.y;
      p.z = w.z;
      p.vx = p.vy = p.vz = 0;
      p.onGround = true;
      p.groundShip = ship.id;
      p.inWater = p.headUnder = false;
      return;
    }
  }

  // 선박이 밀고 들어와 몸이 끼었다면 위로 빼낸다
  if (collidesAt(ctx, p.x, p.y, p.z)) {
    for (let i = 0; i < 14 && collidesAt(ctx, p.x, p.y, p.z); i++) p.y += 0.1;
  }

  const wasGround = p.onGround;
  const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
  const mf = input.moveZ, mr = input.moveX;
  let wx = -sinY * mf + cosY * mr, wz = -cosY * mf - sinY * mr;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) {
    wx /= wl;
    wz /= wl;
  }

  const wet = !p.fly && inWater(ctx, p.x, p.y + 0.4, p.z);
  const head = inWater(ctx, p.x, p.y + C.eye, p.z);
  p.inWater = wet;
  p.headUnder = head;
  p.wetT = wet ? 0.5 : Math.max(0, p.wetT - dt);

  let speed = input.sprint ? C.sprint : C.walk;
  if (p.fly) speed = input.sprint ? C.flySprint : C.fly;
  if (wet) speed *= C.swim.speedMul;
  const acc = wet ? C.swim.accel : p.onGround || p.fly ? C.groundAccel : C.airAccel;
  const k = Math.min(1, acc * dt);
  p.vx += (wx * speed - p.vx) * k;
  p.vz += (wz * speed - p.vz) * k;

  if (p.fly) {
    p.vy = ((input.jump ? 1 : 0) - (input.down ? 1 : 0)) * speed * 0.8;
  } else if (wet) {
    let target: number;
    if (input.jump) target = C.swim.up;
    else if (input.down) target = -C.swim.down;
    else {
      // 아무것도 누르지 않으면 수면으로 떠올라 가슴 높이쯤에서 균형을 잡는다
      const S = waterSurface(ctx.world, p.x, p.y + 0.4, p.z);
      target = Math.max(-C.swim.sink * 2, Math.min(C.swim.floatUp * 1.5, (S - 1 - p.y) * 4));
    }
    p.vy += (target - p.vy) * Math.min(1, 6 * dt);
    if (input.jump && !head) p.vy = Math.max(p.vy, C.swim.hop);
  } else {
    p.vy = Math.max(-C.maxFall, p.vy - C.gravity * dt);
    if (input.jump && p.onGround) p.vy = C.jump;
  }

  // 발밑 청크가 아직 없으면 떨어지지 않고 기다린다
  if (!ctx.world.hasChunkAt(p.x, p.y, p.z)) {
    p.vy = 0;
    return;
  }

  const canStep = wasGround && !wet && !p.fly && p.vy <= 0 && !input.jump;
  const bx = moveHoriz(ctx, p, 0, p.vx * dt, canStep);
  if (bx) p.vx = 0;
  const bz = moveHoriz(ctx, p, 2, p.vz * dt, canStep);
  if (bz) p.vz = 0;
  // 물에서 벽(뭍·선체 가장자리)에 막히면 기어오른다. 물 밖으로 나온 직후에도 벽에 붙어 있으면 이어서 오른다
  if (p.wetT > 0 && (bx || bz) && Math.abs(mf) + Math.abs(mr) > 0.1) p.vy = Math.max(p.vy, C.swim.climb);

  p.onGround = false;
  const vyBefore = p.vy;
  let dy = p.vy * dt;
  // 지면 흡착: 직전 틱에 땅(선박 갑판 포함)에 서 있었다면 짧은 거리는 붙어 내려간다.
  // 출렁이는 갑판이 중력보다 빨리 멀어져도 공중으로 떠 버리지 않는다.
  if (wasGround && !wet && !p.fly && !input.jump && p.vy <= 0) dy = Math.min(dy, -SNAP_DOWN);
  if (moveAxis(ctx, p, 1, dy)) {
    if (vyBefore < 0) p.onGround = true;
    p.vy = 0;
  }

  // 발밑이 선박인지 확인
  let ground: Ship | undefined;
  if (p.onGround) {
    for (const s of ctx.ships) {
      if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) > s.radius + 3) continue;
      if (s.overlapsBody(p.x, p.y - 0.08, p.z, HALF, 0.07)) {
        ground = s;
        break;
      }
    }
  }
  const prev = p.groundShip;
  p.groundShip = ground ? ground.id : 0;
  if (prev !== p.groundShip) {
    // 선박 기준 상대 속도 ↔ 월드 속도 전환
    const from = prev ? ctx.getShip(prev) : undefined;
    if (from) {
      p.vx += from.vx;
      p.vy += from.vy;
      p.vz += from.vz;
    }
    if (ground) {
      p.vx -= ground.vx;
      p.vz -= ground.vz;
    }
  }
}

/** 칸 하나(월드 AABB)가 플레이어 몸과 겹치는가 (블록 설치 금지 판정) */
export function playerOverlapsBox(p: PlayerState, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  return p.x + HALF > x0 && p.x - HALF < x1 && p.y + HEIGHT > y0 && p.y < y1 && p.z + HALF > z0 && p.z - HALF < z1;
}

