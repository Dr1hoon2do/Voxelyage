/**
 * 바닥 아이템 더미 = 작은 공 강체.
 *
 * - 중력(1.2배)으로 떨어지고 지형·구조물 위에 얹힌다. 구조물이 움직이면 마찰로 같이 실려 간다.
 * - 물에서는 중력 대신 수면 쪽 스프링 힘과 항력으로 수면에 뜬다.
 * - 플레이어·다른 아이템과는 부딪히지 않는다 (걷다가 걸리지 않게). 지형과 구조물에만 부딪힌다.
 * - 가만히 있으면 엔진이 재운다 (비용 0). 잠든 아이템은 건드리지 않는다.
 * - 깨어 있는 아이템이 닿은 구조물은 재우지 않고, 잠든 구조물이 닿으면 깨운다.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Block } from '../world/blocks';
import { CONFIG } from '../core/config';
import type { Drop } from '../gameplay/drops';
import { ITEMS } from '../gameplay/items';
import type { Ship } from '../ships/ship';
import { waterSurface } from '../world/water';
import type { PhysicsCore } from './core';
import { newWatchSlot, type WatchSlot } from './terrain';
import { DROP_GROUPS } from './groups';

const RADIUS = 0.14;
const GRAVITY_SCALE = 1.2;
const MIN_MASS = 0.0005; // 질량 단위 (0.5 kg)
const WAKE_RADIUS = RADIUS + 0.25;
interface DropRec {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  /** 현재 반영된 질량 (더미 수가 바뀌면 다시 맞춘다) */
  n: number;
  /** 이 틱에 줄 힘 */
  fx: number; fy: number; fz: number;
  wet: boolean;
  waiting: boolean;
  watch: WatchSlot;
}

export class DropBodies {
  private readonly recs = new Map<number, DropRec>();
  private readonly shape = new RAPIER.Ball(WAKE_RADIUS);
  private readonly rot = { x: 0, y: 0, z: 0, w: 1 };
  /** 이번 틱에 깨어 있는 (움직이는) 아이템 */
  private readonly awake: { d: Drop; rec: DropRec }[] = [];
  /** 구조물 경계구: x,y,z,반지름² 반복 */
  private readonly spheres: number[] = [];

  constructor(private readonly core: PhysicsCore) {}

  get count(): number {
    return this.recs.size;
  }

  /** 없어진 아이템의 몸체를 지운다 */
  prune(drops: readonly Drop[]): void {
    if (this.recs.size === drops.length) {
      let same = true;
      for (const d of drops) if (!this.recs.has(d.id)) { same = false; break; }
      if (same) return;
    }
    const alive = new Set<number>();
    for (const d of drops) alive.add(d.id);
    for (const [id, rec] of this.recs) {
      if (alive.has(id)) continue;
      this.core.registry.delete(rec.collider.handle);
      this.core.world.removeRigidBody(rec.body);
      this.recs.delete(id);
    }
  }

  /**
   * 틱 시작: 몸체를 만들고, 깨어 있는 아이템의 힘을 정한다.
   * 깨어 있는 아이템이 닿은 구조물을 carrying 에 모으고, 얹힌 구조물을 d.ship 에 적는다.
   */
  plan(drops: readonly Drop[], carrying: Set<Ship>): void {
    const { world, game, registry, terrain } = this.core;
    this.awake.length = 0;
    // 구조물 경계구 목록 (아이템이 어느 구조물 근처인지 싸게 거르려고. 먼 아이템은 엔진 조회를 건너뛴다)
    const spheres = this.spheres;
    spheres.length = 0;
    for (const s of this.core.ships.keys()) spheres.push(s.x, s.y, s.z, (s.radius + 1) * (s.radius + 1));
    for (const d of drops) {
      if (d.n <= 0) continue;
      const rec = this.ensure(d);
      const body = rec.body;
      // 로드되지 않은 곳에서는 멈춰 기다린다
      if (game.getBlock(Math.floor(d.x), Math.floor(d.y), Math.floor(d.z)) === -1) {
        if (!body.isSleeping()) body.sleep();
        rec.waiting = true;
        continue;
      }
      if (rec.waiting) {
        rec.waiting = false;
        body.wakeUp();
      }
      if (body.isSleeping()) continue; // 잠든 아이템은 건드리지 않는다 (엔진이 접촉으로 깨운다)
      if (rec.n !== d.n) {
        rec.collider.setMass(Math.max(MIN_MASS, (ITEMS[d.item].mass * d.n) / CONFIG.ship.massUnitKg));
        rec.n = d.n;
      }
      terrain.watch(d.x, d.y, d.z, 2, rec.watch);
      // 얹힌 구조물 찾기: 깨어 있는 동안 닿은(근처의) 구조물. 잠든 구조물이면 깨운다 (엔진이 놓친다)
      let support: Ship | null = null;
      if (this.nearShip(d)) world.intersectionsWithShape({ x: d.x, y: d.y, z: d.z }, this.rot, this.shape, (c) => {
        const s = registry.shipOf(c.handle);
        if (s) {
          if (s.asleep && !s.pinned) s.wake();
          support = s;
        }
        return true;
      }, undefined, undefined, rec.collider, rec.body);
      const sup = support as Ship | null;
      d.ship = sup ? sup.id : 0;
      if (sup && !sup.pinned) carrying.add(sup);
      this.planForces(d, rec);
      this.awake.push({ d, rec });
    }
  }

  /** 아이템이 어느 구조물 경계구 안(근처)에 있는가 */
  private nearShip(d: Drop): boolean {
    const sp = this.spheres;
    for (let i = 0; i < sp.length; i += 4) {
      const dx = d.x - sp[i], dy = d.y - sp[i + 1], dz = d.z - sp[i + 2];
      if (dx * dx + dy * dy + dz * dz <= sp[i + 3] + 4) return true;
    }
    return false;
  }

  /** 서브스텝마다 힘을 준다 */
  applyForces(): void {
    for (const { rec } of this.awake) {
      rec.body.resetForces(true);
      if (rec.wet) rec.body.addForce({ x: rec.fx, y: rec.fy, z: rec.fz }, true);
    }
  }

  /** 틱 끝: 엔진 상태를 아이템 데이터로 가져온다 */
  finish(): void {
    for (const { d, rec } of this.awake) {
      if (rec.body.isSleeping()) {
        d.vx = d.vy = d.vz = 0;
        continue;
      }
      const t = rec.body.translation(), v = rec.body.linvel();
      d.x = t.x; d.y = t.y; d.z = t.z;
      d.vx = v.x; d.vy = v.y; d.vz = v.z;
    }
  }

  /** 물에서는 수면 쪽으로 떠오르고 가볍게 흔들린다 (중력 대신 스프링 힘과 항력) */
  private planForces(d: Drop, rec: DropRec): void {
    const game = this.core.game;
    const wet = game.getBlock(Math.floor(d.x), Math.floor(d.y), Math.floor(d.z)) === Block.Water;
    if (wet !== rec.wet) {
      rec.body.setGravityScale(wet ? 0 : GRAVITY_SCALE, false);
      rec.wet = wet;
    }
    if (!wet) return;
    const m = rec.body.mass();
    const v = rec.body.linvel();
    const target = waterSurface(game, d.x, d.y, d.z) - 0.1;
    rec.fx = -m * 4 * v.x;
    rec.fy = m * ((target - d.y) * 14 - 4 * v.y);
    rec.fz = -m * 4 * v.z;
  }

  private ensure(d: Drop): DropRec {
    let rec = this.recs.get(d.id);
    if (rec) return rec;
    const { world, registry } = this.core;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(d.x, d.y, d.z).setLinvel(d.vx, d.vy, d.vz).setGravityScale(GRAVITY_SCALE).lockRotations(), // 구르지 않고 미끄러져 멈춘다
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.ball(RADIUS)
        .setMass(Math.max(MIN_MASS, (ITEMS[d.item].mass * d.n) / CONFIG.ship.massUnitKg))
        .setFriction(0.8)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setCollisionGroups(DROP_GROUPS),
      body,
    );
    registry.set(collider.handle, { kind: 'drop', drop: d });
    rec = { body, collider, n: d.n, fx: 0, fy: 0, fz: 0, wet: false, waiting: false, watch: newWatchSlot() };
    this.recs.set(d.id, rec);
    return rec;
  }
}
