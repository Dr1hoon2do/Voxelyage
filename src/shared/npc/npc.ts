/**
 * Npc — 말을 걸 수 있는 사람 엔티티 (Entity 의 한 종류). 서버(시뮬레이션)가 소유하고 클라이언트는 그리기만 한다.
 * 종류(kind: 'merchant' …)는 npc/kinds.ts 의 정의를 따르고, 장사를 하는 종류면 merchant 장부를 가진다.
 * 평소에는 집 둘레를 어슬렁거리다가 가까이 온 플레이어를 바라본다 (NpcBrain).
 */
import type { EntityContext, EntitySnapshot } from '../entity/entity';
import { LivingEntity } from '../entity/livingEntity';
import { defineEntityType } from '../entity/entityRegistry';
import type { Sim } from '../sim';
import { Item } from '../gameplay/content/itemIds';
import { Merchant, type MerchantSnapshot } from './merchant';
import { NPC_KINDS } from './kinds';
import { NpcBrain } from './npcBrain';

export class Npc extends LivingEntity {
  readonly type = 'npc';
  merchant: Merchant | null = null;
  /** 집(어슬렁거림의 중심)과 거기서 떠날 수 있는 반경 (m) */
  homeX: number;
  homeZ: number;
  wander = 5;
  private brain: NpcBrain | null = null;

  constructor(
    id: number,
    readonly kind: string,
    name: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    ship = 0,
    /** 어디서 생겼나 (항구 표식). 같은 곳에서 두 번 생기지 않게 한다 */
    readonly key = '',
  ) {
    super(id, x, y, z, yaw, ship, name);
    this.homeX = x;
    this.homeZ = z;
    this.width = 0.6;
    this.height = 1.8;
    this.maxHealth = this.health = 60;
    this.team = 'merchant';
  }

  get def() {
    return NPC_KINDS[this.kind];
  }

  update(dt: number, ctx: EntityContext): void {
    const sim = ctx.sim;
    this.merchant?.restock(sim.clock.day); // 월드 시계의 날이 바뀌었으면 채운다
    if (this.ship) return;
    let near: { x: number; z: number; d: number } | null = null;
    for (const p of sim.players) {
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d < 12 && Math.abs(p.y - this.y) < 3 && (!near || d < near.d)) near = { x: p.x, z: p.z, d };
    }
    const w = (this.brain ??= new NpcBrain(this, sim.seed)).think(dt, near);
    ctx.body.step(this, dt, w.vx, w.vz);
  }

  /** 죽으면 가진 금화 일부를 떨어뜨린다 */
  protected onDeath(sim: Sim): void {
    this.removed = true;
    const w = this.worldPos(sim);
    sim.spawnDrop(Item.Coin, 12, w.x, w.y + 1, w.z, 0.3, 1.8, 0.2);
  }

  describe(): string | null {
    return `${this.name} · ${this.def.title}${this.healthText()}`;
  }

  snapshot(): NpcSnapshot {
    return { ...super.snapshot(), kind: this.kind, key: this.key, homeX: this.homeX, homeZ: this.homeZ, merchant: this.merchant?.snapshot() };
  }

  static from(s: NpcSnapshot, sim: Sim): Npc {
    const n = new Npc(s.id, s.kind, s.name, s.x, s.y, s.z, s.yaw, s.ship, s.key);
    n.restoreLiving(s);
    n.homeX = s.homeX ?? s.x;
    n.homeZ = s.homeZ ?? s.z;
    const m = NPC_KINDS[s.kind]?.merchant;
    if (m) {
      n.merchant = new Merchant(m, sim.clock.day);
      if (s.merchant) n.merchant.restore(s.merchant);
    }
    return n;
  }
}

export interface NpcSnapshot extends EntitySnapshot {
  kind: string;
  key: string;
  homeX?: number;
  homeZ?: number;
  merchant?: MerchantSnapshot;
}

defineEntityType('npc', (s, sim) => Npc.from(s as NpcSnapshot, sim));
