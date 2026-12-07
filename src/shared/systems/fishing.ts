/**
 * FishingSystem — 낚시 조작. 낚싯대를 들고 '사용'하면 찌 엔티티(FishingBobber)를 던지고,
 * 입질이 왔을 때 다시 '사용'하면 건져 올린다. 찌의 비행·입질은 찌 엔티티가 스스로 처리한다.
 *   (사용) 찌 없음 → 던지기 / 입질 중 → 건지기 / 그 밖 → 줄 거두기
 */
import { hash2 } from '../core/noise';
import { FishingBobber } from '../entity/fishingBobber';
import { Item } from '../gameplay/content/itemIds';
import { ITEMS } from '../gameplay/items';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

const THROW_SPEED = 13;
const THROW_LIFT = 1.6;

export class FishingSystem {
  private seq = 0;

  constructor(private readonly sim: Sim) {}

  /** 이 플레이어가 던져 둔 찌 */
  castOf(p: PlayerState): FishingBobber | undefined {
    return this.sim.entities.ofType(FishingBobber).find((b) => b.owner === p.id && !b.removed);
  }

  /** 던져 둔 찌를 모두 거둔다 (불러오기 등) */
  clear(): void {
    for (const b of this.sim.entities.ofType(FishingBobber)) b.removed = true;
  }

  /** 낚싯대를 쓴다: 던지거나, 건지거나, 거둔다. 처리했으면 true */
  use(p: PlayerState, dx: number, dy: number, dz: number): boolean {
    const inv = this.sim.inventoryOf(p);
    if (!inv.held || ITEMS[inv.held].tool !== 'rod') return false;
    const bobber = this.castOf(p);
    const ev = this.sim.events;
    if (!bobber) {
      // 손에서 찌를 던진다: 시선 방향으로 날아가 포물선을 그리며 떨어진다
      const n = this.seq++;
      this.sim.entities.spawn(
        new FishingBobber(
          this.sim.entities.newId(),
          p.id,
          p.x + dx * 0.6, p.y + 1.45 + dy * 0.6, p.z + dz * 0.6,
          dx * THROW_SPEED, dy * THROW_SPEED + THROW_LIFT, dz * THROW_SPEED,
          4 + hash2(n, Math.floor(this.sim.time), this.sim.seed) * 9,
        ),
      );
      return true;
    }
    bobber.removed = true;
    if (bobber.state === 'bite') {
      // 입질한 물고기가 있으면 그 물고기를 건진다 (큰 놈은 두 마리 몫). 없으면 운에 따라
      const fish = bobber.fish;
      let n = fish && !fish.removed ? (fish.size > 1.2 ? 2 : 1) : hash2(this.seq++, Math.floor(this.sim.time * 7), this.sim.seed) < 0.2 ? 2 : 1;
      if (fish && !fish.removed) fish.removed = true;
      if (this.sim.skills.roll(p, 'fishing', 0.04)) n++; // 낚시 숙련: 한 마리 더
      this.sim.skills.gain(p, 'fishing', 2);
      if (inv.add(Item.RawFish, n) < n) ev.push(p.id, '가방이 가득 차서 놓쳤다', 'bad');
      else ev.push(p.id, n > 1 ? `생선 ${n}마리를 건졌다!` : '생선을 건졌다!', 'good');
    } else if (bobber.state === 'waiting') ev.push(p.id, '줄을 감았다');
    return true;
  }
}
