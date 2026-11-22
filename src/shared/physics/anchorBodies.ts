/**
 * 닻 = 무거운 공 강체 + 구조물과 이어진 로프 관절(JointData.rope: 최대 길이까지만 늘어난다).
 *
 * - 물에서는 가라앉으며 항력으로 속도가 제한된다. 바닥(지형)에 닿으면 파고들어(중력 배율) 마찰로 버틴다.
 *   공 하나의 무게로는 배를 붙잡을 수 없어서(배 질량 약 100), 닿은 동안만 눌러 박히는 힘을 키운 것이다.
 * - 자기가 매인 구조물과는 부딪히지 않는다 (관절이 접촉을 끈다). 지형과 다른 구조물에는 닿는다.
 * - 구조물의 모양(블록)이 바뀌면 질량중심이 달라지므로 관절을 다시 만든다.
 * - 닻이 움직이는 동안(깨어 있는 동안) 그 구조물은 재우지 않는다. 가만히 있으면 엔진이 닻을 재운다.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Block } from '../world/blocks';
import { CONFIG } from '../core/config';
import type { Anchor } from '../ships/anchors';
import type { Ship } from '../ships/ship';
import type { PhysicsCore } from './core';
import { GROUP_ANCHOR, ANCHOR_GROUPS } from './groups';
import { newWatchSlot, type WatchSlot } from './terrain';

interface AnchorRec {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  joint: RAPIER.ImpulseJoint | null;
  /** 관절을 만들 때의 구조물과 그 Ship.version */
  jointShip: Ship | null;
  jointVersion: number;
  jointLength: number;
  watch: WatchSlot;
  wet: boolean;
  /** 지금 반영된 중력 배율 */
  gs: number;
}

export class AnchorBodies {
  private readonly recs = new Map<number, AnchorRec>();
  private readonly live: { a: Anchor; rec: AnchorRec }[] = [];

  constructor(private readonly core: PhysicsCore) {}

  get count(): number {
    return this.recs.size;
  }

  /** 없어졌거나 매인 구조물이 사라진 닻의 몸체를 지운다 */
  prune(anchors: readonly Anchor[]): void {
    const alive = new Set<number>();
    for (const a of anchors) alive.add(a.id);
    for (const [id, rec] of this.recs) {
      if (alive.has(id)) continue;
      this.destroy(rec);
      this.recs.delete(id);
    }
  }

  /** 틱 시작: 몸체·관절을 맞추고 지형을 확보한다. 깨어 있는 닻이 매인 구조물을 carrying 에 모은다 */
  plan(anchors: readonly Anchor[], carrying: Set<Ship>): void {
    const { game, terrain } = this.core;
    this.live.length = 0;
    for (const a of anchors) {
      const ship = this.shipOf(a.ship);
      if (!ship) continue;
      const rec = this.ensure(a, ship);
      this.syncJoint(a, rec, ship);
      if (game.getBlock(Math.floor(a.x), Math.floor(a.y), Math.floor(a.z)) === -1) {
        if (!rec.body.isSleeping()) rec.body.sleep(); // 주변 청크가 없으면 멈춰 기다린다
        continue;
      }
      if (rec.body.isSleeping()) {
        // 구조물이 움직이면 로프가 팽팽해져 엔진이 닻을 깨운다. 잠든 닻의 지형은 유지한다
        terrain.watch(a.x, a.y, a.z, 3, rec.watch, true);
        continue;
      }
      terrain.watch(a.x, a.y, a.z, 3, rec.watch);
      carrying.add(ship);
      this.live.push({ a, rec });
    }
  }

  /** 서브스텝마다 힘: 물에서는 항력 (가라앉는 속도를 제한) */
  applyForces(): void {
    const game = this.core.game;
    for (const { a, rec } of this.live) {
      const t = rec.body.translation();
      const wet = game.getBlock(Math.floor(t.x), Math.floor(t.y), Math.floor(t.z)) === Block.Water;
      rec.wet = wet;
      // 바닥에 닿으면 파고든다: 중력 배율을 키워 마찰이 버티는 힘을 늘린다 (공중·물속에서는 1)
      let ground = false;
      this.core.world.contactPairsWith(rec.collider, () => { ground = true; });
      const gs = ground ? CONFIG.ship.anchor.bite : 1;
      if (gs !== rec.gs) { rec.body.setGravityScale(gs, true); rec.gs = gs; }
      rec.body.resetForces(true);
      if (!wet) continue;
      const v = rec.body.linvel();
      const k = -rec.body.mass() * CONFIG.ship.anchor.drag;
      rec.body.addForce({ x: k * v.x, y: k * v.y, z: k * v.z }, true);
      void a;
    }
  }

  /** 틱 끝: 엔진 상태를 닻 데이터로 가져온다 (잠든 닻도 현재 위치를 쓴다) */
  finish(anchors: readonly Anchor[]): void {
    for (const a of anchors) {
      const rec = this.recs.get(a.id);
      if (!rec) continue;
      const t = rec.body.translation(), v = rec.body.linvel();
      a.x = t.x; a.y = t.y; a.z = t.z;
      a.vx = v.x; a.vy = v.y; a.vz = v.z;
    }
  }

  /** 닻 몸체의 엔진 쪽 상태 (진단·테스트용) */
  bodyOf(id: number): RAPIER.RigidBody | undefined {
    return this.recs.get(id)?.body;
  }

  private shipOf(id: number): Ship | undefined {
    for (const s of this.core.ships.keys()) if (s.id === id) return s;
    return undefined;
  }

  private ensure(a: Anchor, ship: Ship): AnchorRec {
    let rec = this.recs.get(a.id);
    if (rec) return rec;
    const C = CONFIG.ship.anchor;
    const { world, registry } = this.core;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(a.x, a.y, a.z).setLinvel(a.vx, a.vy, a.vz).lockRotations().setCanSleep(true),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.ball(C.radius)
        .setMass(C.mass)
        .setFriction(C.friction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max)
        .setRestitution(0)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setCollisionGroups(ANCHOR_GROUPS),
      body,
    );
    registry.set(collider.handle, { kind: 'anchor', anchor: a });
    rec = { body, collider, joint: null, jointShip: null, jointVersion: -1, jointLength: -1, watch: newWatchSlot(), wet: false, gs: 1 };
    this.recs.set(a.id, rec);
    void ship;
    return rec;
  }

  /** 로프 관절: 구조물이 바뀌었거나 모양(질량중심)이 바뀌었으면 다시 만든다 */
  private syncJoint(a: Anchor, rec: AnchorRec, ship: Ship): void {
    if (rec.joint && rec.jointShip === ship && rec.jointVersion === ship.version && rec.jointLength === a.length) return;
    const { world, ships } = this.core;
    if (rec.joint) world.removeImpulseJoint(rec.joint, false);
    const shipRec = ships.ensure(ship);
    const data = RAPIER.JointData.rope(
      a.length,
      { x: a.lx - ship.comX, y: a.ly - ship.comY, z: a.lz - ship.comZ },
      { x: 0, y: 0, z: 0 },
    );
    rec.joint = world.createImpulseJoint(data, shipRec.body, rec.body, true);
    rec.joint.setContactsEnabled(false);
    rec.jointShip = ship;
    rec.jointVersion = ship.version;
    rec.jointLength = a.length;
  }

  private destroy(rec: AnchorRec): void {
    const { world, registry } = this.core;
    if (rec.joint) world.removeImpulseJoint(rec.joint, true);
    registry.delete(rec.collider.handle);
    world.removeRigidBody(rec.body);
  }
}

export { GROUP_ANCHOR };
