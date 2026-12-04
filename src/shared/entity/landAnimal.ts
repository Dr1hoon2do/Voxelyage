/**
 * LandAnimal — 육지 동물(멧돼지, 닭, 소). 풀밭과 숲에 드물게 나온다.
 * 멧돼지만 공격적이다(가까이 오면 달려들어 물고), 닭과 소는 사람이 다가오거나 맞으면 도망간다.
 * 죽으면 고기를 남기고, 칼이 있으면 가죽과 뼈도 얻는다. 저장하지 않고 FaunaSystem 이 플레이어 근처에서만 만든다.
 */
import { hash2 } from '../core/noise';
import { Item } from '../gameplay/content/itemIds';
import { ITEMS } from '../gameplay/items';
import type { Sim } from '../sim';
import { seaBiomeAt } from '../world/seaBiomes';
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { LivingEntity } from './livingEntity';

export type Species = 'boar' | 'chicken' | 'cow';

export interface SpeciesDef {
  name: string;
  hp: number;
  walk: number;
  run: number;
  width: number;
  height: number;
  /** 보이는 몸 크기에 맞춘 맞는 범위 (반지름, 키) */
  hitR: number;
  hitH: number;
  /** 공격적인가: 가까이 오면 달려들어 문다 */
  aggressive: boolean;
  bite: number;
  /** 몸무게 (kg) */
  mass: number;
  /** 날고기, 가죽, 뼈 */
  meat: number;
  hide: number;
  bone: number;
}

export const SPECIES: Record<Species, SpeciesDef> = {
  boar: { name: '멧돼지', hp: 45, walk: 1.2, run: 5.2, width: 0.8, height: 0.8, hitR: 0.75, hitH: 0.95, aggressive: true, bite: 9, mass: 90, meat: 3, hide: 1, bone: 2 },
  chicken: { name: '닭', hp: 6, walk: 0.9, run: 3.6, width: 0.4, height: 0.5, hitR: 0.32, hitH: 0.7, aggressive: false, bite: 0, mass: 3, meat: 1, hide: 0, bone: 1 },
  cow: { name: '소', hp: 70, walk: 0.9, run: 3.4, width: 1.0, height: 1.3, hitR: 0.85, hitH: 1.6, aggressive: false, bite: 0, mass: 500, meat: 5, hide: 2, bone: 3 },
};

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const SEE = 12;
const FLEE = 9;
const BITE_COOLDOWN = 1.3;

export class LandAnimal extends LivingEntity {
  readonly type = 'animal';

  override get hitRadius(): number {
    return SPECIES[this.species].hitR;
  }
  override get hitHeight(): number {
    return SPECIES[this.species].hitH;
  }
  private heading: number;
  private think = 0;
  private biteCd = 0;
  private mode: 'idle' | 'wander' | 'flee' | 'chase' = 'idle';

  constructor(id: number, x: number, y: number, z: number, readonly species: Species, seed: number) {
    super(id, x, y, z, 0, 0, SPECIES[species].name);
    const d = SPECIES[species];
    this.width = d.width;
    this.height = d.height;
    this.maxHealth = this.health = d.hp;
    this.bodyMass = d.mass;
    this.team = 'wild';
    this.persistent = false;
    this.heading = hash2(id, 9, seed) * Math.PI * 2;
  }

  snapshot(): EntitySnapshot {
    return { ...super.snapshot(), species: this.species };
  }

  /** 접속자 화면용: 호스트가 보낸 모습으로 되살린다 */
  static from(s: EntitySnapshot, sim: Sim): LandAnimal {
    const a = new LandAnimal(s.id, s.x, s.y, s.z, (s.species as Species) in SPECIES ? (s.species as Species) : 'cow', sim.seed);
    a.yaw = s.yaw;
    a.restoreLiving(s);
    return a;
  }

  /** 죽으면 고기를 남긴다. 칼이 있으면 가죽과 뼈도 얻고, 북쪽 침엽 해역에서는 모피도 얻는다 */
  protected onDeath(sim: Sim): void {
    this.removed = true;
    const d = SPECIES[this.species];
    const p = sim.players.find((q) => q.id === this.lastHitBy);
    const knife = p ? sim.inventoryOf(p).holdable().some((k) => ITEMS[k]?.tool === 'blade') : false;
    const at = (item: number, n: number) => n > 0 && sim.spawnDrop(item, n, this.x, this.y + 0.5, this.z, 0, 1, 0);
    at(Item.RawMeat, d.meat);
    if (knife) {
      at(Item.Hide, d.hide);
      at(Item.Bone, d.bone);
      if (seaBiomeAt(sim.seed, this.x, this.z) === 'north') at(Item.Fur, d.hide); // 북쪽 침엽 해역의 짐승은 모피도 남긴다
    } else if (d.hide + d.bone > 0 && p) sim.events.push(p.id, '칼이 없어 고기만 챙겼다', 'bad');
  }

  protected onHurt(): void {
    this.think = 0; // 맞으면 바로 반응을 다시 고른다
    if (!SPECIES[this.species].aggressive) this.mode = 'flee';
  }

  update(dt: number, ctx: EntityContext): void {
    const sim = ctx.sim;
    const def = SPECIES[this.species];
    this.biteCd = Math.max(0, this.biteCd - dt);
    this.speed = 0;
    if (this.knocked(dt, (vx, vz) => {
        this.vx = vx;
        this.vz = vz;
        ctx.body.step(this, dt, vx, vz);
      })) return; // 맞아서 밀려나는 중
    // 가장 가까운 산 플레이어
    let np = null as (typeof sim.players)[number] | null;
    let nd = Infinity;
    for (const p of sim.players) {
      if (p.dead) continue;
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d < nd) {
        nd = d;
        np = p;
      }
    }
    this.think -= dt;
    if (this.think <= 0) {
      const n = Math.floor(sim.time * 2) + this.id * 13;
      this.think = 0.6 + hash2(n, this.id, sim.seed) * 0.8;
      if (np && def.aggressive && nd < SEE) this.mode = 'chase';
      else if (np && !def.aggressive && nd < FLEE) this.mode = 'flee';
      else if (hash2(n, this.id + 1, sim.seed) < 0.45) {
        this.mode = 'wander';
        this.heading = hash2(n, this.id + 2, sim.seed) * Math.PI * 2;
      } else this.mode = 'idle';
    }
    let want = 0;
    let sp = 0;
    if (this.mode === 'chase' && np) {
      want = Math.atan2(-(np.x - this.x), -(np.z - this.z));
      sp = def.run;
      if (nd < def.width / 2 + 0.9 && this.biteCd <= 0 && Math.abs(np.y - this.y) < 1.6) {
        this.biteCd = BITE_COOLDOWN;
        sim.vitals.damage(np, def.bite, def.name);
        sim.effects.push('hit', np.x, np.y + 1, np.z, 1);
      }
      if (nd < def.width / 2 + 0.6) sp = 0; // 바짝 붙으면 멈춘다 (밀치지 않게)
    } else if (this.mode === 'flee' && np) {
      want = Math.atan2(np.x - this.x, np.z - this.z);
      sp = def.run;
    } else if (this.mode === 'wander') {
      want = this.heading;
      sp = def.walk;
    }
    if (sp > 0) this.yaw = wrap(this.yaw + Math.max(-4 * dt, Math.min(4 * dt, wrap(want - this.yaw))));
    this.speed = sp;
    ctx.body.step(this, dt, -Math.sin(this.yaw) * sp, -Math.cos(this.yaw) * sp);
  }
}

defineEntityType('animal', (s, sim) => LandAnimal.from(s, sim));
