/**
 * FishingSystem — 낚시. 낚싯대를 들고 '사용'하면 찌를 던진다. 찌는 포물선으로 날아가 물에 닿으면 뜨고,
 * 기다리다 입질이 오면 다시 '사용'해서 건져 올린다.
 *   idle → (던지기) flying → (물에 닿음) waiting → (입질) bite → (건지기) 생선 / 늦으면 놓침
 * 너무 일찍 당기면 줄만 감긴다. 상태는 플레이어별이고 저장하지 않는다 (불러오면 처음부터).
 */
import { BLOCK_SOLID, Block } from '../world/blocks';
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { Item } from '../gameplay/content/itemIds';
import { ITEMS } from '../gameplay/items';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

export type CastState = 'flying' | 'waiting' | 'bite';

export interface Cast {
  state: CastState;
  /** 찌 위치와 속도 (날아가는 동안 쓴다) */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 지금 상태로 흐른 시간 */
  t: number;
  /** waiting 에서 입질까지 걸리는 시간 */
  biteAt: number;
  /** 찌가 물에 닿은 횟수 (클라이언트가 물보라를 내는 신호) */
  splashes: number;
}

const THROW_SPEED = 13;
const THROW_LIFT = 1.6;
const GRAVITY = 14;
const FLIGHT_MAX = 3.5;
const BITE_WINDOW = 1.6;
const LEASH = 22; // 찌에서 이만큼 멀어지면 줄이 풀린다
const SURFACE = SEA_LEVEL - 0.12; // 수면(물 윗면) 높이

export class FishingSystem {
  private readonly casts = new Map<number, Cast>();
  private seq = 0;

  constructor(private readonly sim: Sim) {}

  castOf(p: PlayerState): Cast | undefined {
    return this.casts.get(p.id);
  }

  /** 모든 던진 줄을 거둔다 (불러오기 등) */
  clear(): void {
    this.casts.clear();
  }

  /** 낚싯대를 쓴다: 던지거나, 건지거나, 거둔다. 처리했으면 true */
  use(p: PlayerState, dx: number, dy: number, dz: number): boolean {
    const inv = this.sim.inventoryOf(p);
    if (!inv.held || ITEMS[inv.held].tool !== 'rod') return false;
    const cast = this.casts.get(p.id);
    const ev = this.sim.events;
    if (!cast) {
      // 손에서 찌를 던진다: 시선 방향으로 날아가 포물선을 그리며 떨어진다
      const n = this.seq++;
      this.casts.set(p.id, {
        state: 'flying',
        x: p.x + dx * 0.6, y: p.y + 1.45 + dy * 0.6, z: p.z + dz * 0.6,
        vx: dx * THROW_SPEED, vy: dy * THROW_SPEED + THROW_LIFT, vz: dz * THROW_SPEED,
        t: 0,
        biteAt: 4 + hash2(n, Math.floor(this.sim.time), this.sim.seed) * 9,
        splashes: 0,
      });
      return true;
    }
    if (cast.state === 'bite') {
      this.casts.delete(p.id);
      const n = hash2(this.seq++, Math.floor(this.sim.time * 7), this.sim.seed) < 0.2 ? 2 : 1;
      if (inv.add(Item.RawFish, n) < n) {
        ev.push(p.id, '가방이 가득 차서 놓쳤다', 'bad');
        return true;
      }
      ev.push(p.id, n > 1 ? `생선 ${n}마리를 건졌다!` : '생선을 건졌다!', 'good');
      return true;
    }
    this.casts.delete(p.id);
    if (cast.state === 'waiting') ev.push(p.id, '줄을 감았다');
    return true;
  }

  update(dt: number): void {
    for (const [id, c] of this.casts) {
      const p = this.sim.players.find((q) => q.id === id);
      const held = p ? this.sim.inventoryOf(p).held : 0;
      if (!p || !held || ITEMS[held].tool !== 'rod' || Math.hypot(p.x - c.x, p.z - c.z) > LEASH) {
        this.casts.delete(id);
        if (p) this.sim.events.push(id, '줄이 풀렸다');
        continue;
      }
      c.t += dt;
      if (c.state === 'flying') {
        this.fly(c, dt, id);
        continue;
      }
      if (c.state === 'waiting' && c.t >= c.biteAt) {
        c.state = 'bite';
        c.t = 0;
        c.splashes++;
        this.sim.events.push(id, '입질이 왔다! 지금 당겨라', 'good');
      } else if (c.state === 'bite' && c.t >= BITE_WINDOW) {
        this.casts.delete(id);
        this.sim.events.push(id, '놓쳤다', 'bad');
      }
    }
  }

  /** 날아가는 찌: 중력으로 떨어지다 물에 닿으면 뜨고, 뭍이나 구조물에 닿으면 줄을 거둔다 */
  private fly(c: Cast, dt: number, id: number): void {
    const steps = 3;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      c.vy -= GRAVITY * h;
      c.x += c.vx * h;
      c.y += c.vy * h;
      c.z += c.vz * h;
      const b = this.sim.world.getBlock(Math.floor(c.x), Math.floor(c.y), Math.floor(c.z));
      if (b === Block.Water && c.vy <= 0) {
        c.state = 'waiting';
        c.y = SURFACE;
        c.vx = c.vy = c.vz = 0;
        c.t = 0;
        c.splashes++;
        return;
      }
      if (b !== Block.Water && BLOCK_SOLID[b] === 1) {
        this.casts.delete(id);
        this.sim.events.push(id, '찌가 물이 아닌 곳에 떨어졌다', 'bad');
        return;
      }
    }
    if (c.t > FLIGHT_MAX) {
      this.casts.delete(id);
      this.sim.events.push(id, '찌가 물에 닿지 않았다', 'bad');
    }
  }
}
