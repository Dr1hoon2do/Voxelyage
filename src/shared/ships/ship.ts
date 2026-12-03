/**
 * Ship — 블록으로 만든 하나의 강체.
 *
 * 몸체(body)는 월드와 같은 World 클래스(로컬 좌표의 복셀)라서 메싱·레이캐스트·블록 편집을 그대로 쓴다.
 * 로컬 좌표계: x = 가로(+x 우현), y = 위, z = 앞뒤 (선수 = -z).
 * 포즈는 질량중심(COM) 기준: 월드 점 p = (x,y,z) + R · (로컬 점 - COM).
 *
 * 물리 (직접 구현):
 *   부력   — 선체 고체 칸 + 선체 안쪽 빈 칸(건조 영역)이 밀어낸 물의 부피만큼, 칸마다 수면 아래 잠긴 비율로 위로 힘
 *   항력   — 잠긴 칸마다 속도에 비례. 선체 로컬 축별로 계수가 달라 용골처럼 옆 미끄러짐을 막는다
 *   돛     — 돛 블록 하나하나가 선수 방향으로 힘 (돛 위치에 작용하므로 기울어진다). 바람과 이루는 각도로 효율이 달라진다
 *   방향타 — 속도에 비례해 선체를 돌린다
 *   접촉   — 겉면 블록을 반지름 0.5 구로 보고 월드 고체 복셀과의 겹침에 비례해 밀어낸다 (스프링-댐퍼)
 */
import type { ShipGun } from './shipGun';
import { PART_OF, WHEEL_SPEC } from '../world/woods';
import { BLOCK_BASE, BLOCK_ENTITY, BLOCK_MASS, BLOCK_SOLID, Block, isLogBlock } from '../world/blocks';
import { FACING_VEC, facingOf, isHelm, type FacingId } from '../world/blockmodels';
import { CONFIG } from '../core/config';
import { SEA_LEVEL } from '../core/constants';
import { Quat, invert3, type V3 } from '../core/math3d';
import { raycastVoxels, type RayHit } from '../world/raycast';
import { sailForce } from './sail';
import type { BlockStateSnapshot } from '../world/blockStates';
import { buildSailGroups, rayPanel, rayRope, setPivot, type RopeKind, type SailGroup } from './sailRig';
import { waterSurface } from '../world/water';
import { World } from '../world/world';

/** 이 높이 이상에는 물이 없다 (물 블록은 해수면 아래만 채운다) */
const WATER_CEIL = SEA_LEVEL + 1;

export interface ShipEnv {
  world: World;
  /** 바람이 불어가는 방향 (XZ 평면 단위벡터) */
  windX: number;
  windZ: number;
  /** 바람 속도 (m/s) */
  windSpeed: number;
}

export interface ShipSnapshot {
  id: number;
  pos: number[];
  q: number[];
  v: number[];
  w: number[];
  /** 돛 폄 0~1, 돛 각도(rad), 방향타(−1~1) */
  sailSet?: number;
  sailTrim?: number;
  steer?: number;
  /** 돛 뭉치별 상태: 뭉치의 첫 칸(x,y,z)으로 찾는다 */
  sailGroups?: { c: [number, number, number]; set: number; trim: number }[];
  /** 예전 저장 */
  throttle?: number;
  chunks: [number, Uint8Array][];
  damage?: [number, Float32Array][];
  debris?: boolean;
  /** 돛 색 (0 = 기본 천 색) */
  tint?: number;
  /** 내용물이 있는 블록의 상태 (로컬 칸 좌표) */
  states?: BlockStateSnapshot[];
}

const tmpV: V3 = { x: 0, y: 0, z: 0 };
const tmpW: V3 = { x: 0, y: 0, z: 0 };

export class Ship {
  readonly body = new World({ createOnSet: true, missing: 0, bounded: false });

  // 질량중심의 포즈
  x = 0;
  y = 0;
  z = 0;
  q = new Quat();
  vx = 0;
  vy = 0;
  vz = 0;
  wx = 0;
  wy = 0;
  wz = 0;
  // 직전 틱의 포즈 (보간·플레이어 이동 보정용)
  px = 0;
  py = 0;
  pz = 0;
  pq = new Quat();

  // 조종: 돛은 뭉치(sailGroups)마다 폄·각도가 따로 있다. 방향타(-1~1, +1 = 우현)는 조타륜으로 돌린다
  steer = 0;
  /** 이어진 돛 블록 뭉치 (refresh 가 만든다) */
  sailGroups: SailGroup[] = [];
  private sailIdSeq = 1;

  /** 모든 돛 뭉치에 한꺼번에 쓰는 편의 값 (읽기: 가장 많이 편 것 / 첫 뭉치 각도, 쓰기: 전부) */
  get sailSet(): number {
    let m = 0;
    for (const g of this.sailGroups) m = Math.max(m, g.set);
    return m;
  }
  set sailSet(v: number) {
    for (const g of this.sailGroups) g.set = v;
  }
  get sailTrim(): number {
    return this.sailGroups[0]?.trim ?? 0;
  }
  set sailTrim(v: number) {
    for (const g of this.sailGroups) g.trim = v;
  }
  /** 칸(x,y,z)이 속한 돛 뭉치 */
  sailGroupAt(x: number, y: number, z: number): SailGroup | undefined {
    for (const g of this.sailGroups) for (let i = 0; i < g.cells.length; i += 3) if (g.cells[i] === x && g.cells[i + 1] === y && g.cells[i + 2] === z) return g;
    return undefined;
  }
  sailGroupById(id: number): SailGroup | undefined {
    return this.sailGroups.find((g) => g.id === id);
  }

  /** 부력 중심(질량중심에서 월드 방향으로 잰 오프셋)과 부력 합 — 마지막 힘 계산 결과 (표시용) */
  cbx = 0;
  cby = 0;
  cbz = 0;
  buoyTotal = 0;

  // 질량 특성 (refresh 로 갱신)
  mass = 0;
  comX = 0;
  comY = 0;
  comZ = 0;
  readonly inertia = new Float64Array(9);
  readonly invInertia = new Float64Array(9);
  readonly R = new Float64Array(9);

  // 칸 목록 (로컬 정수 좌표 x,y,z 삼중쌍)
  solid = new Int32Array(0);
  surface = new Int32Array(0);
  sails = new Int32Array(0);
  rudders = new Int32Array(0);
  keels = new Int32Array(0);
  /** 노 칸 목록과, 지금 젓는 명령(−1~1, 노마다. 노를 잡은 플레이어가 틱마다 정한다) */
  oars = new Int32Array(0);
  /** 수레 바퀴 칸과 손잡이 칸 (로컬 좌표) */
  /** 해적선 대포의 힘과 탄약 (NPC 해적선만, 저장하지 않는다) */
  gun: ShipGun | null = null;
  wheels = new Int32Array(0);
  /** 바퀴마다 축 방향 (0 로컬 x, 1 로컬 z) */
  wheelAxis = new Uint8Array(0);
  /** 바퀴마다 크기 (0 작, 1 중, 2 대: woods.ts WHEEL_SPEC) */
  wheelSize = new Uint8Array(0);
  /** 지금 땅에 닿은 바퀴 수와 바퀴별 닿음 (computeForces 가 정한다): 뒤집히면 0, 바퀴 돌리기와 끄는 힘과 마찰에 쓴다 */
  wheelsTouching = 0;
  wheelGround = new Uint8Array(0);
  /** 바퀴별 쌓인 회전각 (rad, 화면 회전용: 엔진의 바퀴 몸체가 구조물에 대해 돈 만큼) */
  wheelSpin = new Float32Array(0);
  cartHandles = new Int32Array(0);
  /** 손잡이가 끄는 힘 (월드, 수평)과 그 힘이 걸리는 점 (CartSystem 이 틱마다 정한다). 끌지 않으면 0 */
  pullFx = 0;
  pullFz = 0;
  pullX = 0;
  pullY = 0;
  pullZ = 0;
  oarCmd = new Float32Array(0);
  /** 닻 블록 칸들 (x,y,z 반복) */
  anchorCells = new Int32Array(0);
  /** 대포 블록 칸들 (x,y,z 반복) */
  cannonCells = new Int32Array(0);
  vanes = new Int32Array(0);
  buoy = new Float32Array(0); // 부력을 받는 칸의 중심 (로컬, 절대)
  nBuoy = 0;
  helm: [number, number, number] | null = null;
  /** 조타륜이 보는 방향 (선박 로컬: N = 선수) */
  helmFacing: FacingId = 0;
  // 몸체 경계 (칸 좌표, 포함)
  minX = 0;
  minY = 0;
  minZ = 0;
  maxX = -1;
  maxY = -1;
  maxZ = -1;
  radius = 1;
  // 선체 안쪽(건조) 영역: 물이 들어오지 않는 빈 칸
  dryMin: [number, number, number] = [0, 0, 0];
  dryDim: [number, number, number] = [0, 0, 0];
  dry = new Uint8Array(0);
  dryCount = 0;
  dryVersion = 0;
  /** 몸체 블록이 바뀐 횟수 (메시 갱신 감지) */
  version = 0;

  private dirty = true;
  private submerged = 0;

  /** 구조 붕괴로 떨어져 나온 잔해인가 (조타 불가, 정지하면 월드 블록으로 다시 굳을 수 있다) */
  debris = false;
  /** 돛 색 (0xRRGGBB, 0 = 기본 천 색). 해적·해군 배를 돛 색으로 구분한다 */
  sailTint = 0;
  /** 월드에 굳히지 못한 잔해는 다시 시도하지 않는다 */
  noSolidify = false;
  /** 고정: 움직이지 않는 물체로 취급한다 (엔진의 고정 몸체). 테스트나 연출에서 포즈를 직접 정할 때 쓴다 */
  pinned = false;
  /** freeze: 가만히 있는 선박은 물리·접촉 계산을 건너뛴다 */
  asleep = false;
  private restT = 0;
  constructor(readonly id: number) {
    this.updateR();
    this.body.onBlockChange = () => {
      this.dirty = true;
      this.version++;
      this.wake();
    };
  }

  /** 잠든 선박을 깨운다 (블록이 바뀌었거나, 주변 지형이 바뀌었거나, 조종이 시작됐을 때) */
  wake(): void {
    this.asleep = false;
    this.restT = 0;
  }

  /** 물에 떠 있는가 (조금이라도 잠겨 부력을 받는 중) */
  get floating(): boolean {
    return this.submerged > 0.02;
  }

  get empty(): boolean {
    return this.solid.length === 0 && !this.dirty;
  }

  updateR(): void {
    this.q.toMatrix(this.R);
  }

  /** 로컬 원점 모서리가 월드 (ox,oy,oz) 에 오도록 놓는다 (회전 없음) */
  placeAt(ox: number, oy: number, oz: number): void {
    this.refresh();
    this.q.set(0, 0, 0, 1);
    this.updateR();
    this.x = ox + this.comX;
    this.y = oy + this.comY;
    this.z = oz + this.comZ;
    this.vx = this.vy = this.vz = this.wx = this.wy = this.wz = 0;
    this.savePrev();
  }

  /** 뱃머리를 heading(rad, headingOf 규약)으로 돌려 놓는다 (무게중심은 그대로). 배치 직후에 쓴다 */
  setHeading(h: number): void {
    this.q.set(0, Math.sin(h / 2), 0, Math.cos(h / 2));
    this.updateR();
    this.savePrev();
  }

  private savePrev(): void {
    this.px = this.x;
    this.py = this.y;
    this.pz = this.z;
    this.pq.copy(this.q);
  }

  /* ---------------- 좌표 변환 ---------------- */
  localToWorld(lx: number, ly: number, lz: number, out: V3): V3 {
    const R = this.R;
    const a = lx - this.comX, b = ly - this.comY, c = lz - this.comZ;
    out.x = this.x + R[0] * a + R[1] * b + R[2] * c;
    out.y = this.y + R[3] * a + R[4] * b + R[5] * c;
    out.z = this.z + R[6] * a + R[7] * b + R[8] * c;
    return out;
  }
  worldToLocal(wx: number, wy: number, wz: number, out: V3): V3 {
    const R = this.R;
    const a = wx - this.x, b = wy - this.y, c = wz - this.z;
    out.x = R[0] * a + R[3] * b + R[6] * c + this.comX;
    out.y = R[1] * a + R[4] * b + R[7] * c + this.comY;
    out.z = R[2] * a + R[5] * b + R[8] * c + this.comZ;
    return out;
  }
  /** 로컬 방향벡터를 월드로 */
  dirToWorld(lx: number, ly: number, lz: number, out: V3): V3 {
    const R = this.R;
    out.x = R[0] * lx + R[1] * ly + R[2] * lz;
    out.y = R[3] * lx + R[4] * ly + R[5] * lz;
    out.z = R[6] * lx + R[7] * ly + R[8] * lz;
    return out;
  }
  /**
   * 조타수가 서는 자리(로컬 좌표, 발 위치). 조타륜이 보는 방향의 반대쪽(바퀴 뒤)이 기본이고,
   * 막혀 있거나 바닥이 없으면 양옆, 그다음 앞쪽 순으로 서 있을 수 있는 칸을 찾는다.
   */
  helmSeat(out: V3): V3 | null {
    if (!this.helm) return null;
    const [hx, hy, hz] = this.helm;
    const [fx, fz] = FACING_VEC[this.helmFacing];
    const order: [number, number][] = [[-fx, -fz], [-fz, fx], [fz, -fx], [fx, fz]];
    for (const [dx, dz] of order) {
      const x = hx + dx, z = hz + dz;
      if (this.isSolidCell(x, hy, z) || this.isSolidCell(x, hy + 1, z) || !this.isSolidCell(x, hy - 1, z)) continue;
      out.x = x + 0.5;
      out.y = hy + 0.01;
      out.z = z + 0.5;
      return out;
    }
    out.x = hx + 0.5 - fx;
    out.y = hy + 0.01;
    out.z = hz + 0.5 - fz;
    return out;
  }

  /** 월드 방향벡터를 로컬로 */
  dirToLocal(dx: number, dy: number, dz: number, out: V3): V3 {
    const R = this.R;
    out.x = R[0] * dx + R[3] * dy + R[6] * dz;
    out.y = R[1] * dx + R[4] * dy + R[7] * dz;
    out.z = R[2] * dx + R[5] * dy + R[8] * dz;
    return out;
  }

  /** 월드 속도 (질량중심 기준 로컬이 아닌, 월드의 한 점에서의 속도) */
  velocityAt(wx: number, wy: number, wz: number, out: V3): V3 {
    const rx = wx - this.x, ry = wy - this.y, rz = wz - this.z;
    out.x = this.vx + (this.wy * rz - this.wz * ry);
    out.y = this.vy + (this.wz * rx - this.wx * rz);
    out.z = this.vz + (this.wx * ry - this.wy * rx);
    return out;
  }

  /** 앞(선수) 방향의 월드 단위벡터 */
  forward(out: V3): V3 {
    out.x = -this.R[2];
    out.y = -this.R[5];
    out.z = -this.R[8];
    return out;
  }
  /** 선수 방향 속력 (m/s) */
  get forwardSpeed(): number {
    return -(this.R[2] * this.vx + this.R[5] * this.vy + this.R[8] * this.vz);
  }
  get speed(): number {
    return Math.hypot(this.vx, this.vy, this.vz);
  }

  isSolidCell(x: number, y: number, z: number): boolean {
    return BLOCK_SOLID[this.body.getBlock(x, y, z)] === 1;
  }

  /** 월드 좌표가 선체 안쪽(물이 들어오지 않는 칸)인가 */
  isDryWorld(wx: number, wy: number, wz: number): boolean {
    if (this.dryCount === 0) return false;
    const l = this.worldToLocal(wx, wy, wz, tmpW);
    const i = Math.floor(l.x) - this.dryMin[0];
    const j = Math.floor(l.y) - this.dryMin[1];
    const k = Math.floor(l.z) - this.dryMin[2];
    const [W, H, D] = this.dryDim;
    if (i < 0 || j < 0 || k < 0 || i >= W || j >= H || k >= D) return false;
    return this.dry[i + W * (k + D * j)] === 1;
  }

  /** 그 칸의 노 번호 (없으면 -1) */
  oarIndexAt(x: number, y: number, z: number): number {
    for (let i = 0; i < this.oars.length; i += 3) if (this.oars[i] === x && this.oars[i + 1] === y && this.oars[i + 2] === z) return i / 3;
    return -1;
  }

  /** 노를 젓는 명령(−1 = 거꾸로, +1 = 앞으로)을 정한다. 노가 없으면 무시 */
  setOarCmd(x: number, y: number, z: number, cmd: number): void {
    const i = this.oarIndexAt(x, y, z);
    if (i >= 0) this.oarCmd[i] = Math.max(-1, Math.min(1, cmd));
  }

  /** 뱃전 바깥 방향(+1 = 우현, -1 = 좌현): 질량중심에서 그 칸이 어느 쪽에 있는가 */
  oarSide(x: number): number {
    return x + 0.5 >= this.comX ? 1 : -1;
  }

  /**
   * 돛의 돌림축인 돛대: 돛 칸 바로 옆(수평 이웃)에 있는 통나무 기둥. 사각돛(x 방향)은 천 가운데에 가까운 것,
   * 앞뒤 방향 돛은 가장 앞쪽(선수 쪽) 것을 고른다. 없으면 null (천 중심을 축으로 쓴다)
   */
  private findMast(g: SailGroup): [number, number] | null {
    let best: [number, number] | null = null, bestScore = Infinity;
    const seen = new Set<number>();
    for (let i = 0; i < g.cells.length; i += 3) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]]) {
        const x = g.cells[i] + dx, z = g.cells[i + 2] + dz;
        const key = x * 65536 + z;
        if (seen.has(key)) continue;
        seen.add(key);
        let log = false;
        for (let y = g.y0; y < g.y1 && !log; y++) log = isLogBlock(this.body.getBlock(x, y, z));
        if (!log) continue;
        const score = g.axis === 0 ? Math.abs(x + 0.5 - g.cx) + Math.abs(z + 0.5 - g.cz) * 0.01 : z + Math.abs(x + 0.5 - g.cx) * 0.01;
        if (score < bestScore) { bestScore = score; best = [x + 0.5, z + 0.5]; }
      }
    }
    return best;
  }

  /** (x,z) 칸 기둥에서 y 아래로 내려가며 처음 만나는 단단한(엔티티 아닌) 칸의 윗면 높이. 없으면 y - 2 */
  private deckBelow(x: number, y: number, z: number): number {
    const cx = Math.floor(x), cz = Math.floor(z);
    for (let yy = Math.floor(y) - 1; yy >= this.minY; yy--) {
      const id = this.body.getBlock(cx, yy, cz);
      if (BLOCK_SOLID[id] === 1 && !BLOCK_ENTITY[id]) return yy + 1;
    }
    return y - 2;
  }

  /** 월드 레이로 돛 줄(할야드·시트)을 맞춘다. 가까운 것 하나. 좌표는 로컬 기준 */
  pickRope(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): { group: SailGroup; kind: RopeKind; dist: number } | null {
    if (!this.sailGroups.length) return null;
    const o = this.worldToLocal(ox, oy, oz, { x: 0, y: 0, z: 0 });
    const d = this.dirToLocal(dx, dy, dz, tmpV);
    let best: { group: SailGroup; kind: RopeKind; dist: number } | null = null;
    for (const g of this.sailGroups) {
      const h = rayRope(g, o.x, o.y, o.z, d.x, d.y, d.z, best ? best.dist : maxDist);
      if (h) best = { group: g, kind: h.kind, dist: h.t };
    }
    return best;
  }

  /** 월드 레이를 로컬로 보내 선체 블록을 맞춘다. 결과 좌표·법선은 로컬 축 기준 */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): RayHit | null {
    if (this.maxX < this.minX) return null;
    const o = this.worldToLocal(ox, oy, oz, { x: 0, y: 0, z: 0 });
    const d = this.dirToLocal(dx, dy, dz, tmpV);
    // 돛 블록은 칸이 아니라 천 판으로 맞춘다 (천은 각도에 따라 돈다)
    let hit = raycastVoxels((x, y, z) => this.isSolidCell(x, y, z) && this.body.getBlock(x, y, z) !== Block.Sail, o.x, o.y, o.z, d.x, d.y, d.z, maxDist);
    for (const g of this.sailGroups) {
      const p = rayPanel(g, o.x, o.y, o.z, d.x, d.y, d.z, hit ? hit.dist : maxDist);
      if (!p || (hit && p.t >= hit.dist)) continue;
      const ax = Math.abs(p.nx) >= Math.abs(p.nz);
      hit = { x: p.x, y: p.y, z: p.z, nx: ax ? Math.sign(p.nx) : 0, ny: 0, nz: ax ? 0 : Math.sign(p.nz), dist: p.t };
    }
    return hit;
  }

  /* ---------------- 질량 특성 ---------------- */
  /** 몸체를 훑어 질량·질량중심·관성·칸 목록·선체 안쪽을 다시 계산한다 */
  refresh(): void {
    this.dirty = false;
    const oldComX = this.comX, oldComY = this.comY, oldComZ = this.comZ;
    const hadMass = this.mass > 0;

    const solid: number[] = [];
    const sails: number[] = [];
    const rudders: number[] = [];
    const keels: number[] = [];
    const oars: number[] = [];
    const wheels: number[] = [];
    const wheelAxis: number[] = [];
    const wheelSize: number[] = [];
    const cartHandles: number[] = [];
    const vanes: number[] = [];
    const anchorBlocks: number[] = [];
    const cannonBlocks: number[] = [];
    let M = 0, mx = 0, my = 0, mz = 0, sxx = 0, syy = 0, szz = 0, sxy = 0, sxz = 0, syz = 0;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let helm: [number, number, number] | null = null;
    let helmFacing: FacingId = 0;
    for (const c of this.body.chunks.values()) {
      const d = c.data;
      const bx = c.cx * 16, by = c.cy * 16, bz = c.cz * 16;
      for (let i = 0; i < 4096; i++) {
        const id = d[i];
        if (!id) continue;
        const lx = bx + (i & 15), lz = bz + ((i >> 4) & 15), ly = by + (i >> 8);
        solid.push(lx, ly, lz);
        const m = BLOCK_MASS[id];
        const cx = lx + 0.5, cy = ly + 0.5, cz = lz + 0.5;
        M += m;
        mx += m * cx;
        my += m * cy;
        mz += m * cz;
        sxx += m * cx * cx;
        syy += m * cy * cy;
        szz += m * cz * cz;
        sxy += m * cx * cy;
        sxz += m * cx * cz;
        syz += m * cy * cz;
        if (id === Block.Sail) sails.push(lx, ly, lz);
        if (id === Block.Rudder) rudders.push(lx, ly, lz);
        if (id === Block.Keel) keels.push(lx, ly, lz);
        if (id === Block.Oar) oars.push(lx, ly, lz);
        if (BLOCK_BASE[id] === Block.CartWheel) {
          wheels.push(lx, ly, lz);
          wheelAxis.push(facingOf(id) % 2 === 1 ? 0 : 1); // 동·서향 바퀴는 축이 x, 북·남향은 z
          wheelSize.push(PART_OF[id]?.size ?? 1);
        }
        if (BLOCK_BASE[id] === Block.CartHandle) cartHandles.push(lx, ly, lz);
        if (id === Block.Vane) vanes.push(lx, ly, lz);
        if (id === Block.Anchor) anchorBlocks.push(lx, ly, lz);
        if (id === Block.Cannon) cannonBlocks.push(lx, ly, lz);
        if (isHelm(id) && !helm) {
          helm = [lx, ly, lz];
          helmFacing = facingOf(id);
        }
        if (lx < minX) minX = lx;
        if (lx > maxX) maxX = lx;
        if (ly < minY) minY = ly;
        if (ly > maxY) maxY = ly;
        if (lz < minZ) minZ = lz;
        if (lz > maxZ) maxZ = lz;
      }
    }
    this.solid = Int32Array.from(solid);
    this.sails = Int32Array.from(sails);
    this.sailGroups = buildSailGroups(sails, this.sailGroups, () => this.sailIdSeq++);
    for (const g of this.sailGroups) {
      const m = this.findMast(g);
      setPivot(g, m ? m[0] : g.cx, m ? m[1] : g.cz);
      g.deck = this.deckBelow(g.px, g.y0, g.pz);
    }
    this.rudders = Int32Array.from(rudders);
    this.keels = Int32Array.from(keels);
    this.oars = Int32Array.from(oars);
    this.wheels = Int32Array.from(wheels);
    this.wheelAxis = Uint8Array.from(wheelAxis);
    this.wheelSize = Uint8Array.from(wheelSize);
    this.wheelGround = new Uint8Array(wheelSize.length);
    if (this.wheelSpin.length !== wheelSize.length) this.wheelSpin = new Float32Array(wheelSize.length);
    this.cartHandles = Int32Array.from(cartHandles);
    this.oarCmd = new Float32Array(oars.length / 3);
    this.vanes = Int32Array.from(vanes);
    this.anchorCells = Int32Array.from(anchorBlocks);
    this.cannonCells = Int32Array.from(cannonBlocks);
    this.helm = helm;
    this.helmFacing = helmFacing;
    this.mass = M;
    if (solid.length === 0) {
      this.minX = this.minY = this.minZ = 0;
      this.maxX = this.maxY = this.maxZ = -1;
      this.surface = new Int32Array(0);
      this.buoy = new Float32Array(0);
      this.nBuoy = 0;
      this.dry = new Uint8Array(0);
      this.dryCount = 0;
      this.dryVersion++;
      return;
    }
    this.minX = minX;
    this.minY = minY;
    this.minZ = minZ;
    this.maxX = maxX;
    this.maxY = maxY;
    this.maxZ = maxZ;

    const cx = mx / M, cy = my / M, cz = mz / M;
    this.comX = cx;
    this.comY = cy;
    this.comZ = cz;
    // 원점 기준 관성 + 각 칸 자신의 관성(m/6) → 질량중심 기준으로 평행축 이동
    const own = M / 6;
    const I = this.inertia;
    const c2 = cx * cx + cy * cy + cz * cz;
    I[0] = syy + szz + own - M * (c2 - cx * cx);
    I[4] = sxx + szz + own - M * (c2 - cy * cy);
    I[8] = sxx + syy + own - M * (c2 - cz * cz);
    I[1] = I[3] = -sxy + M * cx * cy;
    I[2] = I[6] = -sxz + M * cx * cz;
    I[5] = I[7] = -syz + M * cy * cz;
    invert3(I, this.invInertia);

    // 질량중심이 옮겨지면, 이미 있던 블록의 월드 위치가 그대로이도록 포즈를 보정한다
    if (hadMass) {
      const dx = this.comX - oldComX, dy = this.comY - oldComY, dz = this.comZ - oldComZ;
      const R = this.R;
      const sx = R[0] * dx + R[1] * dy + R[2] * dz;
      const sy = R[3] * dx + R[4] * dy + R[5] * dz;
      const sz = R[6] * dx + R[7] * dy + R[8] * dz;
      this.x += sx;
      this.y += sy;
      this.z += sz;
      // 질량중심이 움직인 만큼 그 점의 속도도 보정
      this.vx += this.wy * sz - this.wz * sy;
      this.vy += this.wz * sx - this.wx * sz;
      this.vz += this.wx * sy - this.wy * sx;
      this.px += sx;
      this.py += sy;
      this.pz += sz;
    }

    // 겉면 칸 (한 면이라도 비어 있는 고체)
    const surface: number[] = [];
    for (let i = 0; i < this.solid.length; i += 3) {
      const x = this.solid[i], y = this.solid[i + 1], z = this.solid[i + 2];
      if (
        !this.isSolidCell(x + 1, y, z) || !this.isSolidCell(x - 1, y, z) ||
        !this.isSolidCell(x, y + 1, z) || !this.isSolidCell(x, y - 1, z) ||
        !this.isSolidCell(x, y, z + 1) || !this.isSolidCell(x, y, z - 1)
      ) surface.push(x, y, z);
    }
    this.surface = Int32Array.from(surface);

    this.computeDry();

    // 부력 칸 = 고체 + 선체 안쪽 빈 칸
    const buoy = new Float32Array((this.solid.length / 3 + this.dryCount) * 3);
    let n = 0;
    for (let i = 0; i < this.solid.length; i += 3) {
      buoy[n++] = this.solid[i] + 0.5;
      buoy[n++] = this.solid[i + 1] + 0.5;
      buoy[n++] = this.solid[i + 2] + 0.5;
    }
    const [W, H, D] = this.dryDim;
    for (let j = 0; j < H; j++)
      for (let k = 0; k < D; k++)
        for (let i = 0; i < W; i++)
          if (this.dry[i + W * (k + D * j)]) {
            buoy[n++] = this.dryMin[0] + i + 0.5;
            buoy[n++] = this.dryMin[1] + j + 0.5;
            buoy[n++] = this.dryMin[2] + k + 0.5;
          }
    this.buoy = buoy;
    this.nBuoy = n / 3;
    this.radius = Math.hypot(this.maxX - this.minX + 1, this.maxY - this.minY + 1, this.maxZ - this.minZ + 1) / 2 + 1;
  }

  /**
   * 선체 안쪽 판정: 각 높이 층에서 몸체 경계 바깥으로 새어 나갈 수 없는 빈 칸이고,
   * 그 아래 어딘가에 바닥(고체)이 있으면 건조 영역으로 본다. (뚜껑이 없어도 옆이 막혀 있으면 물이 들어오지 않는다)
   */
  private computeDry(): void {
    const mx = this.minX - 1, my = this.minY, mz = this.minZ - 1;
    const W = this.maxX - this.minX + 3, H = this.maxY - this.minY + 1, D = this.maxZ - this.minZ + 3;
    this.dryMin = [mx, my, mz];
    this.dryDim = [W, H, D];
    this.dryVersion++;
    if (W * H * D > 400000 || W < 3 || D < 3) {
      this.dry = new Uint8Array(0);
      this.dryDim = [0, 0, 0];
      this.dryCount = 0;
      return;
    }
    const dry = new Uint8Array(W * H * D);
    const floor = new Uint8Array(W * D);
    const outside = new Uint8Array(W * D);
    const queue = new Int32Array(W * D);
    let count = 0;
    for (let j = 0; j < H; j++) {
      outside.fill(0);
      let qh = 0, qt = 0;
      const solidAt = (i: number, k: number) => this.isSolidCell(mx + i, my + j, mz + k);
      const push = (i: number, k: number) => {
        const idx = i + W * k;
        if (outside[idx] || solidAt(i, k)) return;
        outside[idx] = 1;
        queue[qt++] = idx;
      };
      for (let i = 0; i < W; i++) {
        push(i, 0);
        push(i, D - 1);
      }
      for (let k = 0; k < D; k++) {
        push(0, k);
        push(W - 1, k);
      }
      while (qh < qt) {
        const idx = queue[qh++];
        const i = idx % W, k = (idx / W) | 0;
        if (i > 0) push(i - 1, k);
        if (i < W - 1) push(i + 1, k);
        if (k > 0) push(i, k - 1);
        if (k < D - 1) push(i, k + 1);
      }
      for (let k = 0; k < D; k++)
        for (let i = 0; i < W; i++) {
          const idx = i + W * k;
          if (solidAt(i, k)) floor[idx] = 1;
          else if (!outside[idx] && floor[idx]) {
            dry[i + W * (k + D * j)] = 1;
            count++;
          }
        }
    }
    this.dry = dry;
    this.dryCount = count;
  }

  /* ---------------- 시뮬레이션 ---------------- */
  /**
   * 물리 틱 시작 준비: 바뀐 몸체를 다시 계산하고, 보간용 이전 포즈를 저장하고, 깨울 일이 있으면 깨운다.
   * 몸체의 적분과 충돌은 Physics(Rapier)가 하고, 이 클래스는 힘(부력·항력·돛·하중)만 계산한다.
   */
  prepare(): void {
    if (this.dirty) this.refresh();
    this.savePrev();
    if (this.mass <= 0) return;
    if (this.asleep && (this.sailSet > 0 || this.steer !== 0)) this.wake();
    if (this.asleep) return; // freeze: 가만히 있는 선박은 계산하지 않는다
    this.surfStale = true;
  }

  /** 칸마다 수면 높이 캐시 (한 틱 안에서는 물이 바뀌지 않으니 서브스텝끼리 다시 조회하지 않는다) */
  private readonly sailF = new Float64Array(2);
  private surf = new Float64Array(0);
  private surfStale = true;

  /**
   * 한동안 가만히 있었는가 (틱마다 한 번 불러 가만히 있던 시간을 센다). 실제로 재우는 것은 fallAsleep.
   */
  restDue(dt: number): boolean {
    const C = CONFIG.ship;
    const rest = this.speed < C.sleepSpeed && Math.hypot(this.wx, this.wy, this.wz) < C.sleepSpeed * 0.6 && this.sailSet === 0 && this.steer === 0;
    this.restT = rest ? this.restT + dt : 0;
    return this.restT > C.sleepAfter;
  }

  /** 잠든다: 속도를 0 으로 하고 freeze 한다 */
  fallAsleep(): void {
    this.asleep = true;
    this.vx = this.vy = this.vz = this.wx = this.wy = this.wz = 0;
  }

  /**
   * 현재 포즈·속도에서 이 몸체에 가해지는 힘(월드, 중력 제외)과 토크를 out[0..5] = Fx,Fy,Fz,Tx,Ty,Tz 로 쓴다.
   * 중력과 접촉(지형·다른 구조물)은 물리 엔진이 처리한다.
   */
  computeForces(env: ShipEnv, out: Float64Array): void {
    const C = CONFIG.ship;
    this.updateR();
    const R = this.R;
    const world = env.world;
    const g = C.gravity;
    const comX = this.comX, comY = this.comY, comZ = this.comZ;
    let Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0;

    // 부력 + 항력
    const buoy = this.buoy;
    const n = this.nBuoy;
    let sub = 0;
    let bsx = 0, bsy = 0, bsz = 0, bsum = 0;
    if (this.surf.length < n) {
      this.surf = new Float64Array(n);
      this.surfStale = true;
    }
    const surf = this.surf;
    const stale = this.surfStale;
    this.surfStale = false;
    for (let i = 0; i < n; i++) {
      const lx = buoy[i * 3] - comX, ly = buoy[i * 3 + 1] - comY, lz = buoy[i * 3 + 2] - comZ;
      const rx = R[0] * lx + R[1] * ly + R[2] * lz;
      const ry = R[3] * lx + R[4] * ly + R[5] * lz;
      const rz = R[6] * lx + R[7] * ly + R[8] * lz;
      const wyc = this.y + ry;
      if (stale) surf[i] = wyc - 0.5 >= WATER_CEIL ? -Infinity : waterSurface(world, this.x + rx, wyc, this.z + rz); // 물은 해수면 근처까지만 있다
      const S = surf[i];
      if (S === -Infinity) continue;
      let f = S - (wyc - 0.5);
      if (f <= 0) continue;
      if (f > 1) f = 1;
      sub += f;
      const fb = g * f * C.waterDensity;
      Fy += fb;
      Tx -= rz * fb;
      Tz += rx * fb;
      bsx += rx * fb;
      bsy += ry * fb;
      bsz += rz * fb;
      bsum += fb;
      const vix = this.vx + (this.wy * rz - this.wz * ry);
      const viy = this.vy + (this.wz * rx - this.wx * rz);
      const viz = this.vz + (this.wx * ry - this.wy * rx);
      const vlx = R[0] * vix + R[3] * viy + R[6] * viz;
      const vly = R[1] * vix + R[4] * viy + R[7] * viz;
      const vlz = R[2] * vix + R[5] * viy + R[8] * viz;
      const dx = -C.dragLat * vlx * f, dy = -C.dragVert * vly * f, dz = -C.dragFwd * vlz * f;
      const fdx = R[0] * dx + R[1] * dy + R[2] * dz;
      const fdy = R[3] * dx + R[4] * dy + R[5] * dz;
      const fdz = R[6] * dx + R[7] * dy + R[8] * dz;
      Fx += fdx;
      Fy += fdy;
      Fz += fdz;
      Tx += ry * fdz - rz * fdy;
      Ty += rz * fdx - rx * fdz;
      Tz += rx * fdy - ry * fdx;
    }
    this.submerged = n ? sub / n : 0;
    this.buoyTotal = bsum;
    if (bsum > 0) {
      this.cbx = bsx / bsum;
      this.cby = bsy / bsum;
      this.cbz = bsz / bsum;
    } else this.cbx = this.cby = this.cbz = 0;

    // 돛: 뭉치마다 폄·각도로, 칸마다 판으로 보고 겉보기 바람(참바람 - 그 점의 속도)에서 힘을 구한다 (sail.ts)
    if (this.sailGroups.length) {
      // 선수(-z 로컬)와 우현(+x 로컬)의 수평 단위벡터
      const hl = Math.hypot(R[2], R[8]) || 1;
      const fdx = -R[2] / hl, fdz = -R[8] / hl;
      const rgx = -fdz, rgz = fdx; // 우현: 선수 (fx,fz) 를 x,z 평면에서 90° 돌린 방향
      const wx = env.windX * env.windSpeed, wz = env.windZ * env.windSpeed;
      const sf = this.sailF;
      for (const grp of this.sailGroups) {
        if (grp.set <= 0) continue;
        const s = grp.cells;
        for (let i = 0; i < s.length; i += 3) {
          const lx = s[i] + 0.5 - comX, ly = s[i + 1] + 0.5 - comY, lz = s[i + 2] + 0.5 - comZ;
          const rx = R[0] * lx + R[1] * ly + R[2] * lz;
          const ry = (R[3] * lx + R[4] * ly + R[5] * lz) * C.sail.lever;
          const rz = R[6] * lx + R[7] * ly + R[8] * lz;
          // 그 점의 속도 (질량중심 속도 + ω × r)
          const vx = this.vx + (this.wy * rz - this.wz * ry), vz = this.vz + (this.wx * ry - this.wy * rx);
          sailForce(C.sail, C.sail.area, grp.set, grp.trim, wx, wz, vx, vz, fdx, fdz, rgx, rgz, sf);
          const fx = sf[0], fz = sf[1]; // 수평 힘만 쓴다 (선체가 기울었을 때 아래로 파고드는 되먹임을 막는다)
          Fx += fx;
          Fz += fz;
          // 수평 힘 (fx, 0, fz) 이 질량중심에서 (rx, ry, rz) 만큼 떨어진 곳에 걸린 토크 r × F
          Tx += ry * fz;
          Ty += rz * fx - rx * fz;
          Tz += -ry * fx;
        }
      }
    }

    // 용골: 물에 잠긴 칸마다 로컬 속도에 비례하는 저항. 옆(x) 저항이 커서 옆으로 밀리는 것을 막고 흔들림(롤)도 눌러 준다
    if (this.keels.length) {
      const KC = C.keel;
      const kl = this.keels;
      for (let i = 0; i < kl.length; i += 3) {
        const lx = kl[i] + 0.5 - comX, ly = kl[i + 1] + 0.5 - comY, lz = kl[i + 2] + 0.5 - comZ;
        const rx = R[0] * lx + R[1] * ly + R[2] * lz;
        const ry = R[3] * lx + R[4] * ly + R[5] * lz;
        const rz = R[6] * lx + R[7] * ly + R[8] * lz;
        const wyc = this.y + ry;
        let f = waterSurface(world, this.x + rx, wyc, this.z + rz) - (wyc - 0.5);
        if (f <= 0) continue;
        if (f > 1) f = 1;
        const vix = this.vx + (this.wy * rz - this.wz * ry);
        const viy = this.vy + (this.wz * rx - this.wx * rz);
        const viz = this.vz + (this.wx * ry - this.wy * rx);
        const vlx = R[0] * vix + R[3] * viy + R[6] * viz;
        const vlz = R[2] * vix + R[5] * viy + R[8] * viz;
        const dl = -KC.lat * vlx * f, dz = -KC.fwd * vlz * f;
        const fx = R[0] * dl + R[2] * dz, fy = R[3] * dl + R[5] * dz, fz = R[6] * dl + R[8] * dz;
        Fx += fx;
        Fy += fy;
        Fz += fz;
        Tx += ry * fz - rz * fy;
        Ty += rz * fx - rx * fz;
        Tz += rx * fy - ry * fx;
      }
    }

    // 노: 젓는 명령이 있는 노마다, 날(뱃전 바깥·아래)이 물에 잠긴 만큼 선수 방향으로 민다.
    // 날이 질량중심에서 옆으로 떨어져 있어서 한쪽만 저으면 배가 돈다
    if (this.oars.length) {
      const OC = C.oar;
      const od = this.oars;
      for (let i = 0; i < od.length; i += 3) {
        const cmd = this.oarCmd[i / 3];
        if (cmd === 0) continue;
        const side = this.oarSide(od[i]);
        const lx = od[i] + 0.5 + side * OC.reach - comX, ly = od[i + 1] + 0.5 - OC.depth - comY, lz = od[i + 2] + 0.5 - comZ;
        const rx = R[0] * lx + R[1] * ly + R[2] * lz;
        const ry = R[3] * lx + R[4] * ly + R[5] * lz;
        const rz = R[6] * lx + R[7] * ly + R[8] * lz;
        const wyc = this.y + ry;
        let f = waterSurface(world, this.x + rx, wyc, this.z + rz) - (wyc - 0.5);
        if (f <= 0) continue; // 날이 물 밖이면 헛젓는다
        if (f > 1) f = 1;
        const F = OC.force * cmd * f;
        // 힘은 선수(-z 로컬) 방향
        const fx = -R[2] * F, fy = -R[5] * F, fz = -R[8] * F;
        Fx += fx;
        Fy += fy;
        Fz += fz;
        Tx += ry * fz - rz * fy;
        Ty += rz * fx - rx * fz;
        Tz += rx * fy - ry * fx;
      }
    }

    // 방향타: 방향타 블록마다 물에 잠긴 만큼, 앞으로 나아가는 속도의 제곱에 비례해 옆(로컬 x)으로 민다.
    // 우현 조타(+) = 키를 좌현으로 밀어 선수가 우현으로 돈다. 정지하면 듣지 않고, 후진하면 반대로 듣는다.
    if (this.steer !== 0 && this.rudders.length) {
      const RC = C.rudder;
      const rd = this.rudders;
      for (let i = 0; i < rd.length; i += 3) {
        const lx = rd[i] + 0.5 - comX, ly = rd[i + 1] + 0.5 - comY, lz = rd[i + 2] + 0.5 - comZ;
        const rx = R[0] * lx + R[1] * ly + R[2] * lz;
        const ry = R[3] * lx + R[4] * ly + R[5] * lz;
        const rz = R[6] * lx + R[7] * ly + R[8] * lz;
        const wyc = this.y + ry;
        let f = waterSurface(world, this.x + rx, wyc, this.z + rz) - (wyc - 0.5);
        if (f <= 0) continue;
        if (f > 1) f = 1;
        const vix = this.vx + (this.wy * rz - this.wz * ry);
        const viy = this.vy + (this.wz * rx - this.wx * rz);
        const viz = this.vz + (this.wx * ry - this.wy * rx);
        const vf = -(R[2] * vix + R[5] * viy + R[8] * viz); // 키 자리의 앞쪽 속도
        const fl = -this.steer * RC.maxAngle * RC.k * f * vf * Math.abs(vf); // 로컬 x 방향 힘
        const fx = R[0] * fl, fy = R[3] * fl, fz = R[6] * fl;
        Fx += fx;
        Fy += fy;
        Fz += fz;
        Tx += ry * fz - rz * fy;
        Ty += rz * fx - rx * fz;
        Tz += rx * fy - ry * fx;
      }
    }
    // 수레: 손잡이가 끄는 힘
    if (this.pullFx || this.pullFz) {
      const rx = this.pullX - this.x, ry = this.pullY - this.y, rz = this.pullZ - this.z;
      Fx += this.pullFx;
      Fz += this.pullFz;
      Tx += ry * this.pullFz;
      Ty += rz * this.pullFx - rx * this.pullFz;
      Tz += -ry * this.pullFx;
    }
    if (this.wheels.length) {
      // 바퀴는 엔진에서 진짜로 구른다(shipBodies 의 바퀴 몸체와 회전 관절). 여기서는 바퀴가 땅에 닿았는지만 보고, 구르는 방향이 끄는 방향과 어긋나면 수레를 돌려 맞춘다
      const K = CONFIG.cart;
      let touching = 0;
      this.wheelGround.fill(0);
      let rollX = 0, rollZ = 0; // 닿은 바퀴들이 구르는 방향(첫 바퀴 기준)
      for (let i = 0; i < this.wheels.length; i += 3) {
        const spec = WHEEL_SPEC[this.wheelSize[i / 3]];
        // 차축 자리 (칸 바닥에서 a 만큼 위): 그 아래 반지름만큼에 땅이 있으면 닿은 것
        const lx = this.wheels[i] + 0.5 - comX, ly = this.wheels[i + 1] + spec.a - comY, lz = this.wheels[i + 2] + 0.5 - comZ;
        const rx = R[0] * lx + R[1] * ly + R[2] * lz, ry = R[3] * lx + R[4] * ly + R[5] * lz, rz = R[6] * lx + R[7] * ly + R[8] * lz;
        if (!world.isSolid(Math.floor(this.x + rx), Math.floor(this.y + ry - spec.R - 0.12), Math.floor(this.z + rz))) continue;
        touching++;
        this.wheelGround[i / 3] = 1;
        const axisZ = this.wheelAxis[i / 3];
        const ax = axisZ ? R[2] : R[0], az = axisZ ? R[8] : R[6]; // 바퀴 축(로컬 x 또는 z)이 가리키는 수평 방향
        const al = Math.hypot(ax, az) || 1;
        const ux = ax / al, uz = az / al;
        const fx0 = -uz, fz0 = ux; // 구르는 방향
        if (touching === 1) {
          rollX = fx0;
          rollZ = fz0;
        }
      }
      this.wheelsTouching = touching;
      // 바퀴가 구르는 방향이 끄는 방향과 어긋나 있으면 수레를 돌려 맞춘다 (바퀴만 서로 나란하면 어느 면에 붙였든 굴러가게)
      const pl = Math.hypot(this.pullFx, this.pullFz);
      if (touching && pl > 1e-6) {
        const px = this.pullFx / pl, pz = this.pullFz / pl;
        // 구르는 방향은 손잡이가 있는 쪽을 향하게 잡는다 (손잡이가 앞이 되도록 돌린다). 손잡이가 구르는 방향의 옆이면 끄는 방향 쪽으로
        const hxr = this.pullX - this.x, hzr = this.pullZ - this.z;
        const dh = rollX * hxr + rollZ * hzr;
        const sgn = Math.abs(dh) > 0.3 ? (dh >= 0 ? 1 : -1) : rollX * px + rollZ * pz >= 0 ? 1 : -1;
        const fx = rollX * sgn, fz = rollZ * sgn;
        Ty += this.mass * this.radius * this.radius * 0.3 * K.steer * (fz * px - fx * pz);
      }
    }
    out[0] = Fx;
    out[1] = Fy;
    out[2] = Fz;
    out[3] = Tx;
    out[4] = Ty;
    out[5] = Tz;
  }

  /* ---------------- 저장 ---------------- */
  /** 내용물 있는 블록의 상태 (로컬 칸 좌표) */
  snapshotStates(): BlockStateSnapshot[] {
    return [...this.body.states].map(([k, state]) => {
      const [x, y, z] = k.split(',').map(Number);
      return { x, y, z, state: structuredClone(state) };
    });
  }

  /** 내용물 있는 블록의 상태를 통째로 맞춘다 (멀티플레이 접속자) */
  applyStates(list: readonly BlockStateSnapshot[]): void {
    this.body.states.clear();
    for (const st of list) this.body.setState(st.x, st.y, st.z, structuredClone(st.state));
  }

  serialize(): ShipSnapshot {
    const chunks: [number, Uint8Array][] = [];
    const damage: [number, Float32Array][] = [];
    for (const [k, c] of this.body.chunks) {
      if (c.data.some((b) => b !== 0)) chunks.push([k, c.data.slice()]);
      if (c.damage && c.damage.some((v) => v > 0)) damage.push([k, c.damage.slice()]);
    }
    return {
      id: this.id,
      pos: [this.x, this.y, this.z],
      q: [this.q.x, this.q.y, this.q.z, this.q.w],
      v: [this.vx, this.vy, this.vz],
      w: [this.wx, this.wy, this.wz],
      sailGroups: this.sailGroups.map((g) => ({ c: [g.cells[0], g.cells[1], g.cells[2]] as [number, number, number], set: g.set, trim: g.trim })),
      steer: this.steer,
      chunks,
      damage,
      debris: this.debris,
      tint: this.sailTint || undefined,
      states: [...this.body.states].map(([k, state]) => {
        const [x, y, z] = k.split(',').map(Number);
        return { x, y, z, state: structuredClone(state) };
      }),
    };
  }

  static deserialize(s: ShipSnapshot): Ship {
    const ship = new Ship(s.id);
    for (const [k, data] of s.chunks) {
      const cz = (k % 4096) - 2048;
      const cy = (Math.floor(k / 4096) % 4096) - 2048;
      const cx = Math.floor(k / 16777216) - 2048;
      const c = ship.body.ensureChunk(cx, cy, cz)!;
      c.data.set(data);
    }
    for (const [k, d] of s.damage ?? []) {
      const cz = (k % 4096) - 2048;
      const cy = (Math.floor(k / 4096) % 4096) - 2048;
      const cx = Math.floor(k / 16777216) - 2048;
      ship.body.ensureChunk(cx, cy, cz)!.damage = Float32Array.from(d);
    }
    for (const st of s.states ?? []) ship.body.setState(st.x, st.y, st.z, structuredClone(st.state));
    ship.refresh();
    [ship.x, ship.y, ship.z] = s.pos as [number, number, number];
    ship.q.set(s.q[0], s.q[1], s.q[2], s.q[3]);
    ship.updateR();
    [ship.vx, ship.vy, ship.vz] = s.v as [number, number, number];
    [ship.wx, ship.wy, ship.wz] = s.w as [number, number, number];
    if (s.sailGroups) {
      for (const sg of s.sailGroups) {
        const g = ship.sailGroupAt(sg.c[0], sg.c[1], sg.c[2]);
        if (g) {
          g.set = sg.set;
          g.trim = sg.trim;
        }
      }
    } else if (s.sailSet !== undefined || s.throttle !== undefined) {
      ship.sailSet = s.sailSet ?? Math.max(0, s.throttle ?? 0); // 예전 저장: 배 전체 하나
      if (s.sailTrim !== undefined) ship.sailTrim = s.sailTrim;
    }
    ship.steer = s.steer ?? 0;
    ship.debris = !!s.debris;
    ship.sailTint = s.tint ?? 0;
    ship.savePrev();
    return ship;
  }
}
