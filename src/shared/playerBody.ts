/**
 * 플레이어 = Rapier 의 회전 잠금 캡슐 강체 + 이동 컨트롤러.
 *
 * 몸 콜라이더의 접촉 마찰은 0 이다 (벽에 붙지 않고, 경사를 엔진이 알아서 미끄러진다).
 * 서 있기·걷기의 "발바닥 마찰"은 여기서 직접 계산한다:
 *   발밑 면(법선 n)을 기준으로 목표 속도(없으면 정지)에 맞추는 힘을 몸에 주고, 같은 크기의 반대 힘을 발판에 준다.
 *   힘은 마찰 한도 μ·N 으로 잘린다 → 한도를 넘는 가파른 면에서는 못 버티고 미끄러지고, 걸어서 거슬러 오를 수 없다.
 * 발판이 움직이는 구조물이면 발판 속도에 맞추므로 같이 실려 간다 (좌표 변환 없음).
 * 무게·밀기·걷기 반작용은 접촉과 작용·반작용 힘으로 엔진이 처리한다.
 * 수영·날기는 속도 목표를 향한 힘으로 구현한다 (중력 0).
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from './config';
import { yawTwist } from './math3d';
import type { Physics } from './physics';
import { inWater, type PlayerContext, type PlayerInput, type PlayerState } from './player';
import type { Ship } from './ship';
import { waterSurface } from './water';

const R = CONFIG.player.width / 2; // 반지름
const H = CONFIG.player.height;
const HALF_SEG = (H - 2 * R) / 2; // 캡슐 가운데 원기둥 반높이
const CENTER = H / 2; // 발에서 캡슐 중심까지
const STEEP_NY = Math.cos((50 * Math.PI) / 180); // 이 법선 y 보다 가파르면 서지 못한다
const MU = 1.2; // 발바닥 마찰 계수 (≈ 50°)
const STEP_UP = 0.4;
const SNAP = 0.12; // 이 거리 안의 바닥은 닿은 것으로 본다
const PROBE_OFFS: ReadonlyArray<readonly [number, number]> = [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]];

interface Vec { x: number; y: number; z: number }

export interface PlayerRec {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  /** 이 틱에 몸에 줄 힘 (질량 단위 × m/s²) */
  fx: number; fy: number; fz: number;
  /** 한 번만 줄 충격량 (점프) */
  ix: number; iy: number; iz: number;
  /** 발판에 가할 반작용 (발판 몸체, 월드 점, 힘) */
  react: { ship: Ship | null; px: number; py: number; pz: number; fx: number; fy: number; fz: number } | null;
  /** 반작용 충격량(점프) */
  reactImp: { ship: Ship; px: number; py: number; pz: number; ix: number; iy: number; iz: number } | null;
  last: [number, number, number];
  mass: number;
  disabled: boolean;
  waiting: boolean;
  ground: Ship | null;
  /** 직전 틱 발판 속도 (발판 가속도를 앞먹임하려고) */
  gvPrev: [number, number, number] | null;
}

const capsuleShape = (r: number): RAPIER.Capsule => new RAPIER.Capsule(HALF_SEG, r);

export class PlayerPhysics {
  private readonly recs = new Map<PlayerState, PlayerRec>();
  private readonly body = capsuleShape(R);
  private readonly wake = capsuleShape(R + 0.15);
  private readonly rot = { x: 0, y: 0, z: 0, w: 1 };

  constructor(private readonly phys: Physics) {}

  recOf(p: PlayerState): PlayerRec | undefined {
    return this.recs.get(p);
  }

  allRecs(): IterableIterator<[PlayerState, PlayerRec]> {
    return this.recs.entries();
  }

  private ensure(p: PlayerState): PlayerRec {
    let rec = this.recs.get(p);
    if (rec) return rec;
    const world = this.phys.world;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y + CENTER, p.z).lockRotations().setCanSleep(false).setGravityScale(CONFIG.player.gravity / CONFIG.ship.gravity),
    );
    const m = p.mass / CONFIG.ship.massUnitKg;
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF_SEG, R)
        .setMass(m)
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min),
      body,
    );
    rec = { body, collider, fx: 0, fy: 0, fz: 0, ix: 0, iy: 0, iz: 0, react: null, reactImp: null, last: [p.x, p.y, p.z], mass: m, disabled: false, waiting: false, ground: null, gvPrev: null };
    this.recs.set(p, rec);
    return rec;
  }

  /**
   * 틱 시작: 상태 점검, 바닥·물 판정, 이번 틱에 줄 힘을 정한다. 실제 적용은 applyForces.
   */
  plan(ctx: PlayerContext, p: PlayerState, input: PlayerInput, dt: number): void {
    const C = CONFIG.player;
    const rec = this.ensure(p);
    const body = rec.body;
    rec.fx = rec.fy = rec.fz = 0;
    rec.ix = rec.iy = rec.iz = 0;
    rec.react = null;
    rec.reactImp = null;
    rec.ground = null;
    const prevGv = rec.gvPrev;
    rec.gvPrev = null; // 이 틱에 발판에 서 있지 않으면 앞먹임 기록을 버린다

    if (input.toggleFly) {
      p.fly = !p.fly;
      if (p.fly) p.mounted = 0;
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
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
        const seat = ship.helmSeat({ x: 0, y: 0, z: 0 })!;
        const w = ship.localToWorld(seat.x, seat.y, seat.z, { x: 0, y: 0, z: 0 });
        p.x = w.x;
        p.y = w.y;
        p.z = w.z;
        p.vx = p.vy = p.vz = 0;
        p.onGround = true;
        p.groundShip = ship.id;
        p.inWater = p.headUnder = false;
        if (!rec.disabled) {
          body.setEnabled(false);
          rec.disabled = true;
        }
        rec.last = [p.x, p.y, p.z];
        return;
      }
    }
    if (rec.disabled) {
      body.setEnabled(true);
      rec.disabled = false;
      body.setTranslation({ x: p.x, y: p.y + CENTER, z: p.z }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }

    // 주변 청크가 아직 없으면 떨어지지 않고 기다린다 (자동 생성 월드는 읽으면 만들어진다)
    ctx.world.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
    if (!ctx.world.hasChunkAt(p.x, p.y, p.z)) {
      body.sleep();
      rec.waiting = true;
      return;
    }
    if (rec.waiting) {
      rec.waiting = false;
      body.wakeUp();
    }

    // 몸무게가 바뀌었으면 질량을 맞춘다
    const m = p.mass / CONFIG.ship.massUnitKg;
    if (Math.abs(m - rec.mass) > 1e-6) {
      rec.collider.setMass(m);
      rec.mass = m;
    }
    // 밖에서 위치를 옮겼으면(순간이동·리스폰·테스트) 몸도 옮긴다
    if (Math.abs(p.x - rec.last[0]) + Math.abs(p.y - rec.last[1]) + Math.abs(p.z - rec.last[2]) > 1e-4) {
      body.setTranslation({ x: p.x, y: p.y + CENTER, z: p.z }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    body.wakeUp();
    const t = body.translation();
    const v = body.linvel();
    const px = t.x, py = t.y - CENTER, pz = t.z; // 발 위치 (엔진 기준)
    this.phys.ensureTerrainNear(px, py + CENTER, pz, 6);

    // 닿아 있는(근처의) 잠든 구조물은 깨운다 (깨어 있는 몸과 잠든 몸의 접촉은 엔진이 놓친다)
    this.rot.w = 1;
    this.phys.world.intersectionsWithShape(
      { x: px, y: py + CENTER, z: pz }, this.rot, this.wake,
      (c) => {
        const s = this.phys.shipOfCollider(c.handle);
        if (s && s.asleep && !s.pinned) s.wake();
        return true;
      },
      undefined, undefined, rec.collider, rec.body,
    );

    // ---- 바닥 판정 ----
    // 1) 엔진이 알려 주는 실제 접촉(면 법선·접촉점) 중 가장 위쪽을 받치는 것
    // 2) 접촉이 없으면 발밑 광선 몇 개로 가까운 바닥을 찾는다 (내리막·계단을 내려갈 때 떠 버리지 않게)
    let gToi = Infinity, gn: Vec = { x: 0, y: 1, z: 0 }, gp: Vec = { x: px, y: py, z: pz };
    let gShip: Ship | null = null, gBody: RAPIER.RigidBody | null = null;
    let bestNy = -Infinity;
    const walls: [number, number][] = []; // 닿은 가파른 면(벽·급경사)의 수평 법선 (몸 쪽을 향함)
    const world = this.phys.world;
    const cx = px, cy = py + CENTER, cz = pz;
    world.contactPairsWith(rec.collider, (other) => {
      world.contactPair(rec.collider, other, (m) => {
        const nm = m.normal();
        for (let i = 0; i < m.numSolverContacts(); i++) {
          const sp = m.solverContactPoint(i);
          if (!sp) continue;
          // 법선이 접촉점에서 몸 중심 쪽을 향하게 부호를 맞춘다
          let nx = nm.x, ny = nm.y, nz = nm.z;
          if (nx * (cx - sp.x) + ny * (cy - sp.y) + nz * (cz - sp.z) < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }
          if (ny < STEEP_NY) {
            const hl = Math.hypot(nx, nz);
            if (hl > 0.2) walls.push([nx / hl, nz / hl]);
          }
          if (sp.y > py + R + 0.05) continue; // 발밑 구 아래쪽 접촉만 (옆면·머리 접촉은 바닥이 아니다)
          if (ny > bestNy) {
            bestNy = ny;
            gn = { x: nx, y: ny, z: nz };
            gp = { x: sp.x, y: sp.y, z: sp.z };
            gToi = R; // 닿아 있다
            gBody = other.parent();
            gShip = this.phys.shipOfCollider(other.handle) ?? null;
          }
        }
      });
    });
    if (gToi === Infinity) {
      for (const [ox, oz] of PROBE_OFFS) {
        const ray = new RAPIER.Ray({ x: px + ox, y: py + R, z: pz + oz }, { x: 0, y: -1, z: 0 });
        const hit = world.castRayAndGetNormal(ray, R + SNAP + 0.02, true, undefined, undefined, rec.collider, rec.body);
        if (!hit || hit.timeOfImpact >= gToi) continue;
        gToi = hit.timeOfImpact;
        const n = hit.normal;
        gn = n.x * n.x + n.y * n.y + n.z * n.z > 1e-6 ? { x: n.x, y: n.y, z: n.z } : { x: 0, y: 1, z: 0 };
        gp = ray.pointAt(hit.timeOfImpact);
        gBody = hit.collider.parent();
        gShip = this.phys.shipOfCollider(hit.collider.handle) ?? null;
      }
    }
    const touching = gToi - R <= SNAP;
    const walkable = touching && gn.y >= STEEP_NY;

    // ---- 물 ----
    // 구조물 위에 서 있을 때는 물이 가슴(0.8m)까지 차야 헤엄친다 (수면 근처에서 출렁이는 구조물 위에서 떨리지 않게)
    const wetY = walkable && gShip ? 0.8 : 0.4;
    const wet = !p.fly && inWater(ctx, px, py + wetY, pz);
    const head = inWater(ctx, px, py + C.eye, pz);
    p.inWater = wet;
    p.headUnder = head;
    p.wetT = wet ? 0.5 : Math.max(0, p.wetT - dt);

    p.onGround = walkable && !wet && !p.fly;
    p.groundShip = p.onGround && gShip ? gShip.id : 0;
    rec.ground = p.onGround ? gShip : null;

    // ---- 이동 의도 ----
    const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
    const mf = input.moveZ, mr = input.moveX;
    let wx = -sinY * mf + cosY * mr, wz = -cosY * mf - sinY * mr;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
    }
    let speed = (input.sprint ? C.sprint : C.walk) * p.speedMul;
    if (p.fly) speed = input.sprint ? C.flySprint : C.fly;
    if (wet) speed *= C.swim.speedMul;
    let wantX = wx * speed, wantZ = wz * speed;
    // 가파른 면(벽·급경사)으로 밀고 들어가려는 성분은 뺀다. 안 그러면 그 면을 램프처럼 타고 올라가 버린다
    for (const [nx, nz] of walls) {
      const d = wantX * nx + wantZ * nz;
      if (d < 0) {
        wantX -= d * nx;
        wantZ -= d * nz;
      }
    }
    const moving = Math.abs(mf) + Math.abs(mr) > 0.1;
    const mass = m;
    const g = CONFIG.player.gravity;

    const body0 = body;
    void body0;
    const gscale = (s: number): void => body.setGravityScale(s, false);

    if (p.fly) {
      gscale(0);
      const wy = ((input.jump ? 1 : 0) - (input.down ? 1 : 0)) * speed * 0.8;
      rec.fx = mass * (wantX - v.x) * 10;
      rec.fz = mass * (wantZ - v.z) * 10;
      rec.fy = mass * (wy - v.y) * 10;
      p.wetT = 0;
    } else if (wet) {
      gscale(0);
      let target: number;
      if (input.jump) target = C.swim.up;
      else if (input.down) target = -C.swim.down;
      else {
        // 아무것도 누르지 않으면 수면으로 떠올라 가슴 높이쯤에서 균형을 잡는다
        const S = waterSurface(ctx.world, px, py + 0.4, pz);
        target = Math.max(-C.swim.sink * 2, Math.min(C.swim.floatUp * 1.5, (S - 1 - py) * 4));
      }
      // 벽(뭍·선체 가장자리)에 막히면 기어오른다
      if (moving && this.blockedAhead(rec, px, py, pz, wx, wz, 0)) target = Math.max(target, C.swim.climb);
      rec.fx = mass * (wantX - v.x) * C.swim.accel;
      rec.fz = mass * (wantZ - v.z) * C.swim.accel;
      rec.fy = mass * (target - v.y) * 6;
      if (input.jump && !head) rec.iy = mass * Math.max(0, C.swim.hop - v.y);
    } else {
      gscale(CONFIG.player.gravity / CONFIG.ship.gravity);
      if (v.y < -C.maxFall) rec.fy = mass * (-C.maxFall - v.y) * 10; // 종단 속도
      if (walkable) {
        // 발바닥 마찰 컨트롤러
        const gv = gBody && !gBody.isFixed() ? gBody.velocityAtPoint(gp) : { x: 0, y: 0, z: 0 };
        const rel = tang(v.x - gv.x, v.y - gv.y, v.z - gv.z, gn);
        const want = tang(wantX, 0, wantZ, gn);
        // 발판이 가속·회전하면 그 가속도를 앞먹임해서 같이 실려 가게 한다 (비례 제어만으로는 계속 미끄러진다)
        let fx = 0, fy = 0, fz = 0;
        if (prevGv && gShip) {
          const f = tang((gv.x - prevGv[0]) / dt, (gv.y - prevGv[1]) / dt, (gv.z - prevGv[2]) / dt, gn);
          fx = f.x;
          fy = f.y;
          fz = f.z;
        }
        rec.gvPrev = [gv.x, gv.y, gv.z];
        const gain = moving ? C.groundAccel : C.groundAccel * 5;
        let ax = (want.x - rel.x) * gain + fx, ay = (want.y - rel.y) * gain + fy, az = (want.z - rel.z) * gain + fz;
        const gt = tang(0, -g, 0, gn); // 면을 따라 흘러내리게 하는 중력 성분을 상쇄해 선다
        let Fx = mass * (ax - gt.x), Fy = mass * (ay - gt.y), Fz = mass * (az - gt.z);
        const maxF = MU * mass * g * gn.y;
        const fl = Math.hypot(Fx, Fy, Fz);
        if (fl > maxF) {
          const s = maxF / fl;
          Fx *= s;
          Fy *= s;
          Fz *= s;
        }
        void ax; void ay; void az;
        rec.fx = Fx;
        rec.fy += Fy;
        rec.fz = Fz;
        if (gShip) rec.react = { ship: gShip, px: gp.x, py: gp.y, pz: gp.z, fx: -Fx, fy: -Fy, fz: -Fz };
        // 계단: 앞이 막혔고 한 칸 올린 자리는 비어 있으면 올라선다
        if (moving && !input.jump) this.stepUp(rec, px, py, pz, wx, wz);
        if (input.jump) {
          const dv = C.jump * p.jumpMul - (v.y - gv.y);
          rec.iy = mass * Math.max(0, dv);
          if (gShip) rec.reactImp = { ship: gShip, px: gp.x, py: gp.y, pz: gp.z, ix: 0, iy: -rec.iy, iz: 0 };
          rec.fx = rec.fz = 0; // 뛰는 틱에는 마찰이 없다
          rec.fy = 0;
          rec.react = null;
        }
      } else {
        // 공중·가파른 면: 약한 공중 제어
        const k = C.airAccel;
        rec.fx = mass * (wantX - v.x) * k;
        rec.fz = mass * (wantZ - v.z) * k;
        // 물에서 나온 직후 벽에 붙어 있으면 이어서 기어오른다
        if (p.wetT > 0 && moving && this.blockedAhead(rec, px, py, pz, wx, wz, 0) && v.y < C.swim.climb) rec.fy = mass * (C.swim.climb - v.y) * 10;
      }
    }
  }

  /**
   * 앞 방향으로 조금 나간 자리에서 몸이 막히는가. 발바닥이 닿은 바닥과 완만한 경사(≤45°)는 막힌 것으로 치지 않게 몸을 0.12m 띄워서 본다
   */
  private blockedAhead(rec: PlayerRec, px: number, py: number, pz: number, dx: number, dz: number, lift = 0.12): boolean {
    const l = Math.hypot(dx, dz) || 1;
    const hit = this.phys.world.intersectionWithShape(
      { x: px + (dx / l) * 0.12, y: py + CENTER + lift, z: pz + (dz / l) * 0.12 }, this.rot, this.body,
      undefined, undefined, rec.collider, rec.body,
    );
    return !!hit;
  }

  /** 낮은 턱(≤0.4m)이 앞을 막고 있으면 그 위로 올라선다 */
  private stepUp(rec: PlayerRec, px: number, py: number, pz: number, dx: number, dz: number): void {
    if (!this.blockedAhead(rec, px, py, pz, dx, dz)) return;
    const l = Math.hypot(dx, dz) || 1;
    for (const h of [0.2, 0.3, STEP_UP]) {
      const free = !this.phys.world.intersectionWithShape(
        { x: px + (dx / l) * 0.14, y: py + CENTER + h + 0.02, z: pz + (dz / l) * 0.14 }, this.rot, this.body,
        undefined, undefined, rec.collider, rec.body,
      );
      if (free) {
        rec.body.setTranslation({ x: px, y: py + CENTER + h + 0.02, z: pz }, true);
        return;
      }
    }
  }

  /** 서브스텝마다: 이 틱에 정한 힘을 몸과 발판에 준다 */
  applyForces(rec: PlayerRec, first: boolean): void {
    const b = rec.body;
    b.resetForces(true);
    b.addForce({ x: rec.fx, y: rec.fy, z: rec.fz }, true);
    if (rec.react && rec.react.ship) this.phys.addForceToShip(rec.react.ship, rec.react.fx, rec.react.fy, rec.react.fz, rec.react.px, rec.react.py, rec.react.pz);
    if (first) {
      if (rec.ix || rec.iy || rec.iz) b.applyImpulse({ x: rec.ix, y: rec.iy, z: rec.iz }, true);
      if (rec.reactImp) this.phys.applyImpulseToShip(rec.reactImp.ship, rec.reactImp.ix, rec.reactImp.iy, rec.reactImp.iz, rec.reactImp.px, rec.reactImp.py, rec.reactImp.pz);
    }
  }

  /** 틱 끝: 엔진 상태를 플레이어 상태로 가져온다 */
  finish(p: PlayerState, rec: PlayerRec): void {
    if (rec.disabled || rec.waiting) return;
    const t = rec.body.translation(), v = rec.body.linvel();
    p.x = t.x;
    p.y = t.y - CENTER;
    p.z = t.z;
    const g = rec.ground;
    if (g) {
      const sv = g.velocityAt(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
      p.vx = v.x - sv.x;
      p.vy = v.y - sv.y;
      p.vz = v.z - sv.z;
      p.yaw += yawTwist(g.q, g.pq); // 선박이 방향을 틀면 시선도 같이 돈다 (수직축 회전만)
    } else {
      p.vx = v.x;
      p.vy = v.y;
      p.vz = v.z;
    }
    rec.last = [p.x, p.y, p.z];
  }
}

function tang(x: number, y: number, z: number, n: Vec): Vec {
  const d = x * n.x + y * n.y + z * n.z;
  return { x: x - d * n.x, y: y - d * n.y, z: z - d * n.z };
}
