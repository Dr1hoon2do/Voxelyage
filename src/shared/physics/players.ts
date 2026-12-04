/**
 * 플레이어 = Rapier 의 회전 잠금 캡슐 강체 + 이동 컨트롤러.
 *
 * 몸 콜라이더의 접촉 마찰은 0 이다 (벽에 붙지 않고, 경사를 엔진이 알아서 미끄러진다).
 * 서 있기·걷기의 "발바닥 마찰"은 여기서 직접 계산한다:
 *   발밑 면(법선 n)을 기준으로 목표 속도(없으면 정지)에 맞추는 힘을 몸에 주고, 같은 크기의 반대 힘을 발판에 준다.
 *   힘은 마찰 한도 μ·N 으로 잘린다 → 한도를 넘는 가파른 면에서는 못 버티고 미끄러지고, 걸어서 거슬러 오를 수 없다.
 * 발판이 움직이는 구조물이면 발판 속도·가속도에 맞추므로 같이 실려 간다 (좌표 변환 없음).
 * 무게·밀기·걷기 반작용은 접촉과 작용·반작용 힘으로 엔진이 처리한다.
 * 수영·날기는 속도 목표를 향한 힘으로 구현한다 (중력 0).
 *
 * 한 틱의 흐름: plan(상태 점검·판정·힘 결정) → applyForces(서브스텝마다) → finish(엔진 상태를 플레이어로).
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { trimRange } from '../ships/sailRig';
import { CONFIG } from '../core/config';
import { yawTwist } from '../core/math3d';
import { inWater, type PlayerContext, type PlayerInput, type PlayerState } from '../player';
import type { Ship } from '../ships/ship';
import { waterSurface } from '../world/water';
import type { PhysicsCore } from './core';
import { PLAYER_GROUPS, PLAYER_TERRAIN_QUERY } from './groups';

const R = CONFIG.player.width / 2; // 반지름
const H = CONFIG.player.height;
const HALF_SEG = (H - 2 * R) / 2; // 캡슐 가운데 원기둥 반높이
const CENTER = H / 2; // 발에서 캡슐 중심까지
const STEEP_NY = Math.cos((50 * Math.PI) / 180); // 이 법선 y 보다 가파르면 서지 못한다
const MU = 1.2; // 발바닥 마찰 계수 (≈ 50°)
const STEP_UP = 0.4;
/** 수면 위로 올라설 수 있는 턱의 높이(m) */
const LEDGE = 1.55;
const STEP_HEIGHTS = [0.2, 0.3, STEP_UP];
const SNAP = 0.12; // 이 거리 안의 바닥은 닿은 것으로 본다
const PROBE_OFFS: ReadonlyArray<readonly [number, number]> = [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]];
const GRAVITY_SCALE = CONFIG.player.gravity / CONFIG.ship.gravity;

interface Vec { x: number; y: number; z: number }

/** 발밑 판정 결과 */
interface Ground {
  /** 닿았는가 (가까운 바닥 포함) */
  touching: boolean;
  /** 올라설 수 있는 경사인가 */
  walkable: boolean;
  n: Vec;
  p: Vec;
  body: RAPIER.RigidBody | null;
  ship: Ship | null;
  /** 닿은 가파른 면(벽·급경사)의 수평 단위 법선 (몸 쪽을 향함) */
  walls: [number, number][];
}

export interface PlayerRec {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  /** 이 틱에 몸에 줄 힘 (질량 단위 × m/s²) */
  fx: number; fy: number; fz: number;
  /** 마지막으로 헤엄친 곳의 수면 높이 (물가 턱 오르기용) */
  surf?: number;
  /** 한 번만 줄 충격량 (점프) */
  ix: number; iy: number; iz: number;
  /** 발판에 가할 반작용 (서브스텝마다) */
  react: { ship: Ship; px: number; py: number; pz: number; fx: number; fy: number; fz: number } | null;
  /** 발판에 가할 반작용 충격량 (점프, 한 번) */
  reactImp: { ship: Ship; px: number; py: number; pz: number; ix: number; iy: number; iz: number } | null;
  /** 마지막으로 엔진과 맞춘 발 위치 (밖에서 옮겼는지 알아내려고) */
  last: [number, number, number];
  mass: number;
  /** 조타륜을 잡아 엔진에서 빼 둔 상태 */
  disabled: boolean;
  /** 주변 청크가 아직 없어 멈춰 기다리는 중 */
  waiting: boolean;
  ground: Ship | null;
  /** 직전 틱 발판 속도 (발판 가속도를 앞먹임하려고) */
  gvPrev: [number, number, number] | null;
  /** 이번 틱의 발밑 판정 (진단 기록용) */
  info: GroundInfo;
}

/** 발밑 판정 요약 (진단 기록·디버그용) */
export interface GroundInfo {
  touching: boolean;
  walkable: boolean;
  nx: number; ny: number; nz: number;
  /** 가파른 면에 닿아 막힌 수 */
  walls: number;
  /** 바닥이 구조물이면 그 id (아니면 0) */
  ship: number;
}

/** plan 안에서 방식별 메서드로 넘기는 한 틱의 값 묶음 */
interface Frame {
  px: number; py: number; pz: number;
  v: Vec;
  /** 입력 방향 (단위 이하) */
  wx: number; wz: number;
  /** 목표 속도 (벽 성분을 뺀 뒤) */
  wantX: number; wantZ: number;
  moving: boolean;
  head: boolean;
  /** 질량 (질량 단위) */
  m: number;
  dt: number;
}

const tang = (x: number, y: number, z: number, n: Vec): Vec => {
  const d = x * n.x + y * n.y + z * n.z;
  return { x: x - d * n.x, y: y - d * n.y, z: z - d * n.z };
};

export class PlayerController {
  private readonly recs = new Map<PlayerState, PlayerRec>();
  private readonly shape = new RAPIER.Capsule(HALF_SEG, R);
  private readonly wakeShape = new RAPIER.Capsule(HALF_SEG, R + 0.15);
  private readonly rot = { x: 0, y: 0, z: 0, w: 1 };

  constructor(private readonly core: PhysicsCore) {}

  /** 속도를 유지한 채 위치만 조금 옮긴다 (접속자 쪽 예측을 호스트 값에 맞추는 보정) */
  shift(p: PlayerState, dx: number, dy: number, dz: number): void {
    p.x += dx;
    p.y += dy;
    p.z += dz;
    const rec = this.recs.get(p);
    if (!rec) return;
    const t = rec.body.translation();
    rec.body.setTranslation({ x: t.x + dx, y: t.y + dy, z: t.z + dz }, true);
    rec.last = [p.x, p.y, p.z];
  }

  recOf(p: PlayerState): PlayerRec | undefined {
    return this.recs.get(p);
  }

  /** 플레이어가 세계에서 빠질 때(접속 종료): 몸(강체)을 치운다 */
  release(p: PlayerState): void {
    const rec = this.recs.get(p);
    if (!rec) return;
    this.core.registry.delete(rec.collider.handle);
    this.core.world.removeRigidBody(rec.body);
    this.recs.delete(p);
  }

  /* ---------------- 한 틱: 계획 ---------------- */
  /** 상태 점검, 바닥·물 판정, 이번 틱에 줄 힘을 정한다. 실제 적용은 applyForces. */
  plan(ctx: PlayerContext, p: PlayerState, input: PlayerInput, dt: number): void {
    const rec = this.ensure(p);
    const prevGv = rec.gvPrev;
    rec.fx = rec.fy = rec.fz = 0;
    rec.ix = rec.iy = rec.iz = 0;
    rec.react = null;
    rec.reactImp = null;
    rec.ground = null;
    rec.gvPrev = null; // 이 틱에 발판에 서 있지 않으면 앞먹임 기록을 버린다

    if (input.toggleFly) {
      p.fly = !p.fly;
      if (p.fly) p.mounted = 0;
      rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    if (p.rope) input = this.planRope(ctx, p, input, dt);
    if (p.oar) input = this.planOar(ctx, p, input);
    if (p.mounted && this.planMounted(ctx, p, rec, input, dt)) return;
    this.leaveMount(p, rec);
    if (!this.prepareBody(ctx, p, rec)) return;

    const t = rec.body.translation(), v = rec.body.linvel();
    const px = t.x, py = t.y - CENTER, pz = t.z; // 발 위치 (엔진 기준)
    this.core.terrain.watch(px, py + CENTER, pz, 6);
    this.wakeNearbyShips(rec, px, py, pz);

    const ground = this.probeGround(rec, px, py, pz);
    const gi = rec.info;
    gi.touching = ground.touching;
    gi.walkable = ground.walkable;
    gi.nx = ground.n.x; gi.ny = ground.n.y; gi.nz = ground.n.z;
    gi.walls = ground.walls.length;
    gi.ship = ground.ship ? ground.ship.id : 0;
    const C = CONFIG.player;
    // 구조물 위에 서 있을 때는 물이 가슴(0.8m)까지 차야 헤엄친다 (수면 근처에서 출렁이는 구조물 위에서 떨리지 않게)
    const wetY = ground.walkable && ground.ship ? 0.8 : 0.4;
    const wet = !p.fly && inWater(ctx, px, py + wetY, pz);
    const head = inWater(ctx, px, py + C.eye, pz);
    p.inWater = wet;
    p.headUnder = head;
    p.wetT = wet ? 0.5 : Math.max(0, p.wetT - dt);
    p.onGround = ground.walkable && !wet && !p.fly;
    p.groundShip = p.onGround && ground.ship ? ground.ship.id : 0;
    rec.ground = p.onGround ? ground.ship : null;

    // 이동 의도 (월드 축 목표 속도)
    const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
    const mf = input.moveZ, mr = input.moveX;
    let wx = -sinY * mf + cosY * mr, wz = -cosY * mf - sinY * mr;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
    }
    const sneaking = !!input.sneak && !p.fly;
    let speed = (sneaking ? C.walk * C.sneakMul : input.sprint ? C.sprint : C.walk) * p.speedMul;
    if (p.fly) speed = input.sprint ? C.flySprint : C.fly;
    if (wet) speed *= C.swim.speedMul;
    let wantX = wx * speed, wantZ = wz * speed;
    // 가파른 면(벽·급경사)으로 밀고 들어가려는 성분은 뺀다. 안 그러면 그 면을 램프처럼 타고 올라가 버린다
    for (const [nx, nz] of ground.walls) {
      const d = wantX * nx + wantZ * nz;
      if (d < 0) {
        wantX -= d * nx;
        wantZ -= d * nz;
      }
    }
    const moving = Math.abs(mf) + Math.abs(mr) > 0.1;
    const f: Frame = { px, py, pz, v, wx, wz, wantX, wantZ, moving, head, m: rec.mass, dt };

    if (p.fly) this.planFly(p, rec, input, speed, f);
    else if (wet) this.planSwim(ctx, rec, input, f);
    else {
      rec.body.setGravityScale(GRAVITY_SCALE, false);
      if (v.y < -C.maxFall) rec.fy = f.m * (-C.maxFall - v.y) * 10; // 종단 속도
      if (ground.walkable) this.planGround(p, rec, input, ground, prevGv, f);
      else this.planAir(p, rec, f);
    }
  }

  /* ---------------- 이동 방식별 힘 ---------------- */
  private planFly(p: PlayerState, rec: PlayerRec, input: PlayerInput, speed: number, f: Frame): void {
    rec.body.setGravityScale(0, false);
    const wy = ((input.jump ? 1 : 0) - (input.down ? 1 : 0)) * speed * 0.8;
    rec.fx = f.m * (f.wantX - f.v.x) * 10;
    rec.fz = f.m * (f.wantZ - f.v.z) * 10;
    rec.fy = f.m * (wy - f.v.y) * 10;
    p.wetT = 0;
  }

  private planSwim(ctx: PlayerContext, rec: PlayerRec, input: PlayerInput, f: Frame): void {
    const C = CONFIG.player;
    rec.body.setGravityScale(0, false);
    const S = waterSurface(ctx.world, f.px, f.py + 0.4, f.pz);
    rec.surf = S;
    const ledge = this.ledgeAhead(rec, f, S);
    let target: number;
    if (input.jump) target = f.py < (ledge ? S + LEDGE : S - 0.45) ? C.swim.up : 0; // 점프를 누르고 있으면 수면 근처까지 떠오른다
    else if (input.down) target = -C.swim.down;
    else target = -C.swim.sink; // 아무것도 누르지 않으면 가라앉는다
    // 앞에 수면 위 한 칸 이내의 턱(구조물·땅)이 있으면 타고 올라선다
    if (ledge) target = Math.max(target, C.swim.climb);
    rec.fx = f.m * (f.wantX - f.v.x) * C.swim.accel;
    rec.fz = f.m * (f.wantZ - f.v.z) * C.swim.accel;
    rec.fy = f.m * (target - f.v.y) * 6;
  }

  /** 발바닥 마찰 컨트롤러: 서기·걷기·점프·계단 */
  private planGround(p: PlayerState, rec: PlayerRec, input: PlayerInput, ground: Ground, prevGv: [number, number, number] | null, f: Frame): void {
    const C = CONFIG.player;
    const g = C.gravity;
    const { n: gn, p: gp, ship, body } = ground;
    const gv = body && !body.isFixed() ? body.velocityAtPoint(gp) : { x: 0, y: 0, z: 0 };
    const rel = tang(f.v.x - gv.x, f.v.y - gv.y, f.v.z - gv.z, gn);
    const want = tang(f.wantX, 0, f.wantZ, gn);
    // 발판이 가속·회전하면 그 가속도를 앞먹임해서 같이 실려 가게 한다 (비례 제어만으로는 계속 미끄러진다)
    let ffx = 0, ffy = 0, ffz = 0;
    if (prevGv && ship) {
      const a = tang((gv.x - prevGv[0]) / f.dt, (gv.y - prevGv[1]) / f.dt, (gv.z - prevGv[2]) / f.dt, gn);
      ffx = a.x;
      ffy = a.y;
      ffz = a.z;
    }
    rec.gvPrev = [gv.x, gv.y, gv.z];
    const gain = f.moving ? C.groundAccel : C.groundAccel * 5; // 서 있을 때는 더 세게 붙든다
    const ax = (want.x - rel.x) * gain + ffx, ay = (want.y - rel.y) * gain + ffy, az = (want.z - rel.z) * gain + ffz;
    const gt = tang(0, -g, 0, gn); // 면을 따라 흘러내리게 하는 중력 성분을 상쇄해 선다
    let Fx = f.m * (ax - gt.x), Fy = f.m * (ay - gt.y), Fz = f.m * (az - gt.z);
    const maxF = MU * f.m * g * gn.y;
    const fl = Math.hypot(Fx, Fy, Fz);
    if (fl > maxF) {
      const s = maxF / fl;
      Fx *= s;
      Fy *= s;
      Fz *= s;
    }
    rec.fx = Fx;
    rec.fy += Fy;
    rec.fz = Fz;
    if (ship) rec.react = { ship, px: gp.x, py: gp.y, pz: gp.z, fx: -Fx, fy: -Fy, fz: -Fz };
    // 계단: 앞이 막혔고 한 칸 올린 자리는 비어 있으면 올라선다
    if (f.moving && !input.jump) this.stepUp(rec, f.px, f.py, f.pz, f.wx, f.wz);
    if (input.jump) {
      rec.iy = f.m * Math.max(0, C.jump * p.jumpMul - (f.v.y - gv.y));
      if (ship) rec.reactImp = { ship, px: gp.x, py: gp.y, pz: gp.z, ix: 0, iy: -rec.iy, iz: 0 };
      rec.fx = rec.fy = rec.fz = 0; // 뛰는 틱에는 마찰이 없다
      rec.react = null;
    }
  }

  /** 앞이 막혀 있고, 수면 위 LEDGE 높이에서는 비어 있으면(= 턱이 그보다 낮다) true */
  private ledgeAhead(rec: PlayerRec, f: Frame, S: number): boolean {
    if (!f.moving || !this.blockedAhead(rec, f.px, f.py, f.pz, f.wx, f.wz, 0)) return false;
    const l = Math.hypot(f.wx, f.wz) || 1;
    const y = Math.max(f.py, S + LEDGE - 0.05); // 발이 턱 높이까지 올랐다고 쳤을 때
    return !this.core.world.intersectionWithShape(
      { x: f.px + (f.wx / l) * 0.3, y: y + CENTER + 0.02, z: f.pz + (f.wz / l) * 0.3 }, this.rot, this.shape,
      undefined, PLAYER_TERRAIN_QUERY, rec.collider, rec.body,
    );
  }

  /** 공중·가파른 면: 약한 공중 제어 */
  private planAir(p: PlayerState, rec: PlayerRec, f: Frame): void {
    const C = CONFIG.player;
    rec.fx = f.m * (f.wantX - f.v.x) * C.airAccel;
    rec.fz = f.m * (f.wantZ - f.v.z) * C.airAccel;
    // 물에서 막 나온 참이면 턱 위로 올라설 때까지 이어서 오른다
    if (p.wetT > 0 && rec.surf !== undefined && f.v.y < C.swim.climb && this.ledgeAhead(rec, f, rec.surf)) rec.fy = f.m * (C.swim.climb - f.v.y) * 10;
  }

  /* ---------------- 상태 준비 ---------------- */
  private ensure(p: PlayerState): PlayerRec {
    let rec = this.recs.get(p);
    if (rec) return rec;
    const { world, registry } = this.core;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y + CENTER, p.z).lockRotations().setCanSleep(false).setGravityScale(GRAVITY_SCALE),
    );
    const m = p.mass / CONFIG.ship.massUnitKg;
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF_SEG, R)
        .setMass(m)
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setCollisionGroups(PLAYER_GROUPS),
      body,
    );
    registry.set(collider.handle, { kind: 'player', player: p });
    rec = { body, collider, fx: 0, fy: 0, fz: 0, ix: 0, iy: 0, iz: 0, react: null, reactImp: null, last: [p.x, p.y, p.z], mass: m, disabled: false, waiting: false, ground: null, gvPrev: null, info: { touching: false, walkable: false, nx: 0, ny: 1, nz: 0, walls: 0, ship: 0 } };
    this.recs.set(p, rec);
    return rec;
  }

  /**
   * 돛 줄을 잡은 상태: 이동 키를 돛 조작으로 쓰고 몸은 그 자리에 둔다 (할야드: W/S = 올리기·내리기, 시트: A/D = 돛 각도).
   * 놓기 키·너무 멀어짐·조타륜 잡기·날기가 되면 놓는다. 이동 입력을 지운 입력을 돌려준다.
   */
  private planRope(ctx: PlayerContext, p: PlayerState, input: PlayerInput, dt: number): PlayerInput {
    const ship = ctx.getShip(p.rope);
    const group = ship?.sailGroupById(p.ropeGroup);
    const far = ship ? Math.hypot(p.x - ship.x, p.y - ship.y, p.z - ship.z) > ship.radius + 3 : true;
    if (!ship || !group || far || p.mounted || p.fly || input.dismount) {
      p.rope = 0;
      p.ropeGroup = 0;
      return input;
    }
    const S = CONFIG.ship.sail;
    // 잡은 줄에 따라 한 가지만 움직인다: 할야드는 W/S(위·아래 스틱)로 폄, 시트는 A/D(좌·우 스틱)로 각도
    if (p.ropeKind === 'halyard') group.set = Math.max(0, Math.min(1, group.set + input.moveZ * S.setRate * dt));
    else {
      const [lo, hi] = trimRange(group);
      group.trim = Math.max(lo, Math.min(hi, group.trim + input.moveX * S.trimRate * dt));
    }
    return { ...input, moveX: 0, moveZ: 0, sprint: false };
  }

  /**
   * 노를 잡은 상태: W/S 로 젓는다(앞으로/거꾸로). 몸은 그 자리에 둔다.
   * 놓기 키·너무 멀어짐·노가 사라짐·조타륜·돛 줄·날기가 되면 놓는다.
   */
  private planOar(ctx: PlayerContext, p: PlayerState, input: PlayerInput): PlayerInput {
    const ship = ctx.getShip(p.oar);
    const [x, y, z] = p.oarCell;
    const far = ship ? Math.hypot(p.x - ship.x, p.y - ship.y, p.z - ship.z) > ship.radius + 3 : true;
    if (!ship || ship.oarIndexAt(x, y, z) < 0 || far || p.mounted || p.rope || p.fly || input.dismount) {
      ship?.setOarCmd(x, y, z, 0);
      p.oar = 0;
      return input;
    }
    ship.setOarCmd(x, y, z, input.moveZ);
    return { ...input, moveX: 0, moveZ: 0, sprint: false };
  }

  /** 조타륜을 잡은 상태: 선박을 조종하고 키 자리에 고정된다. 계속 잡고 있으면 true */
  private planMounted(ctx: PlayerContext, p: PlayerState, rec: PlayerRec, input: PlayerInput, dt: number): boolean {
    const ship = ctx.getShip(p.mounted);
    if (!ship || !ship.helm || input.dismount) {
      p.mounted = 0;
      return false;
    }
    // 조타륜을 돌린다 (놓아도 그 자리에 남는다). 방향타 블록이 없으면 돌려도 소용없다
    ship.steer = Math.max(-1, Math.min(1, ship.steer + input.moveX * CONFIG.ship.rudder.wheelRate * dt));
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
      rec.body.setEnabled(false);
      rec.disabled = true;
    }
    rec.last = [p.x, p.y, p.z];
    return true;
  }

  /** 조타륜에서 내렸으면 몸을 다시 켠다 */
  private leaveMount(p: PlayerState, rec: PlayerRec): void {
    if (!rec.disabled) return;
    rec.body.setEnabled(true);
    rec.disabled = false;
    rec.body.setTranslation({ x: p.x, y: p.y + CENTER, z: p.z }, true);
    rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** 청크 대기, 질량, 순간이동을 점검하고 몸을 깨운다. 이번 틱에 움직일 수 있으면 true */
  private prepareBody(ctx: PlayerContext, p: PlayerState, rec: PlayerRec): boolean {
    // 주변 청크가 아직 없으면 떨어지지 않고 기다린다 (자동 생성 월드는 읽으면 만들어진다)
    ctx.world.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
    if (!ctx.world.hasChunkAt(p.x, p.y, p.z)) {
      rec.body.sleep();
      rec.waiting = true;
      return false;
    }
    if (rec.waiting) {
      rec.waiting = false;
      rec.body.wakeUp();
    }
    // 몸무게가 바뀌었으면 질량을 맞춘다
    const m = p.mass / CONFIG.ship.massUnitKg;
    if (Math.abs(m - rec.mass) > 1e-6) {
      rec.collider.setMass(m);
      rec.mass = m;
    }
    // 밖에서 위치를 옮겼으면(순간이동·리스폰·테스트) 몸도 옮긴다
    if (Math.abs(p.x - rec.last[0]) + Math.abs(p.y - rec.last[1]) + Math.abs(p.z - rec.last[2]) > 1e-4) {
      rec.body.setTranslation({ x: p.x, y: p.y + CENTER, z: p.z }, true);
      rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    rec.body.wakeUp();
    return true;
  }

  /** 닿아 있는(근처의) 잠든 구조물은 깨운다 (깨어 있는 몸과 잠든 몸의 접촉은 엔진이 놓친다) */
  private wakeNearbyShips(rec: PlayerRec, px: number, py: number, pz: number): void {
    const { world, registry } = this.core;
    world.intersectionsWithShape(
      { x: px, y: py + CENTER, z: pz }, this.rot, this.wakeShape,
      (c) => {
        const s = registry.shipOf(c.handle);
        if (s && s.asleep && !s.pinned) s.wake();
        return true;
      },
      undefined, undefined, rec.collider, rec.body,
    );
  }

  /**
   * 발밑 판정.
   * 1) 엔진이 알려 주는 실제 접촉(면 법선·접촉점) 중 가장 위쪽을 받치는 것
   * 2) 접촉이 없으면 발밑 광선 몇 개로 가까운 바닥을 찾는다 (내리막·계단을 내려갈 때 떠 버리지 않게)
   */
  private probeGround(rec: PlayerRec, px: number, py: number, pz: number): Ground {
    const { world, registry } = this.core;
    const gr: Ground = { touching: false, walkable: false, n: { x: 0, y: 1, z: 0 }, p: { x: px, y: py, z: pz }, body: null, ship: null, walls: [] };
    let best = -Infinity;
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
            if (hl > 0.2) gr.walls.push([nx / hl, nz / hl]);
          }
          if (sp.y > py + R + 0.05 || ny <= best) continue; // 발밑 구 아래쪽 접촉만 (옆면·머리 접촉은 바닥이 아니다)
          best = ny;
          gr.n = { x: nx, y: ny, z: nz };
          gr.p = { x: sp.x, y: sp.y, z: sp.z };
          gr.touching = true;
          gr.body = other.parent();
          gr.ship = registry.shipOf(other.handle) ?? null;
        }
      });
    });
    if (!gr.touching) {
      let toi = Infinity;
      const dir = { x: 0, y: -1, z: 0 };
      for (const [ox, oz] of PROBE_OFFS) {
        const ray = new RAPIER.Ray({ x: px + ox, y: py + R, z: pz + oz }, dir);
        const hit = world.castRayAndGetNormal(ray, R + SNAP + 0.02, true, undefined, undefined, rec.collider, rec.body);
        if (!hit || hit.timeOfImpact >= toi) continue;
        toi = hit.timeOfImpact;
        const n = hit.normal;
        gr.n = n.x * n.x + n.y * n.y + n.z * n.z > 1e-6 ? { x: n.x, y: n.y, z: n.z } : { x: 0, y: 1, z: 0 };
        gr.p = ray.pointAt(toi);
        gr.body = hit.collider.parent();
        gr.ship = registry.shipOf(hit.collider.handle) ?? null;
      }
      gr.touching = toi - R <= SNAP;
    }
    gr.walkable = gr.touching && gr.n.y >= STEEP_NY;
    return gr;
  }

  /**
   * 앞 방향으로 조금 나간 자리에서 몸이 막히는가. 발바닥이 닿은 바닥과 완만한 경사(≤45°)는 막힌 것으로 치지 않게 lift 만큼 띄워서 본다
   */
  private blockedAhead(rec: PlayerRec, px: number, py: number, pz: number, dx: number, dz: number, lift = 0.12): boolean {
    const l = Math.hypot(dx, dz) || 1;
    return !!this.core.world.intersectionWithShape(
      { x: px + (dx / l) * 0.12, y: py + CENTER + lift, z: pz + (dz / l) * 0.12 }, this.rot, this.shape,
      undefined, PLAYER_TERRAIN_QUERY, rec.collider, rec.body,
    );
  }

  /** 낮은 턱(≤0.4m)이 앞을 막고 있으면 그 위로 올라선다 */
  private stepUp(rec: PlayerRec, px: number, py: number, pz: number, dx: number, dz: number): void {
    if (!this.blockedAhead(rec, px, py, pz, dx, dz)) return;
    const l = Math.hypot(dx, dz) || 1;
    for (const h of STEP_HEIGHTS) {
      const free = !this.core.world.intersectionWithShape(
        { x: px + (dx / l) * 0.14, y: py + CENTER + h + 0.02, z: pz + (dz / l) * 0.14 }, this.rot, this.shape,
        undefined, PLAYER_TERRAIN_QUERY, rec.collider, rec.body,
      );
      if (free) {
        rec.body.setTranslation({ x: px, y: py + CENTER + h + 0.02, z: pz }, true);
        return;
      }
    }
  }

  /* ---------------- 서브스텝·마무리 ---------------- */
  /** 서브스텝마다: 이 틱에 정한 힘을 몸과 발판에 준다 */
  applyForces(rec: PlayerRec, first: boolean): void {
    const b = rec.body;
    b.resetForces(true);
    b.addForce({ x: rec.fx, y: rec.fy, z: rec.fz }, true);
    const { ships } = this.core;
    const r = rec.react;
    if (r) ships.addForceAt(r.ship, r.fx, r.fy, r.fz, r.px, r.py, r.pz);
    if (!first) return;
    if (rec.ix || rec.iy || rec.iz) b.applyImpulse({ x: rec.ix, y: rec.iy, z: rec.iz }, true);
    const ri = rec.reactImp;
    if (ri) ships.addImpulseAt(ri.ship, ri.ix, ri.iy, ri.iz, ri.px, ri.py, ri.pz);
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
