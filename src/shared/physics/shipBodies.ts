/**
 * 구조물(선박·잔해) 몸체: 칸을 직육면체로 합친 복합 콜라이더를 가진 동적 강체.
 *
 * - 칸 재질마다 질량이 있고(BLOCK_MASS), 질량중심은 Ship 이 계산한 값과 같다.
 * - Ship 의 x/y/z/q/v/w 가 상태의 원본이다. 틱 시작에 바뀐 것이 있으면(블록 편집, 위치 지정, 테스트 등) 엔진에 밀어 넣고,
 *   엔진이 적분한 결과를 다시 Ship 으로 가져온다.
 * - 잠들기는 우리가 정하고(SleepManager), 여기서는 엔진 몸체를 재우고 깨운다.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { BLOCK_HULL, BLOCK_MODEL, FACING_VEC, facingOf } from '../world/blockmodels';
import { PART_OF, WHEEL_SIDE, WHEEL_SPEC } from '../world/woods';
import { TICK_DT } from '../core/constants';
import { BLOCK_BASE, Block, BLOCK_ENTITY, BLOCK_MASS } from '../world/blocks';
import { CONFIG } from '../core/config';
import { PASSABLE_GROUPS, WORLD_GROUPS } from './groups';
import type { Ship } from '../ships/ship';
import { mergeBoxes } from './boxes';
import type { ColliderRegistry } from './registry';
import { newWatchSlot, type WatchSlot } from './terrain';

export interface ShipRec {
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  /** 마지막으로 콜라이더를 만든 Ship.version */
  version: number;
  /** 마지막으로 엔진과 맞춘 상태: x,y,z, qx,qy,qz,qw, vx,vy,vz, wx,wy,wz */
  last: Float64Array;
  /** 이번 서브스텝 직전 v(3), w(3) (충격 속도 계산용) */
  pre: Float64Array;
  /** 주변 청크가 아직 없어 멈춰 기다리는 중 */
  waiting: boolean;
  fixed: boolean;
  watch: WatchSlot;
  /** 바퀴가 아닌 블록의 충돌들 (바퀴가 땅에 닿았는지에 따라 마찰을 바꾼다) */
  bodyCols: RAPIER.Collider[];
  /** 지금 이 충돌들에 준 마찰 */
  bodyFriction: number;
  /** 바퀴들 (Ship.wheels 순서): 따로 회전하는 몸체와 차축 관절 */
  wheelRecs: WheelRec[];
}

/** 진짜로 굴러가는 바퀴: 차축에 회전 관절로 걸린 원통 몸체 (구조물 몸체의 차축 자리 anchor, 축 axis 는 구조물 몸체 기준) */
interface WheelRec {
  body: RAPIER.RigidBody;
  anchor: [number, number, number];
  axis: [number, number, number];
}

export class ShipBodies {
  private readonly recs = new Map<Ship, ShipRec>();

  constructor(
    private readonly world: RAPIER.World,
    private readonly registry: ColliderRegistry,
  ) {}

  get(s: Ship): ShipRec | undefined {
    return this.recs.get(s);
  }

  keys(): IterableIterator<Ship> {
    return this.recs.keys();
  }

  /** 몸체가 없으면 만들고, 모양(블록)이 바뀌었으면 콜라이더를 다시 만든다 */
  ensure(s: Ship): ShipRec {
    let rec = this.recs.get(s);
    if (!rec) {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(s.x, s.y, s.z).setRotation({ x: s.q.x, y: s.q.y, z: s.q.z, w: s.q.w }).setCanSleep(false),
      );
      rec = { body, colliders: [], version: -1, last: new Float64Array(13), pre: new Float64Array(6), waiting: false, fixed: false, watch: newWatchSlot(), bodyCols: [], bodyFriction: -1, wheelRecs: [] };
      this.recs.set(s, rec);
      this.push(s, rec); // 만들 때의 포즈·속도를 그대로
    }
    if (rec.version !== s.version) this.rebuildColliders(s, rec);
    return rec;
  }

  remove(s: Ship): void {
    const rec = this.recs.get(s);
    if (!rec) return;
    for (const c of rec.colliders) this.registry.delete(c.handle);
    this.removeWheels(rec);
    this.world.removeRigidBody(rec.body);
    this.recs.delete(s);
  }

  /** 고정/동적 전환 (Ship.pinned) */
  setFixed(rec: ShipRec, fixed: boolean): void {
    if (fixed === rec.fixed) return;
    rec.body.setBodyType(fixed ? RAPIER.RigidBodyType.Fixed : RAPIER.RigidBodyType.Dynamic, true);
    rec.fixed = fixed;
  }

  /** Ship 에서 바뀐 것이 있으면 엔진에 밀어 넣는다 */
  pushIfChanged(s: Ship, rec: ShipRec): void {
    const L = rec.last;
    if (
      L[0] !== s.x || L[1] !== s.y || L[2] !== s.z || L[3] !== s.q.x || L[4] !== s.q.y || L[5] !== s.q.z || L[6] !== s.q.w ||
      L[7] !== s.vx || L[8] !== s.vy || L[9] !== s.vz || L[10] !== s.wx || L[11] !== s.wy || L[12] !== s.wz
    ) this.push(s, rec);
  }

  /** 엔진이 적분한 상태를 Ship 으로 가져온다 */
  pull(s: Ship, rec: ShipRec): void {
    const b = rec.body;
    const t = b.translation(), r = b.rotation(), v = b.linvel(), w = b.angvel();
    s.x = t.x; s.y = t.y; s.z = t.z;
    s.q.set(r.x, r.y, r.z, r.w);
    s.vx = v.x; s.vy = v.y; s.vz = v.z;
    s.wx = w.x; s.wy = w.y; s.wz = w.z;
    s.updateR();
    // 바퀴가 구조물에 대해 얼마나 돌았나 (화면 회전용): 차축 둘레의 상대 각속도를 서브스텝 시간만큼 쌓는다
    const dt = TICK_DT / CONFIG.ship.substeps;
    for (let k = 0; k < rec.wheelRecs.length; k++) {
      const wr = rec.wheelRecs[k];
      const ww = wr.body.angvel();
      const R = s.R, [ax, ay, az] = wr.axis;
      const wxw = R[0] * ax + R[1] * ay + R[2] * az, wyw = R[3] * ax + R[4] * ay + R[5] * az, wzw = R[6] * ax + R[7] * ay + R[8] * az; // 월드 축
      if (k < s.wheelSpin.length) s.wheelSpin[k] += ((ww.x - s.wx) * wxw + (ww.y - s.wy) * wyw + (ww.z - s.wz) * wzw) * dt;
    }
    this.remember(s, rec);
  }

  /** 서브스텝 직전의 속도를 저장한다 (충격 에너지 계산용) */
  savePre(s: Ship, rec: ShipRec): void {
    const p = rec.pre;
    p[0] = s.vx; p[1] = s.vy; p[2] = s.vz;
    p[3] = s.wx; p[4] = s.wy; p[5] = s.wz;
  }

  /**
   * 바퀴 달린 구조물의 나머지 블록 마찰: 바퀴가 땅에 닿아 있으면 거의 없고(바퀴로 구른다, 경사에 안 걸린다),
   * 뒤집히거나 바퀴가 떠서 몸통이 땅에 닿으면 보통 마찰이다 (그러면 끌려가지 않는다). 바뀔 때만 충돌에 적용한다.
   */
  updateFriction(s: Ship, rec: ShipRec): void {
    if (s.wheels.length === 0) return;
    const want = s.wheelsTouching > 0 ? CONFIG.cart.bodyFriction : CONFIG.ship.friction;
    if (rec.bodyFriction === want) return;
    rec.bodyFriction = want;
    for (const c of rec.bodyCols) c.setFriction(want);
  }

  /** 속도를 0 으로 하고 엔진 몸체를 재운다 */
  sleep(s: Ship): void {
    const rec = this.recs.get(s);
    if (!rec) return;
    rec.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    rec.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.remember(s, rec);
    this.setWheelsAsleep(rec, true); // 관절로 이어진 바퀴를 먼저 재우고 몸체를 재운다 (몸체가 먼저 자면 이어진 바퀴가 깨어 있어 다시 깨운다)
    rec.body.sleep();
  }

  /** 몸체의 한 점에 힘을 준다 (잠들었거나 고정된 몸체는 무시) */
  addForceAt(s: Ship, fx: number, fy: number, fz: number, px: number, py: number, pz: number): void {
    const r = this.recs.get(s);
    if (!r || s.asleep || s.pinned) return;
    r.body.addForceAtPoint({ x: fx, y: fy, z: fz }, { x: px, y: py, z: pz }, true);
  }

  addImpulseAt(s: Ship, ix: number, iy: number, iz: number, px: number, py: number, pz: number): void {
    const r = this.recs.get(s);
    if (!r || s.asleep || s.pinned) return;
    r.body.applyImpulseAtPoint({ x: ix, y: iy, z: iz }, { x: px, y: py, z: pz }, true);
  }

  /** 몸체에 힘·토크를 준다 (서브스텝마다 새로 정한다) */
  setForces(rec: ShipRec, f: Float64Array): void {
    const b = rec.body;
    b.resetForces(true);
    b.resetTorques(true);
    b.addForce({ x: f[0], y: f[1], z: f[2] }, true);
    b.addTorque({ x: f[3], y: f[4], z: f[5] }, true);
  }

  /** 이 몸체와 접촉 중인 다른 구조물들 */
  touching(s: Ship): Ship[] {
    const rec = this.recs.get(s);
    const out: Ship[] = [];
    if (!rec) return out;
    for (const c of rec.colliders) {
      this.world.contactPairsWith(c, (o) => {
        const other = this.registry.shipOf(o.handle);
        if (other && other !== s) out.push(other);
      });
    }
    return out;
  }

  private rebuildColliders(s: Ship, rec: ShipRec): void {
    for (const c of rec.colliders) {
      this.registry.delete(c.handle);
      this.world.removeCollider(c, false);
    }
    this.removeWheels(rec);
    rec.colliders = [];
    rec.bodyCols = [];
    rec.bodyFriction = -1;
    const W = s.maxX - s.minX + 1, H = s.maxY - s.minY + 1, D = s.maxZ - s.minZ + 1;
    const ids = new Uint16Array(W * H * D);
    for (let i = 0; i < s.solid.length; i += 3) {
      const x = s.solid[i], y = s.solid[i + 1], z = s.solid[i + 2];
      ids[x - s.minX + W * (z - s.minZ + D * (y - s.minY))] = s.body.getBlock(x, y, z);
    }
    const C = CONFIG.ship;
    // 바퀴 달린 구조물은 바퀴로 구르므로 나머지 블록의 마찰을 거의 없앤다 (상자 모서리가 경사에 걸리지 않게). 바퀴가 없으면 땅에 끌린다
    const bodyFriction = s.wheels.length > 0 ? CONFIG.cart.bodyFriction : C.friction;
    // 이 힘보다 센 접촉만 충격 이벤트로 받는다 (가만히 놓여 있는 접촉은 몸체 무게만큼의 힘이라 이벤트가 쏟아지지 않게)
    const eventThreshold = s.mass * C.gravity * 1.5;
    for (const [x, y, z, dx, dy, dz] of mergeBoxes(ids, W, H, D)) {
      const id = ids[x + W * (z + D * y)];
      // 수레 상자: 속이 빈 상자(바닥과 벽)라 플레이어가 안에 탈 수 있다. 이어 붙은 쪽 벽은 없다
      if (BLOCK_BASE[id] === Block.CartBox) {
        for (let iy = 0; iy < dy; iy++)
          for (let iz = 0; iz < dz; iz++)
            for (let ix = 0; ix < dx; ix++) this.addCartShell(s, rec, ids, W, D, x + ix, y + iy, z + iz, id, bodyFriction, eventThreshold);
        continue;
      }
      // 바퀴는 따로 회전하는 몸체라서 아래에서 한꺼번에 만든다 (createWheels)
      if (BLOCK_BASE[id] === Block.CartWheel) continue;
      // 경사 블록: 칸마다 매끈한 쐐기 (볼록 껍질)
      if (BLOCK_BASE[id] === Block.Ramp && BLOCK_HULL[id]) {
        for (let iy = 0; iy < dy; iy++)
          for (let iz = 0; iz < dz; iz++)
            for (let ix = 0; ix < dx; ix++) {
              const hull = BLOCK_HULL[id]!;
              const pts = new Float32Array(hull.length);
              for (let i = 0; i < hull.length; i += 3) {
                pts[i] = s.minX + x + ix - s.comX + hull[i];
                pts[i + 1] = s.minY + y + iy - s.comY + hull[i + 1];
                pts[i + 2] = s.minZ + z + iz - s.comZ + hull[i + 2];
              }
              const shape = RAPIER.ColliderDesc.convexHull(pts);
              if (!shape) continue;
              const col = this.world.createCollider(
                shape.setMass(BLOCK_MASS[id]).setFriction(bodyFriction).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
                  .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(eventThreshold).setCollisionGroups(WORLD_GROUPS),
                rec.body,
              );
              rec.colliders.push(col);
              rec.bodyCols.push(col);
              this.registry.set(col.handle, { kind: 'ship', ship: s });
            }
        continue;
      }
      // 손잡이: 모델의 팔과 막대(얇은 상자들)만 충돌한다. 칸 전체가 막으면 경사나 턱에서 걸린다. 마찰도 거의 없다
      if (BLOCK_BASE[id] === Block.CartHandle && BLOCK_MODEL[id]) {
        const boxes = BLOCK_MODEL[id]!;
        for (let iy = 0; iy < dy; iy++)
          for (let iz = 0; iz < dz; iz++)
            for (let ix = 0; ix < dx; ix++)
              for (const b of boxes) {
                const desc = RAPIER.ColliderDesc.cuboid((b.x1 - b.x0) / 32, (b.y1 - b.y0) / 32, (b.z1 - b.z0) / 32)
                  .setTranslation(s.minX + x + ix - s.comX + (b.x0 + b.x1) / 32, s.minY + y + iy - s.comY + (b.y0 + b.y1) / 32, s.minZ + z + iz - s.comZ + (b.z0 + b.z1) / 32)
                  .setMass(BLOCK_MASS[id] / boxes.length)
                  .setFriction(CONFIG.cart.wheelFriction)
                  .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
                  .setRestitution(0)
                  .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
                  .setContactForceEventThreshold(eventThreshold)
                  .setCollisionGroups(PASSABLE_GROUPS);
                const col = this.world.createCollider(desc, rec.body);
                rec.colliders.push(col);
                this.registry.set(col.handle, { kind: 'ship', ship: s });
              }
        continue;
      }
      const hx = dx / 2, hy = dy / 2, hz = dz / 2, oy = 0, friction = bodyFriction;
      const ox = 0, oz = 0;
      const shape = RAPIER.ColliderDesc.cuboid(hx, hy, hz);
      const desc = shape
        .setTranslation(s.minX + x + dx / 2 - s.comX + ox, s.minY + y + dy / 2 - s.comY + oy, s.minZ + z + dz / 2 - s.comZ + oz)
        .setMass(BLOCK_MASS[id] * dx * dy * dz)
        .setFriction(friction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(eventThreshold)
        .setCollisionGroups(WORLD_GROUPS);
      // 돛·풍향계·노·수레 손잡이 같은 엔티티 블록은 플레이어·엔티티·아이템은 지나치지만, 지형과 다른 구조물과는 부딪힌다
      if (BLOCK_ENTITY[id]) desc.setCollisionGroups(PASSABLE_GROUPS);
      const col = this.world.createCollider(desc, rec.body);
      rec.colliders.push(col);
      if (!BLOCK_ENTITY[id]) rec.bodyCols.push(col);
      this.registry.set(col.handle, { kind: 'ship', ship: s });
    }
    rec.version = s.version;
    // 질량중심이 옮겨졌을 수 있다: Ship.refresh 가 포즈를 보정해 두었으니 다시 맞춘다
    this.push(s, rec);
    this.createWheels(s, rec);
  }

  private removeWheels(rec: ShipRec): void {
    for (const w of rec.wheelRecs) {
      for (let i = 0; i < w.body.numColliders(); i++) this.registry.delete(w.body.collider(i).handle);
      this.world.removeRigidBody(w.body); // 관절도 함께 사라진다
    }
    rec.wheelRecs = [];
  }

  /** 구조물 몸체의 현재 포즈에서 차축 자리(월드 위치)와 그 점의 속도를 구한다 */
  private wheelPose(s: Ship, w: WheelRec): { p: [number, number, number]; v: [number, number, number] } {
    s.updateR();
    const R = s.R;
    const [ax, ay, az] = w.anchor;
    const rx = R[0] * ax + R[1] * ay + R[2] * az, ry = R[3] * ax + R[4] * ay + R[5] * az, rz = R[6] * ax + R[7] * ay + R[8] * az;
    return {
      p: [s.x + rx, s.y + ry, s.z + rz],
      v: [s.vx + (s.wy * rz - s.wz * ry), s.vy + (s.wz * rx - s.wx * rz), s.vz + (s.wx * ry - s.wy * rx)],
    };
  }

  /**
   * 바퀴마다 회전 관절로 걸린 원통 몸체를 만든다: 구조물 몸체의 차축 자리에 놓이고, 차축 둘레로 자유롭게 구른다.
   * 마찰이 커서(지형과 Max 규칙) 땅을 붙잡고 굴러가므로 옆으로 미끄러지지 않고, 경사와 턱을 구르면서 오른다.
   */
  private createWheels(s: Ship, rec: ShipRec): void {
    for (let i = 0; i < s.wheels.length; i += 3) {
      const id = s.body.getBlock(s.wheels[i], s.wheels[i + 1], s.wheels[i + 2]);
      const f = facingOf(id);
      const out = FACING_VEC[f];
      const spec = WHEEL_SPEC[PART_OF[id]?.size ?? 1];
      const axisX = f % 2 === 1;
      const anchor: [number, number, number] = [s.wheels[i] + 0.5 - s.comX - out[0] * WHEEL_SIDE, s.wheels[i + 1] + spec.a - s.comY, s.wheels[i + 2] + 0.5 - s.comZ - out[1] * WHEEL_SIDE];
      const axis: [number, number, number] = axisX ? [1, 0, 0] : [0, 0, 1];
      const wr: WheelRec = { body: null as unknown as RAPIER.RigidBody, anchor, axis };
      const pose = this.wheelPose(s, wr);
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(pose.p[0], pose.p[1], pose.p[2])
          .setRotation({ x: s.q.x, y: s.q.y, z: s.q.z, w: s.q.w })
          .setLinvel(pose.v[0], pose.v[1], pose.v[2])
          .setAngvel({ x: s.wx, y: s.wy, z: s.wz })
          .setCanSleep(false)
          .setAngularDamping(CONFIG.cart.wheelSpinDamp),
      );
      const q = axisX ? { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 } : { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }; // 원통 축(기본 y)을 x 또는 z 로 눕힌다
      const col = this.world.createCollider(
        RAPIER.ColliderDesc.cylinder(0.1, spec.R)
          .setRotation(q)
          .setMass(BLOCK_MASS[id])
          .setFriction(CONFIG.cart.wheelGrip)
          .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max) // 땅 마찰이 더 커도 바퀴 마찰 이상은 나온다: 땅을 붙잡고 구른다
          .setRestitution(0)
          .setCollisionGroups(WORLD_GROUPS),
        body,
      );
      this.registry.set(col.handle, { kind: 'ship', ship: s });
      const joint = this.world.createImpulseJoint(
        RAPIER.JointData.revolute({ x: anchor[0], y: anchor[1], z: anchor[2] }, { x: 0, y: 0, z: 0 }, { x: axis[0], y: axis[1], z: axis[2] }),
        rec.body,
        body,
        true,
      );
      joint.setContactsEnabled(false); // 같은 구조물의 바퀴는 구조물 몸체와 부딪히지 않는다
      wr.body = body;
      rec.wheelRecs.push(wr);
    }
  }

  /** 구조물을 재우거나 깨울 때 바퀴 몸체도 같이 */
  setWheelsAsleep(rec: ShipRec, asleep: boolean): void {
    for (const w of rec.wheelRecs) {
      if (asleep) {
        w.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
        w.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
        if (!w.body.isSleeping()) w.body.sleep();
      } else if (w.body.isSleeping()) w.body.wakeUp();
    }
  }

  /** 수레 상자 한 칸의 충돌: 바닥판과 (이웃 수레 상자가 없는 쪽의) 벽. 모델(blockmodels cartBoxModel)과 같은 모양 */
  private addCartShell(s: Ship, rec: ShipRec, ids: Uint16Array, W: number, D: number, gx: number, gy: number, gz: number, id: number, friction: number, eventThreshold: number): void {
    const m = BLOCK_MASS[id];
    const neighbor = (dx: number, dz: number): boolean => {
      const nx = gx + dx, nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= W || nz >= D) return false;
      return BLOCK_BASE[ids[nx + W * (nz + D * gy)]] === Block.CartBox;
    };
    const ox = s.minX + gx - s.comX, oy = s.minY + gy - s.comY, oz = s.minZ + gz - s.comZ;
    const add = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, mass: number): void => {
      const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(ox + cx, oy + cy, oz + cz)
        .setMass(mass)
        .setFriction(friction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(eventThreshold)
        .setCollisionGroups(WORLD_GROUPS);
      const col = this.world.createCollider(desc, rec.body);
      rec.colliders.push(col);
      rec.bodyCols.push(col);
      this.registry.set(col.handle, { kind: 'ship', ship: s });
    };
    add(0.5, 0.125, 0.5, 0.5, 0.125, 0.5, m * 0.5); // 바닥판 (칸 맨 아래까지, 두께 4/16)
    const T = 0.0625; // 벽 반두께 (2/16 의 절반)
    if (!neighbor(-1, 0)) add(T, 0.625, 0.5, T, 0.375, 0.5, m * 0.125);
    if (!neighbor(1, 0)) add(1 - T, 0.625, 0.5, T, 0.375, 0.5, m * 0.125);
    if (!neighbor(0, -1)) add(0.5, 0.625, T, 0.5, 0.375, T, m * 0.125);
    if (!neighbor(0, 1)) add(0.5, 0.625, 1 - T, 0.5, 0.375, T, m * 0.125);
  }

  private push(s: Ship, rec: ShipRec): void {
    const b = rec.body;
    const wake = !s.asleep;
    b.setTranslation({ x: s.x, y: s.y, z: s.z }, wake);
    b.setRotation({ x: s.q.x, y: s.q.y, z: s.q.z, w: s.q.w }, wake);
    b.setLinvel({ x: s.vx, y: s.vy, z: s.vz }, wake);
    b.setAngvel({ x: s.wx, y: s.wy, z: s.wz }, wake);
    // 바퀴 몸체도 같은 포즈로 (구조물을 옮기거나 속도를 정했을 때): 구르던 회전은 구조물 회전과 맞춘다
    for (const w of rec.wheelRecs) {
      const pose = this.wheelPose(s, w);
      w.body.setTranslation({ x: pose.p[0], y: pose.p[1], z: pose.p[2] }, wake);
      w.body.setRotation({ x: s.q.x, y: s.q.y, z: s.q.z, w: s.q.w }, wake);
      w.body.setLinvel({ x: pose.v[0], y: pose.v[1], z: pose.v[2] }, wake);
      w.body.setAngvel({ x: s.wx, y: s.wy, z: s.wz }, wake);
    }
    this.remember(s, rec);
  }

  private remember(s: Ship, rec: ShipRec): void {
    const L = rec.last;
    L[0] = s.x; L[1] = s.y; L[2] = s.z;
    L[3] = s.q.x; L[4] = s.q.y; L[5] = s.q.z; L[6] = s.q.w;
    L[7] = s.vx; L[8] = s.vy; L[9] = s.vz;
    L[10] = s.wx; L[11] = s.wy; L[12] = s.wz;
  }
}
