/**
 * 플레이어 상태와 입력. 플레이어는 Rapier 의 회전 잠금 캡슐 강체이고, 이동·충돌·마찰·밀기는 물리 엔진과
 * 컨트롤러(physics/players.ts)가 처리한다. 이 파일은 DOM/Three.js 에 의존하지 않는다.
 *
 * 속도 vx/vy/vz: 발밑이 구조물이면 그 구조물에 대한 상대 속도, 아니면 월드 속도 (월드 축 기준).
 */
import { CONFIG } from './core/config';
import type { Ship } from './ships/ship';
import { Block } from './world/blocks';
import type { World } from './world/world';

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
  /** 돛 줄을 잡고 있는 선박 (0 = 없음). 잡은 동안 이동 키가 돛 펴기·각도로 쓰인다 */
  rope: number;
  /** 잡고 있는 줄이 매인 돛 뭉치 id (rope 가 0 이 아닐 때) */
  ropeGroup: number;
  /** 잡고 있는 줄: halyard(할야드) = W/S 로 돛 올리고 내리기, sheet(시트) = A/D 로 돛 각도 */
  ropeKind: 'halyard' | 'sheet';
  /** 잡고 있는 노가 달린 선박 (0 = 없음)과 그 노의 칸. W/S 로 젓는다 */
  oar: number;
  oarCell: [number, number, number];
  /** 수레 손잡이를 잡고 있는 구조물 (0 = 없음), 그 칸, 잡은 자리(플레이어 기준 오른쪽·앞쪽 m). 플레이어가 움직이는 대로 손잡이가 따라온다 */
  cart: number;
  cartCell: [number, number, number];
  cartOff: [number, number];
  /** 손잡이를 잡았을 때의 플레이어와 손잡이 사이 거리 (m). 이 거리가 그대로 유지되고 방향만 자유롭다 */
  cartDist: number;
  /** 물에서 나온 직후 남은 시간(초). 이 동안은 벽을 기어오를 수 있다 */
  wetT: number;
  /** 짐 무게로 줄어든 속도·점프 배율 (인벤토리에서 매 틱 정해진다) */
  speedMul: number;
  jumpMul: number;
  /** 몸무게 + 짐 (kg). 올라선 구조물에 무게로 가해진다 (매 틱 정해진다) */
  mass: number;
  /** 허기 0(굶음)~1(배부름). 월드 시계에 따라 줄고 먹으면 찬다 */
  hunger: number;
  /** 수분 0(바짝 마름)~1(가득). 2500ml 기준 */
  thirst: number;
  /** 바닷물 상태이상: 단계(0~5), 남은 시간(초), 아직 단계가 되지 않은 마신 양(ml) */
  saltStage: number;
  saltT: number;
  saltMl: number;
  /** 체력 0(죽음)~maxHealth, 기력 0~maxStamina, 숨 0~1 (머리가 물속일 때 줄어든다) */
  health: number;
  stamina: number;
  breath: number;
  /** 지친 상태: 기력이 바닥나면 켜지고, 어느 정도 찰 때까지 달리기·점프를 못 한다 */
  exhausted: boolean;
  /** 죽어 있다 (부활 전까지 조작할 수 없다) */
  dead: boolean;
  /** 마지막으로 맞은 때(월드 시간 초)와 원인 — 화면 번쩍임·사망 문구용 */
  hurtAt: number;
  hurtCause: string;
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
  /** 웅크리기: 천천히 걷고 달릴 수 없다 (클라이언트에서는 우클릭이 상호작용 대신 블록 놓기가 된다) */
  sneak?: boolean;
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
    onGround: false, fly: false, inWater: false, headUnder: false, groundShip: 0, mounted: 0, rope: 0, ropeGroup: 0, ropeKind: 'halyard', oar: 0, oarCell: [0, 0, 0], cart: 0, cartCell: [0, 0, 0], cartOff: [0, 1], cartDist: 1, wetT: 0, speedMul: 1, jumpMul: 1, mass: CONFIG.player.bodyMass, hunger: 1, thirst: 1, saltStage: 0, saltT: 0, saltMl: 0, health: CONFIG.vitals.maxHealth, stamina: CONFIG.vitals.maxStamina, breath: 1, exhausted: false, dead: false, hurtAt: -99, hurtCause: '', swingCd: 0,
    px: x, py: y, pz: z,
  };
}

export const emptyInput = (): PlayerInput => ({
  moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false,
});

const HALF = CONFIG.player.width / 2;
const HEIGHT = CONFIG.player.height;

/** (x,y,z) 가 물속인가. 선체 안쪽(건조 영역)은 물이 아니다 */
export function inWater(ctx: PlayerContext, x: number, y: number, z: number): boolean {
  if (ctx.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) !== Block.Water) return false;
  for (const s of ctx.ships) if (s.isDryWorld(x, y, z)) return false;
  return true;
}

/** 칸 하나(월드 AABB)가 플레이어 몸과 겹치는가 (블록 설치 금지 판정) */
export function playerOverlapsBox(p: PlayerState, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  return p.x + HALF > x0 && p.x - HALF < x1 && p.y + HEIGHT > y0 && p.y < y1 && p.z + HALF > z0 && p.z - HALF < z1;
}

