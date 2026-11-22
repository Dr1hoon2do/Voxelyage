/**
 * 플레이어 시뮬레이션 (대구멍 강하의 player.js 를 바탕으로 수영·선박을 더했다).
 * DOM/Three.js 에 의존하지 않으며 고정 dt 로 호출된다.
 *
 * 선박 위에서 걷기: 플레이어는 항상 월드 좌표로 움직이고, 선박 칸과도 충돌한다.
 * 발밑이 선박이면(groundShip) 매 틱 그 선박이 움직인 만큼 같이 옮겨 준다 (움직이는 발판 방식).
 */
import { CONFIG } from './config';
import { capsuleCellDist2, yawTwist } from './math3d';
import type { V3 } from './math3d';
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
  /** 짐 무게로 줄어든 속도·점프 배율 (인벤토리에서 매 틱 정해진다) */
  speedMul: number;
  jumpMul: number;
  /** 몸무게 + 짐 (kg). 올라선 구조물에 무게로 가해진다 (매 틱 정해진다) */
  mass: number;
  /** 다음 타격까지 남은 시간(초) */
  swingCd: number;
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
    onGround: false, fly: false, inWater: false, headUnder: false, groundShip: 0, mounted: 0, wetT: 0, speedMul: 1, jumpMul: 1, mass: CONFIG.player.bodyMass, swingCd: 0,
    px: x, py: y, pz: z,
  };
}

export const emptyInput = (): PlayerInput => ({
  moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false,
});

const SNAP_DOWN = 0.12;
/** 구조물 위(로컬 좌표계)에서의 지면 흡착 거리 */
const SNAP_DOWN_SHIP = 0.3;
/** 수직 이동에서 선박과의 충돌 반경을 줄이는 폭. 살짝 기운 선체 벽을 따라 오를 때 미세하게 파고들어 막히는 것을 막는다 */
const SKIN = 0.012;
/** 몸이 구조물에 가하는 반작용 가속도의 상한 (m/s²) */
const REACT_MAX_ACC = 60;
/** 사람이 벽처럼 선 구조물을 밀 수 있는 가속도 (m/s²): 75kg 이면 약 300N */
const PUSH_ACC = 4;
/** 이 기울기(tan) 보다 가파른 구조물 면에서는 미끄러진다 (약 50°) */
const SLOPE_TAN = Math.tan((50 * Math.PI) / 180);
/** 걷는 중 올라설 수 있는 턱 높이. 기운 갑판은 월드 수평으로 걸으면 오르막이라 이 정도는 올라타야 안 끼인다 */
const STEP_UP = 0.4;
const HALF = CONFIG.player.width / 2;
const HEIGHT = CONFIG.player.height;
const tmp = { x: 0, y: 0, z: 0 };
const tmp2 = { x: 0, y: 0, z: 0 };

/** 발 위치 (px,py,pz) 에 몸을 두면 월드 블록이나 선박과 겹치는가 */
export function collidesAt(ctx: PlayerContext, px: number, py: number, pz: number, skin = 0, except?: Ship): boolean {
  const w = ctx.world;
  const x0 = Math.floor(px - HALF), x1 = Math.floor(px + HALF);
  const y0 = Math.floor(py), y1 = Math.floor(py + HEIGHT - 0.001);
  const z0 = Math.floor(pz - HALF), z1 = Math.floor(pz + HALF);
  // 몸은 똑바로 선 캡슐이다 (칸마다 중심축과의 거리로 판정)
  const r = HALF - skin, r2 = (r - 1e-4) * (r - 1e-4), h = HEIGHT - 0.001;
  for (let y = y0; y <= y1; y++)
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) if (w.isSolid(x, y, z) && capsuleCellDist2(px, py, pz, r, h, x, y, z) < r2) return true;
  for (const s of ctx.ships) {
    if (s === except) continue;
    if (Math.hypot(px - s.x, py - s.y, pz - s.z) > s.radius + 3) continue;
    if (s.overlapsBody(px, py, pz, HALF - skin, HEIGHT - 0.001)) return true;
  }
  return false;
}

type Pos = { x: number; y: number; z: number };
type Collide = (x: number, y: number, z: number) => boolean;

/** 한 축으로 이동. 0.25칸씩 나눠 움직이고, 막히면 이분 탐색으로 표면에 바짝 붙는다. 막히면 true. 어느 좌표계에서든 쓴다 */
function moveAxisG(pos: Pos, col: Collide, axis: 0 | 1 | 2, delta: number): boolean {
  if (delta === 0) return false;
  const steps = Math.ceil(Math.abs(delta) / 0.25);
  const st = delta / steps;
  for (let s = 0; s < steps; s++) {
    const nx = pos.x + (axis === 0 ? st : 0), ny = pos.y + (axis === 1 ? st : 0), nz = pos.z + (axis === 2 ? st : 0);
    if (col(nx, ny, nz)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 5; i++) {
        const mid = (lo + hi) / 2;
        if (col(pos.x + (axis === 0 ? st * mid : 0), pos.y + (axis === 1 ? st * mid : 0), pos.z + (axis === 2 ? st * mid : 0))) hi = mid;
        else lo = mid;
      }
      if (axis === 0) pos.x += st * lo;
      else if (axis === 1) pos.y += st * lo;
      else pos.z += st * lo;
      return true;
    }
    pos.x = nx;
    pos.y = ny;
    pos.z = nz;
  }
  return false;
}

/**
 * 수평 이동 + 스텝업. 막혔고 땅에 서 있었다면, STEP_UP 만큼 올린 자리에서 같은 이동을 다시 시도해
 * 더 멀리 갈 수 있으면 그 위로 올라타고 바닥에 다시 붙는다.
 */
function moveHorizG(pos: Pos, col: Collide, axis: 0 | 2, delta: number, canStep: boolean): boolean {
  const x = pos.x, y = pos.y, z = pos.z;
  const blocked = moveAxisG(pos, col, axis, delta);
  if (!blocked || !canStep) return blocked;
  const bx = pos.x, bz = pos.z;
  const moved1 = Math.abs(axis === 0 ? bx - x : bz - z);
  pos.x = x;
  pos.y = y + STEP_UP;
  pos.z = z;
  if (col(pos.x, pos.y, pos.z)) {
    pos.x = bx;
    pos.y = y;
    pos.z = bz;
    return true;
  }
  const blocked2 = moveAxisG(pos, col, axis, delta);
  const moved2 = Math.abs(axis === 0 ? pos.x - x : pos.z - z);
  if (blocked2 && moved2 <= moved1 + 1e-4) {
    pos.x = bx;
    pos.y = y;
    pos.z = bz;
    return true;
  }
  moveAxisG(pos, col, 1, -STEP_UP); // 올라선 자리의 바닥에 다시 붙는다
  return false;
}

/**
 * 몸이 블록에 끼었을 때 빼낸다. 위로 한참 올려 버리면(블록 맨 위로 순간이동) 안 되므로
 * 먼저 가까운 옆자리를 찾고, 없을 때만 조금(0.4) 올린다.
 */
function unstuck(pos: Pos, col: Collide): void {
  if (!col(pos.x, pos.y, pos.z)) return;
  // 바닥에 살짝(≤0.12) 파묻힌 경우(기운 면 위에 내려앉았을 때 등)는 그만큼만 올린다. 옆으로 밀면 순간이동처럼 튄다
  const y0 = pos.y;
  for (let i = 1; i <= 4; i++) {
    pos.y = y0 + i * 0.03;
    if (!col(pos.x, pos.y, pos.z)) return;
  }
  pos.y = y0;
  for (const r of [0.08, 0.16, 0.26, 0.4, 0.55]) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const nx = pos.x + Math.cos(a) * r, nz = pos.z + Math.sin(a) * r;
      if (!col(nx, pos.y, nz)) {
        pos.x = nx;
        pos.z = nz;
        return;
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    pos.y += 0.1;
    if (!col(pos.x, pos.y, pos.z)) return;
  }
}

/** (x,y,z) 가 물속인가. 선체 안쪽(건조 영역)은 물이 아니다 */
export function inWater(ctx: PlayerContext, x: number, y: number, z: number): boolean {
  if (ctx.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) !== Block.Water) return false;
  for (const s of ctx.ships) if (s.isDryWorld(x, y, z)) return false;
  return true;
}

/**
 * 구조물이 많이 누웠는가 (로컬 위쪽이 월드 위쪽에서 70° 넘게 벌어짐).
 * 이런 구조물 위에서는 로컬 좌표계 이동이 성립하지 않는다: 로컬의 "아래"가 월드의 옆이라 서지도 걷지도 못한다.
 * (물에 뜬 쓰러진 나무가 이 경우다.) 그래서 월드 좌표계에서 움직이되, 발밑 구조물을 따라 옮겨 가는 것만 유지한다.
 * 이때 vx/vy/vz 는 구조물 기준 상대 속도(월드 축)다.
 */
const FRAME_MIN_UP = Math.cos((70 * Math.PI) / 180);
const tiltedFrame = (ship: Ship): boolean => ship.dirToWorld(0, 1, 0, tmp).y < FRAME_MIN_UP;

/** 배 위에서 갑판을 떠나 월드 속도로 돌아간다 (로컬 상대 속도 → 월드 속도) */
function leaveShip(p: PlayerState, ship: Ship): void {
  if (tiltedFrame(ship)) {
    const sv = ship.velocityAt(p.x, p.y, p.z, tmp2);
    p.vx += sv.x;
    p.vy += sv.y;
    p.vz += sv.z;
    p.groundShip = 0;
    return;
  }
  const v = ship.dirToWorld(p.vx, p.vy, p.vz, tmp);
  const sv = ship.velocityAt(p.x, p.y, p.z, tmp2);
  p.vx = v.x + sv.x;
  p.vy = v.y + sv.y;
  p.vz = v.z + sv.z;
  p.groundShip = 0;
}

/**
 * 배 위에 서 있는 동안의 이동. 플레이어를 선박 로컬 좌표계에서 움직인다:
 * 중력은 갑판 기준 아래, 걷기는 갑판 평면 위, 충돌은 로컬 복셀 격자 그대로.
 * 그래서 배가 얼마나 기울어도 갑판은 평평하고 벽은 수직이라 발이 끼지 않고 기운 벽에 부딪혀도 튀지 않는다.
 * 이 동안 vx/vy/vz 는 로컬 축 기준 상대 속도다.
 */
function stepOnShip(ctx: PlayerContext, p: PlayerState, input: PlayerInput, dt: number, ship: Ship): void {
  const C = CONFIG.player;
  const l = { ...ship.worldToLocal(p.x, p.y, p.z, tmp) };
  const own: Collide = (x, y, z) => ship.overlapsLocal(x, y, z, HALF, HEIGHT - 0.001);
  // 배 위에서도 월드 블록(굳은 구조물, 해안)과 다른 선박에는 부딪혀야 한다: 로컬 → 월드 → 충돌 판정.
  // 이미 겹쳐 있는 상태(선체가 땅에 파묻힌 곳 등)에서는 이번 틱만 무시해서 갑판에 갇히지 않게 한다.
  const outside = (x: number, y: number, z: number): boolean => {
    const w = ship.localToWorld(x, y, z, tmp2);
    return collidesAt(ctx, w.x, w.y, w.z, 0, ship);
  };
  const useOutside = !own(l.x, l.y, l.z) && !outside(l.x, l.y, l.z);
  const col: Collide = useOutside ? (x, y, z) => own(x, y, z) || outside(x, y, z) : own;
  // 끼임 판정은 SKIN 만큼 좁은 몸으로: 월드에서 착지할 때 벽면에 살짝 닿은 채 내려앉으므로, 같은 몸으로 보면 바로 옆으로 밀려나 발판을 잃는다
  unstuck(l, (x, y, z) => ship.overlapsLocal(x, y, z, HALF - SKIN, HEIGHT - 0.001));

  // 월드 기준 이동 의도를 갑판 평면(로컬 xz) 위의 방향으로 옮긴다
  const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
  const sx = -sinY * input.moveZ + cosY * input.moveX, sz = -cosY * input.moveZ - sinY * input.moveX;
  const mag = Math.min(1, Math.hypot(sx, sz));
  let tx = 0, tz = 0;
  if (mag > 0) {
    const d = ship.dirToLocal(sx, 0, sz, tmp2);
    const n = Math.hypot(d.x, d.z);
    if (n > 1e-6) {
      const speed = (input.sprint ? C.sprint : C.walk) * p.speedMul;
      tx = (d.x / n) * mag * speed;
      tz = (d.z / n) * mag * speed;
    }
  }
  const wasGround = p.onGround;
  const v0x = p.vx, v0y = p.vy, v0z = p.vz;
  // 기울기: 구조물이 마찰각보다 가파르게 기울면 발이 붙어 있지 못하고 미끄러진다.
  // 로컬 좌표에서는 갑판이 늘 평평하니, 월드 중력을 로컬로 옮겨 갑판 면을 따르는 성분을 직접 준다
  const gl = ship.dirToLocal(0, -1, 0, tmp2);
  const gh = Math.hypot(gl.x, gl.z);
  const steep = wasGround && gh > 1e-6 && gh > SLOPE_TAN * -gl.y;
  let k = Math.min(1, (wasGround ? C.groundAccel : C.airAccel) * dt);
  if (steep) {
    // 미끄러운 경사: 오르막 쪽으로는 걸어 오를 수 없지만, 옆이나 내리막으로는 걸을 수 있다 (아예 못 움직이면 갇힌다)
    const up = -(tx * gl.x + tz * gl.z) / gh; // 오르막 방향 속도 성분
    if (up > 0) {
      tx += (gl.x / gh) * up;
      tz += (gl.z / gh) * up;
    }
    k *= mag > 0 ? 0.5 : 0; // 가만히 있으면 마찰 없이 미끄러진다
    const a = C.gravity * (gh + SLOPE_TAN * gl.y); // gl.y 는 위쪽이 음수이므로 마찰 성분을 뺀다
    p.vx += (gl.x / gh) * a * dt;
    p.vz += (gl.z / gh) * a * dt;
  }
  p.vx += (tx - p.vx) * k;
  p.vz += (tz - p.vz) * k;
  p.vy = Math.max(-C.maxFall, p.vy - C.gravity * dt);
  if (input.jump && wasGround) p.vy = C.jump * p.jumpMul;

  const canStep = wasGround && p.vy <= 0 && !input.jump;
  if (moveHorizG(l, col, 0, p.vx * dt, canStep)) p.vx = 0;
  if (moveHorizG(l, col, 2, p.vz * dt, canStep)) p.vz = 0;

  p.onGround = false;
  const vyBefore = p.vy;
  let dy = p.vy * dt;
  // 지면 흡착. 월드에서 기운 구조물에 내려앉으면 월드에서 똑바로 선 캡슐은 로컬 갑판에서 r(1-cosθ)(≤0.2m) 떠 있게 된다.
  // 흡착 거리가 그보다 짧으면 이 틱에 붙지 못해 월드로 떨어지길 반복하며 뚝뚝 끊겨 미끄러진다
  if (wasGround && !input.jump && p.vy <= 0) dy = Math.min(dy, -SNAP_DOWN_SHIP);
  if (moveAxisG(l, col, 1, dy)) {
    if (vyBefore < 0) p.onGround = true;
    p.vy = 0;
  }

  const w = ship.localToWorld(l.x, l.y, l.z, tmp);
  p.x = w.x;
  p.y = w.y;
  p.z = w.z;
  // 작용·반작용: 서 있는 동안 몸의 무게가 구조물을 누르고, 걷고 뛰며 속도를 바꾼 만큼 구조물이 반대로 밀린다
  if (wasGround || p.onGround) {
    const S = CONFIG.ship;
    const m = p.mass / S.massUnitKg;
    let fx = 0, fy = 0, fz = 0;
    if (wasGround) {
      const a = ship.dirToWorld((p.vx - v0x) / dt, (p.vy - v0y) / dt, (p.vz - v0z) / dt, tmp2);
      const al = Math.hypot(a.x, a.y, a.z);
      const s = al > REACT_MAX_ACC ? REACT_MAX_ACC / al : 1;
      fx = -m * a.x * s;
      fy = -m * a.y * s;
      fz = -m * a.z * s;
    }
    if (p.onGround) fy -= m * S.gravity;
    ship.pushForce(p.x, p.y, p.z, fx, fy, fz);
  }
  // 갑판을 떠났다 (점프, 가장자리 밖): 월드 속도로 돌아가 월드에서 계속 움직인다
  if (!p.onGround) leaveShip(p, ship);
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
  p.yaw += yawTwist(s.q, s.pq); // 구르거나 기울어도 시선은 수직축 회전만 따라간다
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
      // 조타륜이 보는 방향의 반대쪽(바퀴 뒤)에 선다. 막혀 있으면 옆, 앞 순서
      const seat = ship.helmSeat({ x: 0, y: 0, z: 0 })!;
      const w = ship.localToWorld(seat.x, seat.y, seat.z, tmp);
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

  // ---- 배 위에 서 있으면 배 로컬 좌표계에서 움직인다 ----
  const onShip = p.groundShip ? ctx.getShip(p.groundShip) : undefined;
  if (p.groundShip && !onShip) p.groundShip = 0;
  // 많이 누운 구조물 위: 월드 좌표계에서 계속 (속도는 구조물 기준 상대값)
  const relShip = onShip && tiltedFrame(onShip) && !p.fly && !inWater(ctx, p.x, p.y + 0.8, p.z) ? onShip : undefined;
  if (onShip && !relShip) {
    // 물에 잠긴 깊이가 허리(0.4m)를 넘어도 가슴(0.8m) 전까지는 그대로 구조물 위에서 걷는다.
    // 수면 근처에 떠서 출렁이는 잔해 위에서 매 틱 헤엄 ↔ 서 있기를 오가며 떠는 것을 막는 여유(히스테리시스)다
    if (!p.fly && !inWater(ctx, p.x, p.y + 0.8, p.z)) {
      p.inWater = false;
      p.headUnder = inWater(ctx, p.x, p.y + C.eye, p.z);
      p.wetT = Math.max(0, p.wetT - dt);
      stepOnShip(ctx, p, input, dt, onShip);
      return;
    }
    leaveShip(p, onShip); // 물에 잠겼거나 날기 시작했다: 월드에서 계속
  }

  // 몸이 블록에 끼었다면 빼낸다 (옆으로 먼저, 위로는 조금만)
  unstuck(p, (x, y, z) => collidesAt(ctx, x, y, z));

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

  let speed = (input.sprint ? C.sprint : C.walk) * p.speedMul;
  if (p.fly) speed = input.sprint ? C.flySprint : C.fly;
  if (wet) speed *= C.swim.speedMul;
  const acc = wet ? C.swim.accel : p.onGround || p.fly ? C.groundAccel : C.airAccel;
  let k = Math.min(1, acc * dt);
  // 마찰각보다 가파른 구조물 면에 닿아 있다: 면을 따라 미끄러지고, 오르막으로는 걸어 오를 수 없다
  const slope = !p.fly && !wet ? steepContact(ctx, p) : null;
  let twx = wx * speed, twz = wz * speed;
  let sn: { x: number; y: number; z: number } | null = null;
  if (slope) {
    sn = { x: slope.x, y: slope.y, z: slope.z };
    const h = Math.hypot(sn.x, sn.z);
    if (h > 1e-6) {
      const up = -(twx * sn.x + twz * sn.z) / h; // 오르막 방향 성분 (법선의 수평 성분은 내리막을 향한다)
      if (up > 0) {
        twx += (sn.x / h) * up;
        twz += (sn.z / h) * up;
      }
    }
    k *= wl > 0 ? 0.5 : 0; // 가만히 있으면 마찰 없이 미끄러진다
  }
  p.vx += (twx - p.vx) * k;
  p.vz += (twz - p.vz) * k;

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
  } else if (sn) {
    // 면을 따르는 중력 성분만 속도에 더하고, 면 안으로 파고드는 속도는 없앤다 (위치를 밀어내지 않고 속도로 미끄러진다)
    p.vx += C.gravity * sn.y * sn.x * dt;
    p.vy += C.gravity * (sn.y * sn.y - 1) * dt;
    p.vz += C.gravity * sn.y * sn.z * dt;
    const dn = p.vx * sn.x + p.vy * sn.y + p.vz * sn.z;
    if (dn < 0) {
      p.vx -= dn * sn.x;
      p.vy -= dn * sn.y;
      p.vz -= dn * sn.z;
    }
    if (input.jump && p.onGround) p.vy = C.jump * p.jumpMul;
  } else {
    p.vy = Math.max(-C.maxFall, p.vy - C.gravity * dt);
    if (input.jump && p.onGround) p.vy = C.jump * p.jumpMul;
  }

  // 발밑 청크가 아직 없으면 떨어지지 않고 기다린다
  if (!ctx.world.hasChunkAt(p.x, p.y, p.z)) {
    p.vy = 0;
    return;
  }

  const canStep = wasGround && !wet && !p.fly && p.vy <= 0 && !input.jump && !(sn && sn.y > 0.15); // 가파른 경사는 계단처럼 오르지 못한다 (거의 수직인 벽 가장자리는 턱으로 오른다)
  const wcol: Collide = (x, y, z) => collidesAt(ctx, x, y, z);
  const vcol: Collide = (x, y, z) => collidesAt(ctx, x, y, z, SKIN);
  const bx = moveHorizG(p, wcol, 0, p.vx * dt, canStep);
  if (bx) p.vx = 0;
  const bz = moveHorizG(p, wcol, 2, p.vz * dt, canStep);
  if (bz) p.vz = 0;
  if ((bx || bz) && !p.fly) pushBlockingShips(ctx, p, bx ? wx : 0, bz ? wz : 0);
  // 물에서 벽(뭍·선체 가장자리)에 막히면 기어오른다. 물 밖으로 나온 직후에도 벽에 붙어 있으면 이어서 오른다
  if (p.wetT > 0 && (bx || bz) && Math.abs(mf) + Math.abs(mr) > 0.1) p.vy = Math.max(p.vy, C.swim.climb);

  p.onGround = false;
  const vyBefore = p.vy;
  let dy = p.vy * dt;
  // 지면 흡착: 직전 틱에 땅(선박 갑판 포함)에 서 있었다면 짧은 거리는 붙어 내려간다.
  // 출렁이는 갑판이 중력보다 빨리 멀어져도 공중으로 떠 버리지 않는다.
  if (wasGround && !wet && !p.fly && !input.jump && p.vy <= 0 && !sn) dy = Math.min(dy, -SNAP_DOWN);
  if (moveAxisG(p, vcol, 1, dy)) {
    if (vyBefore < 0 || sn) p.onGround = true; // 가파른 면에 막혔다: 면 위에 닿아 있다 (속도가 면 위쪽을 향해도)
    if (sn) {
      // 가파른 면: 수직 속도를 지우지 않고 면 안으로 향하는 성분만 없앤다
      const dn = p.vx * sn.x + p.vy * sn.y + p.vz * sn.z;
      if (dn < 0) {
        p.vx -= dn * sn.x;
        p.vy -= dn * sn.y;
        p.vz -= dn * sn.z;
      }
    } else p.vy = 0;
  }

  // 눕은 구조물 위에서 움직였다면 속도를 월드 기준으로 되돌린다 (아래에서 다시 상대 속도로 바꾼다)
  if (relShip) {
    const sv0 = relShip.velocityAt(p.x, p.y, p.z, tmp2);
    p.vx += sv0.x;
    p.vy += sv0.y;
    p.vz += sv0.z;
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
  if (ground) {
    // 착지: 월드 속도 → 선박 기준 로컬 상대 속도
    // 선박이 돌고 있으면 발 밑 한 점의 속도(질량중심 속도 + ω×r)를 빼야 한다. 질량중심 속도만 빼면 회전하는 잔해 위에서 매번 엉뚱한 속도가 생긴다
    const sv = ground.velocityAt(p.x, p.y, p.z, tmp2);
    const tilted = tiltedFrame(ground); // 눕은 구조물은 월드 축 그대로 상대 속도를 둔다
    const lv = tilted ? { x: p.vx - sv.x, y: p.vy - sv.y, z: p.vz - sv.z } : ground.dirToLocal(p.vx - sv.x, p.vy - sv.y, p.vz - sv.z, tmp);
    // 착지 충격: 구조물에 대한 상대 속도만큼 운동량이 구조물로 전해진다
    const m = p.mass / CONFIG.ship.massUnitKg;
    const imp = Math.min(REACT_MAX_ACC, Math.hypot(p.vx - sv.x, p.vy - sv.y, p.vz - sv.z) / dt);
    const rel = Math.hypot(p.vx - sv.x, p.vy - sv.y, p.vz - sv.z) || 1;
    ground.pushForce(p.x, p.y, p.z, (m * imp * (p.vx - sv.x)) / rel, (m * imp * (p.vy - sv.y)) / rel, (m * imp * (p.vz - sv.z)) / rel);
    p.vx = lv.x;
    p.vy = 0;
    p.vz = lv.z;
    p.groundShip = ground.id;
  } else p.groundShip = 0;
}

/** 가파르다고 보는 면의 법선 y 한계 (cos 50°) */
const STEEP_NY = Math.cos((50 * Math.PI) / 180);
const nrm = { x: 0, y: 0, z: 0 };

/**
 * 발 바로 밑에 닿은 구조물 면이 마찰각보다 가파르면 그 법선을 돌려준다 (아니면 null).
 * 월드 좌표계로 움직이는 동안(누운 구조물 등) 경사 미끄러짐과 끼임 처리의 기준이 된다.
 */
function steepContact(ctx: PlayerContext, p: PlayerState): V3 | null {
  for (const s of ctx.ships) {
    if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) > s.radius + 3) continue;
    if (!tiltedFrame(s)) continue; // 70° 이하로 기운 구조물은 로컬 좌표계에서 미끄러진다 (stepOnShip)
    if (!s.contactNormal(p.x, p.y + HALF, p.z, HALF + 0.06, nrm)) continue;
    if (nrm.y < STEEP_NY && nrm.y > -0.05) return nrm;
  }
  return null;
}

/** 걸어서 막힌 쪽에 구조물이 있으면 그것을 민다 (벽·지형에는 아무 일도 없다). (dx,dz) = 가려던 방향 */
function pushBlockingShips(ctx: PlayerContext, p: PlayerState, dx: number, dz: number): void {
  const l = Math.hypot(dx, dz);
  if (l < 1e-3) return;
  dx /= l;
  dz /= l;
  const m = p.mass / CONFIG.ship.massUnitKg;
  for (const s of ctx.ships) {
    if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) > s.radius + 3) continue;
    if (!s.overlapsBody(p.x + dx * 0.08, p.y + 0.3, p.z + dz * 0.08, HALF, HEIGHT - 0.6)) continue;
    const f = m * PUSH_ACC * Math.min(1, l);
    s.pushForce(p.x + dx * HALF, p.y + 0.9, p.z + dz * HALF, dx * f, 0, dz * f);
  }
}

/** 칸 하나(월드 AABB)가 플레이어 몸과 겹치는가 (블록 설치 금지 판정) */
export function playerOverlapsBox(p: PlayerState, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  return p.x + HALF > x0 && p.x - HALF < x1 && p.y + HEIGHT > y0 && p.y < y1 && p.z + HALF > z0 && p.z - HALF < z1;
}

