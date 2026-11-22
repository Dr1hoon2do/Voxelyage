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
import { BLOCK_MASS, BLOCK_SOLID, Block } from './blocks';
import { FACING_VEC, facingOf, isHelm, type FacingId } from './blockmodels';
import { CONFIG } from './config';
import { Quat, capsuleCellDist2, invert3, type V3 } from './math3d';
import { raycastVoxels, type RayHit } from './raycast';
import { waterSurface } from './water';
import { World } from './world';

export interface ShipEnv {
  world: World;
  /** 바람이 불어가는 방향 (XZ 평면 단위벡터) */
  windX: number;
  windZ: number;
}

export interface ShipSnapshot {
  id: number;
  pos: number[];
  q: number[];
  v: number[];
  w: number[];
  throttle: number;
  chunks: [number, Uint8Array][];
  damage?: [number, Float32Array][];
  debris?: boolean;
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

  // 조종: 돛 조절(-0.25~1), 방향타(-1~1, +1 = 우현)
  throttle = 0;
  steer = 0;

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
  /** 월드에 굳히지 못한 잔해는 다시 시도하지 않는다 */
  noSolidify = false;
  /** freeze: 가만히 있는 선박은 물리·접촉 계산을 건너뛴다 */
  asleep = false;
  private restT = 0;
  /** 이번 틱 동안 이 몸체에 가해질 외부 힘(플레이어·짐): [월드 x,y,z, 힘 x,y,z] 반복. 힘 단위는 질량단위·m/s² (몸체 무게 = mass × gravity) */
  private pend: number[] = [];
  private ext: number[] = [];
  private lastLoad = [0, 0, 0, 0];
  /** 이번 틱에 지형과 부딪힌 충격 기록: [로컬 x,y,z, 월드 복셀 x,y,z, 에너지 J] 반복 */
  impacts: number[] = [];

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

  /** 월드 점 (wx,wy,wz) 에 힘 (fx,fy,fz) 를 가한다. 다음 물리 틱에 반영된다 (플레이어·짐·바닥 아이템) */
  pushForce(wx: number, wy: number, wz: number, fx: number, fy: number, fz: number): void {
    if (this.pend.length < 6000) this.pend.push(wx, wy, wz, fx, fy, fz);
  }

  /** 가해지는 하중이 달라졌는가 (하중이 바뀌면 잠든 몸체도 깨어나 새 균형을 찾는다) */
  private loadChanged(): boolean {
    const p = this.pend;
    let n = 0, sum = 0, cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < p.length; i += 6) {
      const m = Math.abs(p[i + 3]) + Math.abs(p[i + 4]) + Math.abs(p[i + 5]);
      n++;
      sum += m;
      const l = this.worldToLocal(p[i], p[i + 1], p[i + 2], tmpV);
      cx += l.x * m;
      cy += l.y * m;
      cz += l.z * m;
    }
    if (sum > 0) {
      cx /= sum;
      cy /= sum;
      cz /= sum;
    }
    const L = this.lastLoad;
    const changed = n !== L[0] || Math.abs(sum - L[1]) > 0.05 || (sum > 0 && Math.hypot(cx - L[2], cz - L[3]) > 0.25);
    if (changed) {
      L[0] = n;
      L[1] = sum;
      L[2] = cx;
      L[3] = cz;
    }
    return changed;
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

  /**
   * 플레이어 몸이 선체의 고체 칸과 겹치는가.
   * 선박 로컬 축 기준으로 똑바로 선 캡슐(바닥 중심 (cx, y, cz), 반지름 r, 높이 h)로 본다 (데크 중력 모델).
   * 캡슐은 선박이 yaw 로 돌아도 모양이 변하지 않아서 돌 때 모서리가 주변 블록을 파고들어 끼는 일이 없고,
   * 둥근 바닥과 머리 덕에 칸 모서리를 따라 매끄럽게 미끄러진다.
   */
  overlapsBody(cx: number, y: number, cz: number, r: number, h: number): boolean {
    if (this.maxX < this.minX) return false;
    const l = this.worldToLocal(cx, y, cz, tmpV);
    // 로컬 위쪽과 월드 위쪽이 거의 같으면(수평으로 떠 있는 구조물) 로컬 축 기준 캡슐이 그대로 월드 캡슐이다
    const up = this.R[4]; // 로컬 +y 의 월드 y 성분
    if (up > 0.9999) return this.overlapsLocal(l.x, l.y, l.z, r, h);
    // 기울거나 누운 구조물: 몸은 월드에서 똑바로 서 있으므로 로컬에서는 기울어진 캡슐이다.
    // 중심축을 따라 놓은 구들의 합(촘촘히 겹친 구)으로 판정한다.
    if (h < 2 * r) {
      // 얇은 판(바닥 검사): 가운데와 사방 네 점의 작은 구
      const rr = h / 2, o = r * 0.7;
      for (let i = 0; i < 5; i++) {
        const ox = i === 1 ? o : i === 2 ? -o : 0, oz = i === 3 ? o : i === 4 ? -o : 0;
        const p = this.worldToLocal(cx + ox, y + rr, cz + oz, tmpV);
        if (this.overlapsSphereLocal(p.x, p.y, p.z, rr)) return true;
      }
      return false;
    }
    const la = { ...this.worldToLocal(cx, y + r, cz, tmpV) };
    const lb = this.worldToLocal(cx, y + h - r, cz, tmpV);
    const n = Math.max(1, Math.ceil((h - 2 * r) / 0.1));
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      if (this.overlapsSphereLocal(la.x + (lb.x - la.x) * k, la.y + (lb.y - la.y) * k, la.z + (lb.z - la.z) * k, r)) return true;
    }
    return false;
  }

  /**
   * 월드 구(중심 (wx,wy,wz), 반지름 r)에 가장 가까운 고체 칸 표면의 법선(월드, 칸 바깥쪽)을 out 에 쓴다.
   * 구가 칸에 닿지 않으면 false. 기운 구조물 면의 경사를 알아내는 데 쓴다.
   */
  contactNormal(wx: number, wy: number, wz: number, r: number, out: V3): boolean {
    if (this.maxX < this.minX) return false;
    const l = this.worldToLocal(wx, wy, wz, tmpV);
    const lx = l.x, ly = l.y, lz = l.z;
    if (lx + r < this.minX || lx - r > this.maxX + 1 || ly + r < this.minY || ly - r > this.maxY + 1 || lz + r < this.minZ || lz - r > this.maxZ + 1) return false;
    let best = r * r, bx = 0, by = 0, bz = 0, found = false;
    for (let zz = Math.floor(lz - r); zz <= Math.floor(lz + r); zz++)
      for (let yy = Math.floor(ly - r); yy <= Math.floor(ly + r); yy++)
        for (let xx = Math.floor(lx - r); xx <= Math.floor(lx + r); xx++) {
          if (!this.isSolidCell(xx, yy, zz)) continue;
          const dx = lx - Math.min(Math.max(lx, xx), xx + 1);
          const dy = ly - Math.min(Math.max(ly, yy), yy + 1);
          const dz = lz - Math.min(Math.max(lz, zz), zz + 1);
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < best) {
            best = d2;
            bx = dx;
            by = dy;
            bz = dz;
            found = true;
          }
        }
    if (!found) return false;
    const d = Math.sqrt(best);
    if (d < 1e-6) return this.dirToWorld(0, 1, 0, out) !== null; // 중심이 칸 안: 위쪽으로 본다
    this.dirToWorld(bx / d, by / d, bz / d, out);
    return true;
  }

  /** 로컬 좌표의 구(중심, 반지름 r)가 고체 칸과 겹치는가 */
  overlapsSphereLocal(lx: number, ly: number, lz: number, r: number): boolean {
    if (this.maxX < this.minX) return false;
    if (lx + r < this.minX || lx - r > this.maxX + 1 || ly + r < this.minY || ly - r > this.maxY + 1 || lz + r < this.minZ || lz - r > this.maxZ + 1) return false;
    const e = 1e-4;
    const r2 = (r - e) * (r - e);
    for (let zz = Math.floor(lz - r); zz <= Math.floor(lz + r); zz++)
      for (let yy = Math.floor(ly - r); yy <= Math.floor(ly + r); yy++)
        for (let xx = Math.floor(lx - r); xx <= Math.floor(lx + r); xx++) {
          if (!this.isSolidCell(xx, yy, zz)) continue;
          const dx = lx - Math.min(Math.max(lx, xx), xx + 1);
          const dy = ly - Math.min(Math.max(ly, yy), yy + 1);
          const dz = lz - Math.min(Math.max(lz, zz), zz + 1);
          if (dx * dx + dy * dy + dz * dz < r2) return true;
        }
    return false;
  }

  /** overlapsBody 와 같지만 선박 로컬 좌표를 바로 받는다 (선박 위에서 걸을 때) */
  overlapsLocal(lx: number, ly0: number, lz: number, r: number, h: number): boolean {
    if (this.maxX < this.minX) return false;
    const ly1 = ly0 + h;
    if (lx + r < this.minX || lx - r > this.maxX + 1 || ly1 < this.minY || ly0 > this.maxY + 1 || lz + r < this.minZ || lz - r > this.maxZ + 1) return false;
    const e = 1e-4;
    const r2 = (r - e) * (r - e);
    for (let zz = Math.floor(lz - r + e); zz <= Math.floor(lz + r - e); zz++)
      for (let xx = Math.floor(lx - r + e); xx <= Math.floor(lx + r - e); xx++)
        for (let yy = Math.floor(ly0 + e); yy <= Math.floor(ly1 - e); yy++)
          if (this.isSolidCell(xx, yy, zz) && capsuleCellDist2(lx, ly0, lz, r, h, xx, yy, zz) < r2) return true;
    return false;
  }

  /** 월드 레이를 로컬로 보내 선체 블록을 맞춘다. 결과 좌표·법선은 로컬 축 기준 */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): RayHit | null {
    if (this.maxX < this.minX) return null;
    const o = this.worldToLocal(ox, oy, oz, { x: 0, y: 0, z: 0 });
    const d = this.dirToLocal(dx, dy, dz, tmpV);
    return raycastVoxels((x, y, z) => this.isSolidCell(x, y, z), o.x, o.y, o.z, d.x, d.y, d.z, maxDist);
  }

  /* ---------------- 질량 특성 ---------------- */
  /** 몸체를 훑어 질량·질량중심·관성·칸 목록·선체 안쪽을 다시 계산한다 */
  refresh(): void {
    this.dirty = false;
    const oldComX = this.comX, oldComY = this.comY, oldComZ = this.comZ;
    const hadMass = this.mass > 0;

    const solid: number[] = [];
    const sails: number[] = [];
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
  step(dt: number, env: ShipEnv): void {
    if (this.dirty) this.refresh();
    this.savePrev();
    if (this.mass <= 0) return;
    if (this.asleep && (this.throttle !== 0 || this.steer !== 0)) this.wake();
    if (this.asleep && this.loadChanged()) this.wake();
    if (this.asleep) {
      this.pend.length = 0;
      return; // freeze: 가만히 있는 선박은 계산하지 않는다
    }
    if (!this.asleep) this.loadChanged(); // 깨어 있는 동안에도 기준 하중을 갱신해 둔다
    const t = this.ext;
    this.ext = this.pend;
    this.pend = t;
    t.length = 0;
    // 주변 청크가 아직 없으면 멈춰서 기다린다
    if (env.world.getBlock(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z)) === -1) return;

    const C = CONFIG.ship;
    // 돛 효율: 바람을 등지면 1, 맞바람이면 0.35
    const fwd = this.forward(tmpV);
    const fl = Math.hypot(fwd.x, fwd.z) || 1;
    const dot = (env.windX * fwd.x + env.windZ * fwd.z) / fl;
    const windEff = 0.35 + 0.65 * (0.5 + 0.5 * dot);
    const h = dt / C.substeps;
    for (let i = 0; i < C.substeps; i++) this.substep(h, env, windEff);

    // 한동안 가만히 있으면 freeze
    const rest = this.speed < C.sleepSpeed && Math.hypot(this.wx, this.wy, this.wz) < C.sleepSpeed * 0.6 && this.throttle === 0 && this.steer === 0;
    this.restT = rest ? this.restT + dt : 0;
    if (this.restT > C.sleepAfter) {
      this.asleep = true;
      this.vx = this.vy = this.vz = this.wx = this.wy = this.wz = 0;
    }
  }

  private substep(h: number, env: ShipEnv, windEff: number): void {
    const C = CONFIG.ship;
    this.updateR();
    const R = this.R;
    const world = env.world;
    const M = this.mass;
    const g = C.gravity;
    const comX = this.comX, comY = this.comY, comZ = this.comZ;
    let Fx = 0, Fy = -M * g, Fz = 0, Tx = 0, Ty = 0, Tz = 0;

    // 부력 + 항력
    const buoy = this.buoy;
    const n = this.nBuoy;
    let sub = 0;
    for (let i = 0; i < n; i++) {
      const lx = buoy[i * 3] - comX, ly = buoy[i * 3 + 1] - comY, lz = buoy[i * 3 + 2] - comZ;
      const rx = R[0] * lx + R[1] * ly + R[2] * lz;
      const ry = R[3] * lx + R[4] * ly + R[5] * lz;
      const rz = R[6] * lx + R[7] * ly + R[8] * lz;
      const wyc = this.y + ry;
      const S = waterSurface(world, this.x + rx, wyc, this.z + rz);
      if (S === -Infinity) continue;
      let f = S - (wyc - 0.5);
      if (f <= 0) continue;
      if (f > 1) f = 1;
      sub += f;
      const fb = g * f * C.waterDensity;
      Fy += fb;
      Tx -= rz * fb;
      Tz += rx * fb;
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

    // 외부 힘: 올라선 플레이어와 짐의 무게, 걷는 반작용, 미는 힘
    const ext = this.ext;
    for (let i = 0; i < ext.length; i += 6) {
      const rx = ext[i] - this.x, ry = ext[i + 1] - this.y, rz = ext[i + 2] - this.z;
      const fx = ext[i + 3], fy = ext[i + 4], fz = ext[i + 5];
      Fx += fx;
      Fy += fy;
      Fz += fz;
      Tx += ry * fz - rz * fy;
      Ty += rz * fx - rx * fz;
      Tz += rx * fy - ry * fx;
    }

    // 돛 추진력
    if (this.throttle !== 0 && this.sails.length) {
      // 돛 힘은 수평으로만 민다 (선체가 기울었을 때 아래로 파고드는 되먹임을 막는다)
      const th = this.throttle * C.sailThrust * windEff;
      const hl = Math.hypot(R[2], R[8]) || 1;
      const fx = (-R[2] / hl) * th, fy = 0, fz = (-R[8] / hl) * th;
      const s = this.sails;
      for (let i = 0; i < s.length; i += 3) {
        const lx = s[i] + 0.5 - comX, ly = s[i + 1] + 0.5 - comY, lz = s[i + 2] + 0.5 - comZ;
        const rx = R[0] * lx + R[1] * ly + R[2] * lz;
        const ry = (R[3] * lx + R[4] * ly + R[5] * lz) * C.sailLever;
        const rz = R[6] * lx + R[7] * ly + R[8] * lz;
        Fx += fx;
        Fy += fy;
        Fz += fz;
        Tx += ry * fz - rz * fy;
        Ty += rz * fx - rx * fz;
        Tz += rx * fy - ry * fx;
      }
    }

    // 지형 접촉: 겉면 칸을 반지름 0.5 구로 보고 월드 고체 복셀과 비교
    const surf = this.surface;
    const mc = M / (this.solid.length / 3);
    for (let i = 0; i < surf.length; i += 3) {
      const lx = surf[i] + 0.5 - comX, ly = surf[i + 1] + 0.5 - comY, lz = surf[i + 2] + 0.5 - comZ;
      const rx = R[0] * lx + R[1] * ly + R[2] * lz;
      const ry = R[3] * lx + R[4] * ly + R[5] * lz;
      const rz = R[6] * lx + R[7] * ly + R[8] * lz;
      const cx = this.x + rx, cy = this.y + ry, cz = this.z + rz;
      const fx0 = Math.floor(cx), fy0 = Math.floor(cy), fz0 = Math.floor(cz);
      const ox = cx - fx0 < 0.5 ? -1 : 1, oy = cy - fy0 < 0.5 ? -1 : 1, oz = cz - fz0 < 0.5 ? -1 : 1;
      for (let a = 0; a < 2; a++)
        for (let b = 0; b < 2; b++)
          for (let c = 0; c < 2; c++) {
            const vx0 = fx0 + a * ox, vy0 = fy0 + b * oy, vz0 = fz0 + c * oz;
            const id = world.getBlock(vx0, vy0, vz0);
            if (id <= 0 || !BLOCK_SOLID[id]) continue;
            const qx = Math.min(Math.max(cx, vx0), vx0 + 1);
            const qy = Math.min(Math.max(cy, vy0), vy0 + 1);
            const qz = Math.min(Math.max(cz, vz0), vz0 + 1);
            let nx = cx - qx, ny = cy - qy, nz = cz - qz;
            const d2 = nx * nx + ny * ny + nz * nz;
            if (d2 >= 0.25) continue;
            let pen: number;
            if (d2 < 1e-10) {
              nx = 0;
              ny = 1;
              nz = 0;
              pen = 0.5 + (vy0 + 1 - cy);
            } else {
              const d = Math.sqrt(d2);
              nx /= d;
              ny /= d;
              nz /= d;
              pen = 0.5 - d;
            }
            const vcx = this.vx + (this.wy * rz - this.wz * ry);
            const vcy = this.vy + (this.wz * rx - this.wx * rz);
            const vcz = this.vz + (this.wx * ry - this.wy * rx);
            const vn = vcx * nx + vcy * ny + vcz * nz;
            // 빠르게 부딪힌 접촉은 충격으로 기록한다 (감쇠항이 소산시킨 에너지)
            if (vn < -CONFIG.work.impactMinSpeed && this.impacts.length < 40000) {
              this.impacts.push(surf[i], surf[i + 1], surf[i + 2], vx0, vy0, vz0, mc * C.massUnitKg * C.contactD * vn * vn * h);
            }
            const fm = mc * (C.contactK * pen - (vn < 0 ? C.contactD : C.contactDSep) * vn);
            if (fm <= 0) continue;
            let fx = nx * fm, fy = ny * fm, fz = nz * fm;
            // 마찰: 접촉면을 따라 미끄러지는 속도를 거스른다 (저속에서는 점성으로 제한해 떨림을 막는다)
            const t0 = vcx - vn * nx, t1 = vcy - vn * ny, t2 = vcz - vn * nz;
            const tm = Math.hypot(t0, t1, t2);
            if (tm > 1e-6) {
              const ft = Math.min(C.friction * fm, mc * C.frictionDamp * tm);
              fx -= (t0 / tm) * ft;
              fy -= (t1 / tm) * ft;
              fz -= (t2 / tm) * ft;
            }
            Fx += fx;
            Fy += fy;
            Fz += fz;
            Tx += ry * fz - rz * fy;
            Ty += rz * fx - rx * fz;
            Tz += rx * fy - ry * fx;
          }
    }

    // 회전 운동 (몸체 좌표계에서 오일러 방정식)
    const wlx = R[0] * this.wx + R[3] * this.wy + R[6] * this.wz;
    const wly = R[1] * this.wx + R[4] * this.wy + R[7] * this.wz;
    const wlz = R[2] * this.wx + R[5] * this.wy + R[8] * this.wz;
    const Tlx = R[0] * Tx + R[3] * Ty + R[6] * Tz;
    const Tly = R[1] * Tx + R[4] * Ty + R[7] * Tz;
    const Tlz = R[2] * Tx + R[5] * Ty + R[8] * Tz;
    const I = this.inertia;
    const Iwx = I[0] * wlx + I[1] * wly + I[2] * wlz;
    const Iwy = I[3] * wlx + I[4] * wly + I[5] * wlz;
    const Iwz = I[6] * wlx + I[7] * wly + I[8] * wlz;
    const rx_ = Tlx - (wly * Iwz - wlz * Iwy);
    const ry_ = Tly - (wlz * Iwx - wlx * Iwz);
    const rz_ = Tlz - (wlx * Iwy - wly * Iwx);
    const J = this.invInertia;
    const alx = J[0] * rx_ + J[1] * ry_ + J[2] * rz_;
    const aly = J[3] * rx_ + J[4] * ry_ + J[5] * rz_;
    const alz = J[6] * rx_ + J[7] * ry_ + J[8] * rz_;
    let ax = R[0] * alx + R[1] * aly + R[2] * alz;
    let ay = R[3] * alx + R[4] * aly + R[5] * alz;
    let az = R[6] * alx + R[7] * aly + R[8] * alz;

    // 방향타: 물에 떠서 앞으로 나아갈 때만 듣는다 (우현 조타 = 시계 방향 = -y 회전)
    if (this.steer !== 0 && this.submerged > 0.04) {
      const vf = -(R[2] * this.vx + R[5] * this.vy + R[8] * this.vz);
      const eff = Math.max(-1, Math.min(1, vf / C.rudderSpeedRef));
      ay -= this.steer * C.rudder * eff;
    }

    this.vx += (Fx / M) * h;
    this.vy += (Fy / M) * h;
    this.vz += (Fz / M) * h;
    this.wx += ax * h;
    this.wy += ay * h;
    this.wz += az * h;

    // 폭주 방지
    const sp = Math.hypot(this.vx, this.vy, this.vz);
    if (sp > C.maxSpeed) {
      const s = C.maxSpeed / sp;
      this.vx *= s;
      this.vy *= s;
      this.vz *= s;
    }
    const wp = Math.hypot(this.wx, this.wy, this.wz);
    if (wp > C.maxAngular) {
      const s = C.maxAngular / wp;
      this.wx *= s;
      this.wy *= s;
      this.wz *= s;
    }

    this.x += this.vx * h;
    this.y += this.vy * h;
    this.z += this.vz * h;
    this.q.integrate(this.wx, this.wy, this.wz, h);
    this.updateR();
  }

  /* ---------------- 저장 ---------------- */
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
      throttle: this.throttle,
      chunks,
      damage,
      debris: this.debris,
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
    ship.refresh();
    [ship.x, ship.y, ship.z] = s.pos as [number, number, number];
    ship.q.set(s.q[0], s.q[1], s.q[2], s.q[3]);
    ship.updateR();
    [ship.vx, ship.vy, ship.vz] = s.v as [number, number, number];
    [ship.wx, ship.wy, ship.wz] = s.w as [number, number, number];
    ship.throttle = s.throttle;
    ship.debris = !!s.debris;
    ship.savePrev();
    return ship;
  }
}
