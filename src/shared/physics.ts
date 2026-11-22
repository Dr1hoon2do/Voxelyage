/**
 * 물리 엔진 (Rapier) 연결층.
 *
 * - 구조물(선박·잔해)은 칸을 직육면체로 합친 복합 콜라이더를 가진 동적 강체다.
 *   칸마다 질량이 있고(BLOCK_MASS), 질량중심은 Ship 이 계산한 값과 같다.
 * - 월드 지형은 청크마다 고체 칸을 직육면체로 합친 고정 콜라이더다. 구조물이 가까이 있을 때만 만들고 멀어지면 지운다.
 * - 부력·항력·돛·하중은 Ship.computeForces 가 계산해 힘으로 넣는다. 중력·접촉·마찰·충돌은 엔진이 한다.
 * - Ship 의 x/y/z/q/v/w 가 상태의 원본이다. 틱 시작에 바뀐 것이 있으면(블록 편집, 테스트, 위치 지정 등) 엔진에 밀어 넣고,
 *   엔진이 적분한 결과를 다시 Ship 으로 가져온다. 잠들기는 Ship.updateRest 로 우리가 정하고 엔진에 전한다.
 * - 충돌 충격은 접촉력 이벤트로 받아 피해 계산용 기록(Impact)으로 돌려준다.
 *
 * 단위는 게임 단위 그대로다: 길이 m, 질량 "물 1 m³ = 1", 중력 CONFIG.ship.gravity. 엔진은 단위를 따지지 않는다.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { BLOCK_MASS, BLOCK_SOLID } from './blocks';
import { CONFIG } from './config';
import type { Ship, ShipEnv } from './ship';
import { PlayerPhysics } from './playerBody';
import type { PlayerContext, PlayerInput, PlayerState } from './player';
import type { Chunk, World } from './world';
import { chunkKey } from './world';

let ready = false;
/** 엔진(WASM)을 한 번 초기화한다. Sim 을 만들기 전에 기다려야 한다 */
export async function initPhysics(): Promise<void> {
  if (ready) return;
  await RAPIER.init();
  ready = true;
}
export const physicsReady = (): boolean => ready;

/** 충돌로 생긴 충격 한 건: a 의 칸 (ax,ay,az)(로컬)이 b 의 칸 또는 월드 복셀과 부딪혔다 */
export interface Impact {
  a: Ship;
  ax: number; ay: number; az: number;
  /** 상대가 구조물이면 그 몸체 (월드 지형이면 null) */
  b: Ship | null;
  /** 상대 칸: 구조물이면 로컬 좌표, 월드면 월드 복셀 좌표 */
  bx: number; by: number; bz: number;
  /** 에너지 (J) */
  energy: number;
}

interface Rec {
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  version: number;
  /** 마지막으로 엔진과 맞춘 상태: x,y,z, qx,qy,qz,qw, vx,vy,vz, wx,wy,wz */
  last: Float64Array;
  pre: Float64Array; // 이번 서브스텝 직전 v(3), w(3)
  /** 주변 청크가 아직 없어 멈춰 기다리는 중 */
  waiting: boolean;
  fixed: boolean;
}

interface TerrainRec {
  body: RAPIER.RigidBody;
  version: number;
  used: number;
}

const SOLID_MIN_FORCE = 0.01;

type Box = [number, number, number, number, number, number]; // x0,y0,z0, 크기 x,y,z

/** 격자(ids, 크기 w×h×d, 0 = 빈칸)에서 같은 값끼리 직육면체로 합친다 (탐욕 병합) */
function mergeBoxes(ids: Uint16Array, w: number, h: number, d: number): Box[] {
  const done = new Uint8Array(ids.length);
  const out: Box[] = [];
  const at = (x: number, y: number, z: number): number => x + w * (z + d * y);
  for (let y = 0; y < h; y++)
    for (let z = 0; z < d; z++)
      for (let x = 0; x < w; x++) {
        const i = at(x, y, z);
        const id = ids[i];
        if (!id || done[i]) continue;
        let dx = 1;
        while (x + dx < w && ids[at(x + dx, y, z)] === id && !done[at(x + dx, y, z)]) dx++;
        let dz = 1;
        grow: while (z + dz < d) {
          for (let k = 0; k < dx; k++) {
            const j = at(x + k, y, z + dz);
            if (ids[j] !== id || done[j]) break grow;
          }
          dz++;
        }
        let dy = 1;
        grow2: while (y + dy < h) {
          for (let m = 0; m < dz; m++)
            for (let k = 0; k < dx; k++) {
              const j = at(x + k, y + dy, z + m);
              if (ids[j] !== id || done[j]) break grow2;
            }
          dy++;
        }
        for (let yy = 0; yy < dy; yy++)
          for (let zz = 0; zz < dz; zz++)
            for (let xx = 0; xx < dx; xx++) done[at(x + xx, y + yy, z + zz)] = 1;
        out.push([x, y, z, dx, dy, dz]);
      }
  return out;
}

export class Physics {
  readonly world: RAPIER.World;
  private readonly bodies = new Map<Ship, Rec>();
  private readonly byCollider = new Map<number, { ship: Ship } | { terrain: number }>();
  private readonly terrain = new Map<number, TerrainRec>();
  private readonly dirtyChunks = new Set<number>();
  private readonly queue = new RAPIER.EventQueue(true);
  private tick = 0;
  private readonly f = new Float64Array(6);
  readonly players: PlayerPhysics;

  constructor(private readonly gameWorld: World) {
    if (!ready) throw new Error('initPhysics() 를 먼저 기다려야 합니다');
    this.world = new RAPIER.World({ x: 0, y: -CONFIG.ship.gravity, z: 0 });
    this.players = new PlayerPhysics(this);
  }

  /** 콜라이더가 어느 구조물의 것인가 (지형이면 undefined) */
  shipOfCollider(handle: number): Ship | undefined {
    const r = this.byCollider.get(handle);
    return r && 'ship' in r ? r.ship : undefined;
  }

  /** 구조물의 한 점에 힘을 준다 (잠든 것은 무시: 먼저 깨워야 한다) */
  addForceToShip(s: Ship, fx: number, fy: number, fz: number, px: number, py: number, pz: number): void {
    const r = this.bodies.get(s);
    if (!r || s.asleep || s.pinned) return;
    r.body.addForceAtPoint({ x: fx, y: fy, z: fz }, { x: px, y: py, z: pz }, true);
  }

  applyImpulseToShip(s: Ship, ix: number, iy: number, iz: number, px: number, py: number, pz: number): void {
    const r = this.bodies.get(s);
    if (!r || s.asleep || s.pinned) return;
    r.body.applyImpulseAtPoint({ x: ix, y: iy, z: iz }, { x: px, y: py, z: pz }, true);
  }

  /** (x,y,z) 주변 반경 r 안의 지형 콜라이더를 만들어 둔다 (플레이어용) */
  ensureTerrainNear(x: number, y: number, z: number, r: number): void {
    for (let cy = Math.floor((y - r) / 16); cy <= Math.floor((y + r) / 16); cy++)
      for (let cz = Math.floor((z - r) / 16); cz <= Math.floor((z + r) / 16); cz++)
        for (let cx = Math.floor((x - r) / 16); cx <= Math.floor((x + r) / 16); cx++) {
          const k = chunkKey(cx, cy, cz);
          const rec = this.terrain.get(k);
          if (rec) {
            rec.used = this.tick;
            continue;
          }
          const c = this.gameWorld.getChunk(cx, cy, cz);
          if (c) this.buildTerrain(c);
        }
  }

  /** 월드 블록이 바뀌었다: 그 청크의 지형 콜라이더를 다음 틱에 다시 만든다 */
  blockChanged(x: number, y: number, z: number): void {
    this.dirtyChunks.add(chunkKey(x >> 4, y >> 4, z >> 4));
  }

  /** 엔진에서 이 몸체를 지운다 (몸체가 사라졌을 때) */
  remove(ship: Ship): void {
    const r = this.bodies.get(ship);
    if (!r) return;
    for (const c of r.colliders) this.byCollider.delete(c.handle);
    this.world.removeRigidBody(r.body);
    this.bodies.delete(ship);
  }

  /** 한 게임 틱을 진행한다. 이번 틱의 충격 기록을 돌려준다 */
  step(ships: Ship[], dt: number, env: ShipEnv, ctx?: PlayerContext, players: { p: PlayerState; input: PlayerInput }[] = []): Impact[] {
    this.tick++;
    const C = CONFIG.ship;
    const impacts: Impact[] = [];
    const active: Ship[] = [];
    const present = new Set<Ship>();
    const loaded: Ship[] = [];

    // 1) 구조물 준비: 몸체를 만들고 바뀐 상태를 엔진에 맞춘다
    for (const s of ships) {
      s.prepare(env);
      if (s.mass <= 0 || s.solid.length === 0) continue;
      present.add(s);
      const rec = this.ensureBody(s);
      this.syncIn(s, rec);
      // 주변 청크가 아직 없으면 멈춰서 기다린다 (바다로 떨어지거나 허공에서 떨어지지 않게)
      if (env.world.getBlock(Math.floor(s.x), Math.floor(s.y), Math.floor(s.z)) === -1) {
        if (!rec.body.isSleeping()) rec.body.sleep();
        rec.waiting = true;
        continue;
      }
      if (rec.waiting) {
        rec.waiting = false;
        if (!s.asleep) rec.body.wakeUp();
      }
      // 고정된 구조물: 엔진의 고정 몸체로 두고 포즈만 따른다
      const wantFixed = s.pinned;
      if (wantFixed !== rec.fixed) {
        rec.body.setBodyType(wantFixed ? RAPIER.RigidBodyType.Fixed : RAPIER.RigidBodyType.Dynamic, true);
        rec.fixed = wantFixed;
      }
      if (wantFixed) continue;
      loaded.push(s);
    }
    for (const s of [...this.bodies.keys()]) if (!present.has(s)) this.remove(s);
    this.rebuildDirtyTerrain();

    // 2) 플레이어 계획 (닿은 잠든 구조물을 깨울 수 있어서 구조물의 잠들기/깨우기보다 먼저)
    const live: { p: PlayerState; rec: import('./playerBody').PlayerRec }[] = [];
    if (ctx) {
      for (const e of players) {
        this.players.plan(ctx, e.p, e.input, dt);
        const rec = this.players.recOf(e.p)!;
        if (!rec.disabled && !rec.waiting) live.push({ p: e.p, rec });
      }
    }

    // 3) 구조물의 잠들기/깨우기와 지형
    for (const s of loaded) {
      const rec = this.bodies.get(s)!;
      if (s.asleep) {
        if (!rec.body.isSleeping()) rec.body.sleep();
        this.touchTerrain(s); // 잠든 동안에도 밑의 지형 콜라이더를 지우지 않는다 (지우면 깨어난다)
      } else {
        if (rec.body.isSleeping()) rec.body.wakeUp();
        this.ensureTerrain(s);
        active.push(s);
      }
    }

    const sub = C.substeps;
    const h = dt / sub;
    this.world.timestep = h;
    for (let k = 0; k < sub; k++) {
      for (const s of active) {
        const rec = this.bodies.get(s)!;
        s.computeForces(env, this.f);
        const b = rec.body;
        b.resetForces(true);
        b.resetTorques(true);
        b.addForce({ x: this.f[0], y: this.f[1], z: this.f[2] }, true);
        b.addTorque({ x: this.f[3], y: this.f[4], z: this.f[5] }, true);
        rec.pre[0] = s.vx; rec.pre[1] = s.vy; rec.pre[2] = s.vz;
        rec.pre[3] = s.wx; rec.pre[4] = s.wy; rec.pre[5] = s.wz;
      }
      for (const e of live) this.players.applyForces(e.rec, k === 0);
      this.world.step(this.queue);
      this.collectImpacts(h, impacts);
      for (const s of active) this.syncOut(s, this.bodies.get(s)!);
    }
    for (const e of live) this.players.finish(e.p, e.rec);

    // 잠들기: 가만히 있으면 재운다. 닿아 있는 이웃이 깨어 있으면 함께 쉬게 될 때까지 기다린다
    // (이웃은 움직이는데 혼자 재우면 엔진이 그 접촉을 놓쳐 이웃이 뚫고 떨어진다)
    // 플레이어가 서 있는 구조물은 재우지 않는다 (사람이 내리거나 옮겨 가도 무게가 사라진 것에 맞춰 다시 움직여야 한다)
    const carrying = new Set<Ship>();
    for (const e of live) if (e.rec.ground && !e.rec.ground.pinned) carrying.add(e.rec.ground);
    for (const s of carrying) s.wake(); // 쉬는 시간도 0 으로 되돌린다
    const due = new Set<Ship>();
    for (const s of active) if (s.restDue(dt) && !carrying.has(s)) due.add(s);
    for (let changed = true; changed && due.size; ) {
      changed = false;
      for (const s of due) {
        for (const n of this.touching(s)) {
          if (n !== s && !n.asleep && !due.has(n)) {
            due.delete(s);
            changed = true;
            break;
          }
        }
      }
    }
    for (const s of due) {
      s.fallAsleep();
      this.sleepBody(s);
    }
    for (const s of present) {
      if (s.asleep && !s.pinned) {
        const r = this.bodies.get(s)!;
        if (!r.body.isSleeping()) s.wake();
      }
    }
    this.sweepTerrain();
    return impacts;
  }

  /** 이 몸체와 접촉 중인 다른 구조물들 */
  private touching(s: Ship): Ship[] {
    const rec = this.bodies.get(s);
    const out: Ship[] = [];
    if (!rec) return out;
    for (const c of rec.colliders) {
      this.world.contactPairsWith(c, (o) => {
        const r = this.byCollider.get(o.handle);
        if (r && 'ship' in r && r.ship !== s) out.push(r.ship);
      });
    }
    return out;
  }

  /* ---------------- 구조물 몸체 ---------------- */
  private ensureBody(s: Ship): Rec {
    let rec = this.bodies.get(s);
    if (!rec) {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(s.x, s.y, s.z).setRotation({ x: s.q.x, y: s.q.y, z: s.q.z, w: s.q.w }).setCanSleep(false),
      );
      rec = { body, colliders: [], version: -1, last: new Float64Array(13), pre: new Float64Array(6), waiting: false, fixed: false };
      this.bodies.set(s, rec);
      this.pushState(s, rec); // 만들 때의 포즈·속도를 그대로
    }
    if (rec.version !== s.version) this.rebuildColliders(s, rec);
    return rec;
  }

  private rebuildColliders(s: Ship, rec: Rec): void {
    for (const c of rec.colliders) {
      this.byCollider.delete(c.handle);
      this.world.removeCollider(c, false);
    }
    rec.colliders = [];
    const W = s.maxX - s.minX + 1, H = s.maxY - s.minY + 1, D = s.maxZ - s.minZ + 1;
    const ids = new Uint16Array(W * H * D);
    for (let i = 0; i < s.solid.length; i += 3) {
      const x = s.solid[i], y = s.solid[i + 1], z = s.solid[i + 2];
      ids[x - s.minX + W * (z - s.minZ + D * (y - s.minY))] = s.body.getBlock(x, y, z);
    }
    const C = CONFIG.ship;
    for (const [x, y, z, dx, dy, dz] of mergeBoxes(ids, W, H, D)) {
      const id = ids[x + W * (z + D * y)];
      const mass = BLOCK_MASS[id] * dx * dy * dz;
      const desc = RAPIER.ColliderDesc.cuboid(dx / 2, dy / 2, dz / 2)
        .setTranslation(s.minX + x + dx / 2 - s.comX, s.minY + y + dy / 2 - s.comY, s.minZ + z + dz / 2 - s.comZ)
        .setMass(mass)
        .setFriction(C.friction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(SOLID_MIN_FORCE);
      const col = this.world.createCollider(desc, rec.body);
      rec.colliders.push(col);
      this.byCollider.set(col.handle, { ship: s });
    }
    rec.version = s.version;
    // 질량중심이 옮겨졌을 수 있다: Ship.refresh 가 포즈를 보정해 두었으니 다시 맞춘다
    this.pushState(s, rec);
  }

  /** Ship 에서 바뀐 것이 있으면 엔진에 밀어 넣는다 */
  private syncIn(s: Ship, rec: Rec): void {
    const L = rec.last;
    if (
      L[0] !== s.x || L[1] !== s.y || L[2] !== s.z || L[3] !== s.q.x || L[4] !== s.q.y || L[5] !== s.q.z || L[6] !== s.q.w ||
      L[7] !== s.vx || L[8] !== s.vy || L[9] !== s.vz || L[10] !== s.wx || L[11] !== s.wy || L[12] !== s.wz
    ) this.pushState(s, rec);
  }

  private pushState(s: Ship, rec: Rec): void {
    const b = rec.body;
    const wake = !s.asleep;
    b.setTranslation({ x: s.x, y: s.y, z: s.z }, wake);
    b.setRotation({ x: s.q.x, y: s.q.y, z: s.q.z, w: s.q.w }, wake);
    b.setLinvel({ x: s.vx, y: s.vy, z: s.vz }, wake);
    b.setAngvel({ x: s.wx, y: s.wy, z: s.wz }, wake);
    this.remember(s, rec);
  }

  private remember(s: Ship, rec: Rec): void {
    const L = rec.last;
    L[0] = s.x; L[1] = s.y; L[2] = s.z;
    L[3] = s.q.x; L[4] = s.q.y; L[5] = s.q.z; L[6] = s.q.w;
    L[7] = s.vx; L[8] = s.vy; L[9] = s.vz;
    L[10] = s.wx; L[11] = s.wy; L[12] = s.wz;
  }

  /** 엔진이 적분한 상태를 Ship 으로 가져온다 */
  private syncOut(s: Ship, rec: Rec): void {
    const b = rec.body;
    const t = b.translation(), r = b.rotation(), v = b.linvel(), w = b.angvel();
    s.x = t.x; s.y = t.y; s.z = t.z;
    s.q.set(r.x, r.y, r.z, r.w);
    s.vx = v.x; s.vy = v.y; s.vz = v.z;
    s.wx = w.x; s.wy = w.y; s.wz = w.z;
    s.updateR();
    this.remember(s, rec);
  }

  private sleepBody(s: Ship): void {
    const rec = this.bodies.get(s);
    if (!rec) return;
    rec.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    rec.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.remember(s, rec);
    rec.body.sleep();
  }

  /* ---------------- 월드 지형 ---------------- */
  /** 이미 있는 주변 지형 콜라이더를 "쓰는 중"으로 표시만 한다 */
  private touchTerrain(s: Ship): void {
    const r = s.radius + 3;
    const x0 = Math.floor((s.x - r) / 16), x1 = Math.floor((s.x + r) / 16);
    const y0 = Math.floor((s.y - r) / 16), y1 = Math.floor((s.y + r) / 16);
    const z0 = Math.floor((s.z - r) / 16), z1 = Math.floor((s.z + r) / 16);
    for (let cy = y0; cy <= y1; cy++)
      for (let cz = z0; cz <= z1; cz++)
        for (let cx = x0; cx <= x1; cx++) {
          const rec = this.terrain.get(chunkKey(cx, cy, cz));
          if (rec) rec.used = this.tick;
        }
  }

  /** 몸체 주변 청크의 지형 콜라이더를 만들어 둔다 */
  private ensureTerrain(s: Ship): void {
    const r = s.radius + 3;
    const x0 = Math.floor((s.x - r) / 16), x1 = Math.floor((s.x + r) / 16);
    const y0 = Math.floor((s.y - r) / 16), y1 = Math.floor((s.y + r) / 16);
    const z0 = Math.floor((s.z - r) / 16), z1 = Math.floor((s.z + r) / 16);
    for (let cy = y0; cy <= y1; cy++)
      for (let cz = z0; cz <= z1; cz++)
        for (let cx = x0; cx <= x1; cx++) {
          const k = chunkKey(cx, cy, cz);
          const rec = this.terrain.get(k);
          if (rec) {
            rec.used = this.tick;
            continue;
          }
          const c = this.gameWorld.getChunk(cx, cy, cz);
          if (c) this.buildTerrain(c);
        }
  }

  private buildTerrain(c: Chunk): void {
    const old = this.terrain.get(c.k);
    if (old) this.world.removeRigidBody(old.body);
    const ids = new Uint16Array(4096);
    let any = false;
    const d = c.data;
    for (let i = 0; i < 4096; i++) {
      const id = d[i];
      if (id && BLOCK_SOLID[id] === 1) {
        ids[i] = 1; // 지형은 재질을 구분하지 않고 합친다
        any = true;
      }
    }
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.cx * 16, c.cy * 16, c.cz * 16));
    if (any) {
      for (const [x, y, z, dx, dy, dz] of mergeBoxes(ids, 16, 16, 16)) {
        // mergeBoxes 의 인덱스는 x + w*(z + d*y) 이고 청크 데이터도 lx + lz*16 + ly*256 이라 같은 순서다
        const col = this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(dx / 2, dy / 2, dz / 2)
            .setTranslation(x + dx / 2, y + dy / 2, z + dz / 2)
            .setFriction(CONFIG.ship.friction)
            .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
            .setRestitution(0)
            .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min),
          body,
        );
        this.byCollider.set(col.handle, { terrain: c.k });
      }
    }
    this.terrain.set(c.k, { body, version: 0, used: this.tick });
  }

  private rebuildDirtyTerrain(): void {
    if (!this.dirtyChunks.size) return;
    for (const k of this.dirtyChunks) {
      const rec = this.terrain.get(k);
      if (!rec) continue; // 아직 만들지 않은 곳은 필요할 때 새로 만든다
      const c = this.gameWorld.chunks.get(k);
      if (c) this.buildTerrain(c);
      else {
        this.world.removeRigidBody(rec.body);
        this.terrain.delete(k);
      }
    }
    this.dirtyChunks.clear();
  }

  /** 오래 쓰이지 않은 지형 콜라이더를 지운다 */
  private sweepTerrain(): void {
    if (this.tick % 120 !== 0) return;
    for (const [k, rec] of this.terrain) {
      if (this.tick - rec.used > 240) {
        for (let i = 0; i < rec.body.numColliders(); i++) this.byCollider.delete(rec.body.collider(i).handle);
        this.world.removeRigidBody(rec.body);
        this.terrain.delete(k);
      }
    }
  }

  /* ---------------- 충격 ---------------- */
  private velAt(s: Ship, rec: Rec, px: number, py: number, pz: number, out: number[]): void {
    const rx = px - s.x, ry = py - s.y, rz = pz - s.z;
    const p = rec.pre;
    out[0] = p[0] + (p[4] * rz - p[5] * ry);
    out[1] = p[1] + (p[5] * rx - p[3] * rz);
    out[2] = p[2] + (p[3] * ry - p[4] * rx);
  }

  private shipOf(handle: number): { ship: Ship } | { terrain: number } | undefined {
    return this.byCollider.get(handle);
  }

  private collectImpacts(h: number, out: Impact[]): void {
    const minV = CONFIG.work.impactMinSpeed;
    const massUnit = CONFIG.ship.massUnitKg;
    const va = [0, 0, 0], vb = [0, 0, 0];
    const seen = new Set<string>();
    this.queue.drainContactForceEvents((ev) => {
      const A = this.shipOf(ev.collider1()), B = this.shipOf(ev.collider2());
      if (!A || !B) return;
      const sa = 'ship' in A ? A.ship : null;
      const sb = 'ship' in B ? B.ship : null;
      if (!sa && !sb) return;
      const ship = (sa ?? sb)!;
      const other = sa && sb ? sb : null;
      const key = other ? `${ship.id}|${other.id}` : `${ship.id}|t`;
      if (seen.has(key)) return; // 같은 쌍은 한 번만 (접촉점 전체를 한꺼번에 본다)
      const ra = this.bodies.get(ship)!;
      const rb = other ? this.bodies.get(other)! : null;
      // 빠르게 다가오는 접촉이 있는가
      const c1 = this.world.getCollider(ev.collider1()), c2 = this.world.getCollider(ev.collider2());
      const pts: { x: number; y: number; z: number }[] = [];
      let nx = 0, ny = 1, nz = 0;
      this.world.contactPair(c1, c2, (m) => {
        const n = m.normal();
        nx = n.x; ny = n.y; nz = n.z;
        for (let i = 0; i < m.numSolverContacts(); i++) {
          const sp = m.solverContactPoint(i);
          if (sp) pts.push(sp);
        }
      });
      if (!pts.length) return;
      // 법선은 collider1 에서 collider2 쪽이다. 접근 속도는 (2 의 속도 - 1 의 속도)·n 의 음수
      let fastest = 0;
      for (const p of pts) {
        let rel: number;
        if (other && rb) {
          this.velAt(ship, ra, p.x, p.y, p.z, va);
          this.velAt(other, rb, p.x, p.y, p.z, vb);
          rel = (vb[0] - va[0]) * nx + (vb[1] - va[1]) * ny + (vb[2] - va[2]) * nz;
          if (!sa) rel = -rel; // collider1 이 other 쪽이면 부호가 뒤집힌다
        } else {
          this.velAt(ship, ra, p.x, p.y, p.z, va);
          const d = va[0] * nx + va[1] * ny + va[2] * nz;
          rel = sa ? -d : d; // 지형 쪽에서 본 법선
        }
        fastest = Math.max(fastest, Math.abs(rel));
      }
      if (fastest < minV) return;
      seen.add(key);
      const meff = other ? 1 / (1 / ship.mass + 1 / other.mass) : ship.mass;
      const energy = (0.5 * meff * massUnit * fastest * fastest) / pts.length;
      for (const p of pts) {
        const imp = this.locateImpact(ship, other, p, nx, ny, nz, sa === ship);
        if (imp) out.push({ ...imp, energy });
      }
      void h;
    });
  }

  /** 접촉점이 닿은 칸들을 찾는다 */
  private locateImpact(
    ship: Ship, other: Ship | null, p: { x: number; y: number; z: number },
    nx: number, ny: number, nz: number, shipIsFirst: boolean,
  ): Omit<Impact, 'energy'> | null {
    // 법선 방향 ±: 접촉점에서 ship 쪽 / 상대 쪽으로 조금씩 들어가 본다
    const eps = 0.06;
    for (const sign of [1, -1]) {
      const sx = shipIsFirst ? -sign : sign; // ship 안쪽으로 가는 방향
      const lp = ship.worldToLocal(p.x + nx * eps * sx, p.y + ny * eps * sx, p.z + nz * eps * sx, { x: 0, y: 0, z: 0 });
      const ax = Math.floor(lp.x), ay = Math.floor(lp.y), az = Math.floor(lp.z);
      if (!ship.isSolidCell(ax, ay, az)) continue;
      const ox = p.x - nx * eps * sx, oy = p.y - ny * eps * sx, oz = p.z - nz * eps * sx;
      if (other) {
        const lo = other.worldToLocal(ox, oy, oz, { x: 0, y: 0, z: 0 });
        const bx = Math.floor(lo.x), by = Math.floor(lo.y), bz = Math.floor(lo.z);
        if (!other.isSolidCell(bx, by, bz)) continue;
        return { a: ship, ax, ay, az, b: other, bx, by, bz };
      }
      const bx = Math.floor(ox), by = Math.floor(oy), bz = Math.floor(oz);
      if (!this.gameWorld.isSolid(bx, by, bz)) continue;
      return { a: ship, ax, ay, az, b: null, bx, by, bz };
    }
    return null;
  }
}
