/**
 * 플레이어 시뮬레이션. DOM/Three.js에 의존하지 않으며 고정 dt로 호출된다.
 * (멀티플레이: 서버와 클라이언트가 같은 함수를 돌려 예측/보정에 쓴다.)
 */
export const PLAYER_HALF_WIDTH = 0.3;
export const PLAYER_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.62;

const EPS = 1e-3;
const GRAVITY = 28;
const JUMP_SPEED = 8.6;
const MAX_FALL = 55;

export interface PlayerState {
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
  flying: boolean;
}

export interface PlayerInput {
  /** 우측 +1 */
  moveX: number;
  /** 전진 +1 */
  moveZ: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  down: boolean;
  sprint: boolean;
  toggleFly: boolean;
}

export interface SolidQuery {
  isSolid(x: number, y: number, z: number): boolean;
}

export function createPlayer(x = 0, y = 0, z = 0): PlayerState {
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: false, flying: false };
}

export const emptyInput = (): PlayerInput => ({
  moveX: 0,
  moveZ: 0,
  yaw: 0,
  pitch: 0,
  jump: false,
  down: false,
  sprint: false,
  toggleFly: false,
});

function collides(w: SolidQuery, x: number, y: number, z: number): boolean {
  const x0 = Math.floor(x - PLAYER_HALF_WIDTH);
  const x1 = Math.floor(x + PLAYER_HALF_WIDTH);
  const y0 = Math.floor(y);
  const y1 = Math.floor(y + PLAYER_HEIGHT);
  const z0 = Math.floor(z - PLAYER_HALF_WIDTH);
  const z1 = Math.floor(z + PLAYER_HALF_WIDTH);
  for (let by = y0; by <= y1; by++)
    for (let bz = z0; bz <= z1; bz++)
      for (let bx = x0; bx <= x1; bx++) if (w.isSolid(bx, by, bz)) return true;
  return false;
}

export function stepPlayer(w: SolidQuery, p: PlayerState, input: PlayerInput, dt: number): void {
  p.yaw = input.yaw;
  p.pitch = input.pitch;
  if (input.toggleFly) {
    p.flying = !p.flying;
    p.vy = 0;
  }

  // 전방 = (-sin, -cos), 우측 = (cos, -sin)  (three.js의 yaw 규약)
  const sin = Math.sin(p.yaw);
  const cos = Math.cos(p.yaw);
  let wx = -sin * input.moveZ + cos * input.moveX;
  let wz = -cos * input.moveZ - sin * input.moveX;
  const len = Math.hypot(wx, wz);
  if (len > 1) {
    wx /= len;
    wz /= len;
  }

  const speed = p.flying ? (input.sprint ? 22 : 11) : input.sprint ? 7 : 4.3;
  const accel = p.flying ? 10 : p.onGround ? 14 : 3.5;
  const k = Math.min(1, accel * dt);
  p.vx += (wx * speed - p.vx) * k;
  p.vz += (wz * speed - p.vz) * k;

  if (p.flying) {
    const target = ((input.jump ? 1 : 0) - (input.down ? 1 : 0)) * speed * 0.9;
    p.vy += (target - p.vy) * Math.min(1, 10 * dt);
  } else {
    p.vy = Math.max(-MAX_FALL, p.vy - GRAVITY * dt);
    if (input.jump && p.onGround) {
      p.vy = JUMP_SPEED;
      p.onGround = false;
    }
  }

  // X
  p.x += p.vx * dt;
  if (collides(w, p.x, p.y, p.z)) {
    p.x = p.vx > 0 ? Math.floor(p.x + PLAYER_HALF_WIDTH) - PLAYER_HALF_WIDTH - EPS : Math.floor(p.x - PLAYER_HALF_WIDTH) + 1 + PLAYER_HALF_WIDTH + EPS;
    p.vx = 0;
  }
  // Z
  p.z += p.vz * dt;
  if (collides(w, p.x, p.y, p.z)) {
    p.z = p.vz > 0 ? Math.floor(p.z + PLAYER_HALF_WIDTH) - PLAYER_HALF_WIDTH - EPS : Math.floor(p.z - PLAYER_HALF_WIDTH) + 1 + PLAYER_HALF_WIDTH + EPS;
    p.vz = 0;
  }
  // Y
  p.onGround = false;
  p.y += p.vy * dt;
  if (collides(w, p.x, p.y, p.z)) {
    if (p.vy > 0) p.y = Math.floor(p.y + PLAYER_HEIGHT) - PLAYER_HEIGHT - EPS;
    else {
      p.y = Math.floor(p.y) + 1 + EPS;
      p.onGround = true;
    }
    p.vy = 0;
  }
}

/** 블록 [bx,bx+1)x[by,by+1)x[bz,bz+1)이 플레이어 AABB와 겹치는지 (설치 가능 여부 판정용) */
export function playerOverlapsBlock(p: PlayerState, bx: number, by: number, bz: number): boolean {
  return (
    p.x + PLAYER_HALF_WIDTH > bx &&
    p.x - PLAYER_HALF_WIDTH < bx + 1 &&
    p.y + PLAYER_HEIGHT > by &&
    p.y < by + 1 &&
    p.z + PLAYER_HALF_WIDTH > bz &&
    p.z - PLAYER_HALF_WIDTH < bz + 1
  );
}
