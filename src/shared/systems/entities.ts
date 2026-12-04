/**
 * EntitySystem — 월드의 모든 엔티티(NPC, 동물, 물고기 …)를 관리한다: 목록, 매 틱 행동, 조준 판정, 저장.
 * 종류별 행동은 각 Entity 하위 클래스의 update 가 하고, 여기는 종류를 모른다.
 */
import { EntityBody } from '../entity/entityBody';
import { restoreEntity } from '../entity/entityRegistry';
import type { Entity, EntitySnapshot } from '../entity/entity';
import type { Sim } from '../sim';

export class EntitySystem {
  list: Entity[] = [];
  nextId = 1;
  private bodyCache: EntityBody | null = null;

  constructor(private readonly sim: Sim) {}

  // 월드는 Sim 생성자에서 만들어지므로 처음 쓸 때 만든다
  private get body(): EntityBody {
    return (this.bodyCache ??= new EntityBody(this.sim.world, (id) => this.sim.getShip(id)));
  }

  get(id: number): Entity | undefined {
    return this.list.find((e) => e.id === id);
  }

  /** 새 id 를 받는다 */
  newId(): number {
    return this.nextId++;
  }

  /** 월드에 엔티티를 더한다 */
  spawn<T extends Entity>(e: T): T {
    this.list.push(e);
    return e;
  }

  remove(id: number): void {
    this.list = this.list.filter((e) => e.id !== id);
  }

  /** 종류별로 고른다 */
  ofType<T extends Entity>(ctor: abstract new (...a: never[]) => T): T[] {
    return this.list.filter((e): e is T => e instanceof ctor);
  }

  update(dt: number): void {
    this.body.obstacles = this.sim.players.filter((p) => !p.dead);
    const ctx = { sim: this.sim, body: this.body };
    for (const e of this.list) e.update(dt, ctx);
    if (this.list.some((e) => e.removed)) this.list = this.list.filter((e) => !e.removed);
  }

  /** 시선 레이가 맞춘 엔티티 (몸을 세로 원기둥으로 본다). 가장 가까운 것 */
  pick(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number): { entity: Entity; dist: number } | null {
    let best: { entity: Entity; dist: number } | null = null;
    for (const e of this.list) {
      if (!e.pickable) continue;
      const w = e.worldPos(this.sim);
      const rx = ox - w.x, rz = oz - w.z, R = e.width / 2;
      const a = dx * dx + dz * dz;
      if (a < 1e-9) continue;
      const b = 2 * (rx * dx + rz * dz);
      const c = rx * rx + rz * rz - R * R;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t < 0 || t > reach) continue;
      const y = oy + dy * t;
      if (y < w.y - 0.05 || y > w.y + e.height + 0.1) continue;
      if (!best || t < best.dist) best = { entity: e, dist: t };
    }
    return best;
  }

  snapshot(): { entities: EntitySnapshot[]; nextId: number } {
    return { entities: this.list.filter((e) => e.persistent).map((e) => e.snapshot()), nextId: this.nextId };
  }

  /**
   * 접속자에게 보낼 모습: 저장하지 않는 엔티티(동물, 물고기, 발사체 …)도 모두 포함하고, 몸짓에 필요한 움직임 값을 더한다.
   */
  netSnapshot(e: Entity): EntitySnapshot {
    return { ...e.snapshot(), vx: e.vx, vy: e.vy, vz: e.vz, speed: e.speed, headYaw: e.headYaw, action: e.action };
  }

  /** 호스트가 보낸 모습들로 세계의 엔티티를 다시 만든다 (접속자용) */
  restoreNet(entities: EntitySnapshot[], nextId: number): void {
    this.list = [];
    for (const s of entities) {
      const e = restoreEntity(s, this.sim);
      if (!e) continue;
      e.vx = Number(s.vx ?? 0);
      e.vy = Number(s.vy ?? 0);
      e.vz = Number(s.vz ?? 0);
      e.speed = Number(s.speed ?? 0);
      e.headYaw = Number(s.headYaw ?? 0);
      e.action = String(s.action ?? 'none');
      this.list.push(e);
    }
    this.nextId = nextId;
  }

  restore(entities: EntitySnapshot[] | undefined, nextId: number | undefined): void {
    this.list = [];
    for (const s of entities ?? []) {
      const e = restoreEntity(s, this.sim);
      if (e) this.list.push(e);
    }
    this.nextId = nextId ?? Math.max(1, ...this.list.map((e) => e.id + 1));
  }
}
