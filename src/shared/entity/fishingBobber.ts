/**
 * FishingBobber — 낚시찌 엔티티. 플레이어가 낚싯대로 던지면 생기고, 줄을 거두면 사라진다 (저장하지 않는다).
 * 스스로 행동한다:
 *   flying  손에서 포물선으로 날아간다. 물에 닿으면 뜨고, 뭍·구조물에 닿으면 사라진다.
 *   waiting 수면에 떠서 입질을 기다린다.
 *   bite    입질: 이때 당기면 생선을 얻는다. 놓치면 사라진다.
 * 던지는 것과 건지는 것은 FishingSystem 이 맡고, 여기는 찌 자신의 물리와 상태 변화다.
 */
import { BLOCK_SOLID, Block } from '../world/blocks';
import { SEA_LEVEL } from '../core/constants';
import { ITEMS } from '../gameplay/items';
import { Entity, type EntityContext, type EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import type { Fish } from './fish';

export type BobberState = 'flying' | 'waiting' | 'bite';

const GRAVITY = 14;
const FLIGHT_MAX = 3.5;
const BITE_WINDOW = 1.6;
const LEASH = 22; // 주인에게서 이만큼 멀어지면 줄이 풀린다
export const SURFACE = SEA_LEVEL - 0.12; // 수면(물 윗면) 높이

export class FishingBobber extends Entity {
  readonly type = 'bobber';
  state: BobberState = 'flying';
  /** 지금 상태로 흐른 시간 (초) */
  t = 0;
  /** 물에 닿거나 입질이 올 때마다 늘어난다 (클라이언트가 물보라를 내는 신호) */
  splashes = 0;
  /** 입질한 물고기 (있으면 건질 때 그 물고기가 잡힌다) */
  fish: Fish | null = null;

  constructor(
    id: number,
    /** 던진 플레이어 id */
    readonly owner: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    /** waiting 에서 입질까지 걸리는 시간 (초) */
    readonly biteAt: number,
  ) {
    super(id, x, y, z, 0, 0, '찌');
    this.vx = vx;
    this.vy = vy;
    this.vz = vz;
    this.width = 0.2;
    this.height = 0.2;
    this.persistent = false;
    this.solid = false;
    this.pickable = false;
  }

  snapshot(): EntitySnapshot {
    return { ...super.snapshot(), owner: this.owner, state: this.state, splashes: this.splashes, biteAt: this.biteAt };
  }

  /** 접속자 화면용: 호스트가 보낸 모습으로 되살린다 */
  static from(s: EntitySnapshot): FishingBobber {
    const b = new FishingBobber(s.id, Number(s.owner ?? 0), s.x, s.y, s.z, 0, 0, 0, Number(s.biteAt ?? 0));
    b.state = (s.state as BobberState) ?? 'flying';
    b.splashes = Number(s.splashes ?? 0);
    b.yaw = s.yaw;
    return b;
  }

  update(dt: number, ctx: EntityContext): void {
    const sim = ctx.sim;
    const p = sim.players.find((q) => q.id === this.owner);
    const held = p ? sim.inventoryOf(p).held : 0;
    // 주인이 낚싯대를 놓았거나 너무 멀어지면 줄이 풀린다
    if (!p || !held || ITEMS[held].tool !== 'rod' || Math.hypot(p.x - this.x, p.z - this.z) > LEASH) {
      this.removed = true;
      if (p) sim.events.push(this.owner, '줄이 풀렸다');
      return;
    }
    this.t += dt;
    if (this.fish && this.removed) this.fish.lure = 0;
    if (this.state === 'flying') {
      this.fly(dt, ctx);
    } else if (this.state === 'waiting') {
      // 가까운 물고기를 부른다. 다가와서 찌에 닿으면 문다. 한참 지나도 물고기가 없으면 운 좋게 물릴 수도 있다
      if (!this.fish || this.fish.removed || this.fish.dead) {
        this.fish = sim.fauna.nearestFish(this.x, this.y, this.z, 14);
        if (this.fish) this.fish.lure = this.id;
      }
      const near = this.fish ? Math.hypot(this.fish.x - this.x, this.fish.z - this.z) < 0.7 && this.t > 2 : false;
      if (near || this.t >= this.biteAt + 9) {
        this.state = 'bite';
        this.t = 0;
        this.splashes++;
        sim.events.push(this.owner, '입질이 왔다! 지금 당겨라', 'good');
      }
    } else if (this.state === 'bite' && this.t >= BITE_WINDOW) {
      this.removed = true;
      sim.events.push(this.owner, '놓쳤다', 'bad');
    }
  }

  /** 날아가는 동안: 중력으로 떨어지다 물에 닿으면 뜨고, 뭍이나 구조물에 닿으면 줄을 거둔다 */
  private fly(dt: number, ctx: EntityContext): void {
    const steps = 3;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.vy -= GRAVITY * h;
      this.x += this.vx * h;
      this.y += this.vy * h;
      this.z += this.vz * h;
      const b = ctx.sim.world.getBlock(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z));
      if (b === Block.Water && this.vy <= 0) {
        this.state = 'waiting';
        this.y = SURFACE;
        this.vx = this.vy = this.vz = 0;
        this.t = 0;
        this.splashes++;
        return;
      }
      if (b !== Block.Water && BLOCK_SOLID[b] === 1) {
        this.removed = true;
        ctx.sim.events.push(this.owner, '찌가 물이 아닌 곳에 떨어졌다', 'bad');
        return;
      }
    }
    if (this.t > FLIGHT_MAX) {
      this.removed = true;
      ctx.sim.events.push(this.owner, '찌가 물에 닿지 않았다', 'bad');
    }
  }
}

defineEntityType('bobber', (s) => FishingBobber.from(s));
