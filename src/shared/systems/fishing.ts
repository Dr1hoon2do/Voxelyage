/**
 * FishingSystem — 낚시. 낚싯대를 들고 물을 향해 '사용'하면 찌를 던지고, 기다리다 입질이 오면 다시 '사용'해서 건져 올린다.
 *   idle → (던지기) waiting → (입질) bite → (건지기) 생선 / 늦으면 놓침
 * 너무 일찍 당기면 줄만 감긴다. 상태는 플레이어별이고 저장하지 않는다 (불러오면 처음부터).
 */
import { Block } from '../world/blocks';
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { Item } from '../gameplay/content/itemIds';
import { ITEMS } from '../gameplay/items';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

export type CastState = 'waiting' | 'bite';

export interface Cast {
  state: CastState;
  /** 찌 위치 */
  x: number;
  y: number;
  z: number;
  /** 지금 상태로 흐른 시간 */
  t: number;
  /** waiting 에서 입질까지 걸리는 시간 */
  biteAt: number;
}

const MAX_CAST = 14;
const MIN_CAST = 2.5;
const BITE_WINDOW = 1.6;
const LEASH = 9; // 찌에서 이만큼 멀어지면 줄이 풀린다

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
      const spot = this.findWater(p, dx, dy, dz);
      if (!spot) {
        ev.push(p.id, '물을 향해 던져야 한다', 'bad');
        return true;
      }
      const n = this.seq++;
      this.casts.set(p.id, { state: 'waiting', ...spot, t: 0, biteAt: 4 + hash2(n, Math.floor(this.sim.time), this.sim.seed) * 9 });
      ev.push(p.id, '찌를 던졌다');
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
    ev.push(p.id, '줄을 감았다');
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
      if (c.state === 'waiting' && c.t >= c.biteAt) {
        c.state = 'bite';
        c.t = 0;
        this.sim.events.push(id, '입질이 왔다! 지금 당겨라', 'good');
      } else if (c.state === 'bite' && c.t >= BITE_WINDOW) {
        this.casts.delete(id);
        this.sim.events.push(id, '놓쳤다', 'bad');
      }
    }
  }

  /** 시선 방향으로 가다가 처음 만나는 수면 점 */
  private findWater(p: PlayerState, dx: number, dy: number, dz: number): { x: number; y: number; z: number } | null {
    const ox = p.x, oy = p.y + 1.62, oz = p.z;
    const world = this.sim.world;
    for (let d = MIN_CAST; d <= MAX_CAST; d += 0.25) {
      const x = ox + dx * d, y = oy + dy * d, z = oz + dz * d;
      const b = world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
      if (b === Block.Water) return { x, y: SEA_LEVEL - 0.1, z };
      if (b > 0 && b !== Block.Water) return null; // 뭍이나 구조물에 먼저 닿았다
    }
    return null;
  }
}
