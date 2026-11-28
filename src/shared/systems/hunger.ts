/**
 * HungerSystem — 허기와 먹기.
 * 허기는 1(배부름) → 0(굶음). 월드 시계에 따라 줄고(CONFIG.survival.hungerDays 게임 일), 굶으면 이동·기력 회복이 줄어든다 (ThirstSystem.debuffMul 이 갈증과 합친다).
 * 먹는 양은 음식의 영양 × 신선도 배율이다. 상한 음식(영양 < 0)을 먹으면 탈이 나서 허기가 오히려 준다.
 */
import { CONFIG } from '../core/config';
import { nutritionFactor, stageOf } from '../gameplay/freshness';
import { ITEMS } from '../gameplay/items';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

export interface EatResult {
  ok: boolean;
  text: string;
}

export class HungerSystem {
  constructor(private readonly sim: Sim) {}

  update(dt: number): void {
    const rate = 1 / (CONFIG.survival.hungerDays * this.sim.clock.dayLength);
    for (const p of this.sim.players) p.hunger = Math.max(0, p.hunger - rate * dt);
  }

  /** 손에 든 음식을 한 입(1개) 먹는다 */
  eat(p: PlayerState): EatResult {
    const inv = this.sim.inventoryOf(p);
    const key = inv.held;
    const def = key ? ITEMS[key] : undefined;
    if (!def?.food || !inv.has(key)) return { ok: false, text: '손에 든 것은 먹을 수 없다' };
    const stage = stageOf(key, this.sim.clock.hourStamp);
    const gain = def.food.nutrition * (def.food.nutrition > 0 ? nutritionFactor(stage) : 1);
    if (gain > 0 && p.hunger > 0.97) return { ok: false, text: '배가 부르다' };
    inv.remove(key, 1);
    if (def.food.water) this.sim.thirst.eatWater(p, def.food.water);
    p.hunger = Math.max(0, Math.min(1, p.hunger + gain));
    if (gain < 0) return { ok: true, text: `${def.name}을 먹고 탈이 났다` };
    const note = stage === 'stale' ? ' (상해서 덜 든든하다)' : '';
    return { ok: true, text: `${def.name}을 먹었다${note}` };
  }
}
