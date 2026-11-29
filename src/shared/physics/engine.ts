/**
 * 물리 엔진(Rapier) 조율: 구조물·플레이어·바닥 아이템·월드 지형을 한 세계에서 한 틱 진행한다.
 *
 * 구성요소(각각 한 파일):
 *   TerrainColliders  월드 청크 → 고정 콜라이더            (terrain.ts)
 *   ShipBodies        구조물 → 복합 콜라이더 동적 강체     (shipBodies.ts)
 *   PlayerController  플레이어 → 캡슐 강체 + 이동 컨트롤러 (players.ts)
 *   DropBodies        바닥 아이템 → 작은 공 강체           (dropBodies.ts)
 *   AnchorBodies      닻 → 공 강체 + 로프 관절             (anchorBodies.ts)
 *   ImpactCollector   충돌 충격 수집                       (impacts.ts)
 *   SleepManager      구조물 잠들기 결정                   (sleep.ts)
 *
 * 부력·항력·돛·방향타는 Ship.computeForces 가 힘으로 계산해 넣는다. 중력·접촉·마찰·충돌은 엔진이 한다.
 * 단위는 게임 단위 그대로다: 길이 m, 질량 "물 1 m³ = 1", 중력 CONFIG.ship.gravity.
 *
 * 한 틱의 순서:
 *   1) 구조물 준비 (몸체 생성·모양 갱신·바뀐 상태 반영)  2) 플레이어·아이템 계획 (닿은 잠든 구조물을 깨울 수 있다)
 *   3) 구조물 잠들기/깨우기·지형 확보  4) 서브스텝 반복 (힘 계산 → 엔진 한 걸음 → 충격 수집 → 상태 가져오기)
 *   5) 마무리 (플레이어·아이템 상태, 잠들기 결정, 지형 정리)
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { Anchor } from '../ships/anchors';
import { CONFIG } from '../core/config';
import type { Drop } from '../gameplay/drops';
import type { PlayerContext, PlayerInput, PlayerState } from '../player';
import type { Ship, ShipEnv } from '../ships/ship';
import type { World } from '../world/world';
import { AnchorBodies } from './anchorBodies';
import type { PhysicsCore } from './core';
import { DropBodies } from './dropBodies';
import { EntityColliders, type EntityPose } from './entityColliders';
import { ImpactCollector, type Impact } from './impacts';
import { physicsReady } from './init';
import { PlayerController, type PlayerRec } from './players';
import { ColliderRegistry } from './registry';
import { ShipBodies } from './shipBodies';
import { SleepManager } from './sleep';
import { TerrainColliders } from './terrain';

interface LivePlayer {
  p: PlayerState;
  rec: PlayerRec;
}

export class Physics implements PhysicsCore {
  readonly world: RAPIER.World;
  readonly registry = new ColliderRegistry();
  readonly terrain: TerrainColliders;
  readonly ships: ShipBodies;
  readonly players: PlayerController;
  readonly drops: DropBodies;
  readonly entities: EntityColliders;
  readonly anchors: AnchorBodies;
  private readonly impacts: ImpactCollector;
  private readonly sleeper: SleepManager;
  private readonly forces = new Float64Array(6);

  constructor(readonly game: World) {
    if (!physicsReady()) throw new Error('initPhysics() 를 먼저 기다려야 합니다');
    this.world = new RAPIER.World({ x: 0, y: -CONFIG.ship.gravity, z: 0 });
    this.terrain = new TerrainColliders(this.world, game, this.registry);
    this.ships = new ShipBodies(this.world, this.registry);
    this.players = new PlayerController(this);
    this.drops = new DropBodies(this);
    this.entities = new EntityColliders(this);
    this.anchors = new AnchorBodies(this);
    this.impacts = new ImpactCollector(this);
    this.sleeper = new SleepManager(this.ships);
  }

  /** 월드 블록이 바뀌었다: 그 청크의 지형 콜라이더를 다음 틱에 다시 만든다 */
  blockChanged(x: number, y: number, z: number): void {
    this.terrain.markDirty(x, y, z);
  }

  /** 한 게임 틱을 진행한다. 이번 틱의 충격 기록을 돌려준다 */
  step(
    ships: Ship[],
    dt: number,
    env: ShipEnv,
    ctx?: PlayerContext,
    players: { p: PlayerState; input: PlayerInput }[] = [],
    drops: readonly Drop[] = [],
    anchors: readonly Anchor[] = [],
    entities: readonly EntityPose[] = [],
  ): Impact[] {
    this.terrain.beginTick();
    const { present, loaded } = this.prepareShips(ships, env);
    for (const s of [...this.ships.keys()]) if (!present.has(s)) this.ships.remove(s);
    this.terrain.rebuildDirty();

    // 플레이어·아이템 계획 (닿은 잠든 구조물을 깨울 수 있어서 구조물의 잠들기/깨우기보다 먼저)
    this.entities.sync(entities);
    const live: LivePlayer[] = [];
    if (ctx) {
      for (const e of players) {
        this.players.plan(ctx, e.p, e.input, dt);
        const rec = this.players.recOf(e.p)!;
        if (!rec.disabled && !rec.waiting) live.push({ p: e.p, rec });
      }
    }
    const carrying = new Set<Ship>();
    this.drops.prune(drops);
    this.drops.plan(drops, carrying);
    this.anchors.prune(anchors);
    this.anchors.plan(anchors, carrying);
    for (const e of live) if (e.rec.ground && !e.rec.ground.pinned) carrying.add(e.rec.ground);

    const active = this.wakeAndWatch(loaded);
    const impacts = this.integrate(active, live, dt, env, anchors);
    this.restShips(active, present, carrying, dt);
    this.terrain.sweep();
    return impacts;
  }

  /** 1) 구조물 준비: 몸체를 만들고 바뀐 상태를 엔진에 맞춘다. 움직일 수 있는(고정·대기 중이 아닌) 구조물을 돌려준다 */
  private prepareShips(ships: Ship[], env: ShipEnv): { present: Set<Ship>; loaded: Ship[] } {
    const present = new Set<Ship>();
    const loaded: Ship[] = [];
    for (const s of ships) {
      s.prepare();
      if (s.mass <= 0 || s.solid.length === 0) continue;
      present.add(s);
      const rec = this.ships.ensure(s);
      this.ships.pushIfChanged(s, rec);
      // 주변 청크가 아직 없으면 멈춰서 기다린다 (바다로 떨어지거나 허공에서 떨어지지 않게)
      if (env.world.getBlock(Math.floor(s.x), Math.floor(s.y), Math.floor(s.z)) === -1) {
        if (!rec.body.isSleeping()) rec.body.sleep();
        this.ships.setWheelsAsleep(rec, true);
        rec.waiting = true;
        continue;
      }
      if (rec.waiting) {
        rec.waiting = false;
        if (!s.asleep) {
          rec.body.wakeUp();
          this.ships.setWheelsAsleep(rec, false);
        }
      }
      this.ships.setFixed(rec, s.pinned); // 고정된 구조물은 엔진의 고정 몸체로 두고 포즈만 따른다
      if (!s.pinned) loaded.push(s);
    }
    return { present, loaded };
  }

  /** 3) 구조물의 잠들기/깨우기와 지형 확보. 이번 틱에 움직일 구조물을 돌려준다 */
  private wakeAndWatch(loaded: Ship[]): Ship[] {
    const active: Ship[] = [];
    for (const s of loaded) {
      const rec = this.ships.get(s)!;
      if (s.asleep) {
        if (!rec.body.isSleeping()) rec.body.sleep();
        this.ships.setWheelsAsleep(rec, true);
        this.terrain.watch(s.x, s.y, s.z, s.radius + 3, rec.watch, true); // 잠든 동안에도 밑의 지형 콜라이더를 지우지 않는다 (지우면 깨어난다)
      } else {
        if (rec.body.isSleeping()) rec.body.wakeUp();
        this.ships.setWheelsAsleep(rec, false);
        this.terrain.watch(s.x, s.y, s.z, s.radius + 3, rec.watch);
        active.push(s);
      }
    }
    return active;
  }

  /** 4) 서브스텝: 힘 계산 → 엔진 한 걸음 → 충격 수집 → 상태 가져오기 */
  private integrate(active: Ship[], live: LivePlayer[], dt: number, env: ShipEnv, anchors: readonly Anchor[]): Impact[] {
    const out: Impact[] = [];
    const sub = CONFIG.ship.substeps;
    this.world.timestep = dt / sub;
    for (let k = 0; k < sub; k++) {
      for (const s of active) {
        const rec = this.ships.get(s)!;
        s.computeForces(env, this.forces);
        this.ships.setForces(rec, this.forces);
        this.ships.updateFriction(s, rec);
        this.ships.savePre(s, rec);
      }
      for (const e of live) this.players.applyForces(e.rec, k === 0);
      this.drops.applyForces();
      this.anchors.applyForces();
      this.world.step(this.impacts.queue);
      this.impacts.collect(out);
      for (const s of active) this.ships.pull(s, this.ships.get(s)!);
    }
    for (const e of live) this.players.finish(e.p, e.rec);
    this.drops.finish();
    this.anchors.finish(anchors);
    return out;
  }

  /** 5) 잠들기: 가만히 있으면 재운다. 엔진이 접촉으로 깨운 잠든 몸체는 우리 쪽도 깨운다 */
  private restShips(active: Ship[], present: Set<Ship>, carrying: Set<Ship>, dt: number): void {
    for (const s of this.sleeper.decide(active, carrying, dt)) {
      s.fallAsleep();
      this.ships.sleep(s);
    }
    for (const s of present) {
      if (s.asleep && !s.pinned && !this.ships.get(s)!.body.isSleeping()) s.wake();
    }
  }
}
