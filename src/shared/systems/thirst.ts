/**
 * ThirstSystem — 수분(갈증)과 마시기, 허기와 갈증이 합쳐 주는 디버프.
 * 수분은 0~1 (2500ml 기준)이고 하루 1000ml 줄어든다. 바닷물을 마시면 상태이상이 단계별로 쌓여 수분이 더 빨리 준다.
 * 허기·수분 막대는 모두 앞 60%, 뒤 40%라서, 뒤 막대(0.4 아래)부터 속도·기력 회복이 줄고 0%에서 더 줄어든다.
 */
import { CONFIG } from '../core/config';
import { ITEMS } from '../gameplay/items';
import { baseOf } from '../gameplay/batch';
import { Block } from '../world/blocks';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

const S = CONFIG.survival;

export interface DrinkResult {
  ok: boolean;
  text: string;
}

/** 한 막대(0~1)가 주는 디버프 비율 */
export function barDebuff(v: number): number {
  if (v <= 0) return S.debuffZero;
  return v < S.lowBelow ? S.debuffLow : 0;
}

export class ThirstSystem {
  constructor(private readonly sim: Sim) {}

  update(dt: number): void {
    const base = S.thirstDayMl / S.thirstMaxMl / this.sim.clock.dayLength;
    for (const p of this.sim.players) {
      p.thirst = Math.max(0, p.thirst - base * (1 + S.saltDrainPerStage * p.saltStage) * dt);
      if (p.saltStage > 0) {
        p.saltT -= dt;
        if (p.saltT <= 0) {
          p.saltStage = 0;
          p.saltT = 0;
        }
      }
    }
  }

  /** 허기와 갈증이 합쳐 주는 이동 속도·기력 회복 배율 */
  debuffMul(p: PlayerState): number {
    return Math.max(0.4, 1 - barDebuff(p.hunger) - barDebuff(p.thirst));
  }

  /** ml 만큼 마신다. 바닷물이면 수분이 반만 차고 상태이상이 쌓인다 */
  private sip(p: PlayerState, ml: number, salt: boolean): void {
    p.thirst = Math.min(1, p.thirst + (ml * (salt ? 0.5 : 1)) / S.thirstMaxMl);
    if (!salt) return;
    p.saltMl += ml;
    while (p.saltMl >= S.saltStepMl) {
      p.saltMl -= S.saltStepMl;
      p.saltStage = Math.min(S.saltMaxStage, p.saltStage + 1);
      p.saltT = p.saltStage * S.saltStageSec;
    }
  }

  /** 눈높이에서 dir 방향으로 거리 reach 안의 첫 물 칸의 종류. 없으면 null */
  waterAhead(p: PlayerState, dx: number, dy: number, dz: number, reach = 3.5): 'fresh' | 'salt' | null {
    const ex = p.x, ey = p.y + CONFIG.player.eye, ez = p.z;
    const w = this.sim.world;
    for (let t = 0.2; t <= reach; t += 0.1) {
      const x = ex + dx * t, y = ey + dy * t, z = ez + dz * t;
      const b = w.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
      if (b === Block.Water) return this.sim.gen.isFreshColumn(Math.floor(x), Math.floor(z)) ? 'fresh' : 'salt';
      if (b > 0 && b !== Block.Water && w.isSolid(Math.floor(x), Math.floor(y), Math.floor(z))) return null;
    }
    return null;
  }

  /** 손에 든 그릇(또는 보는 물)에서 seconds 초만큼 마신다. 초당 drinkMlPerSec */
  drink(p: PlayerState, dir: [number, number, number], seconds: number): DrinkResult {
    if (p.dead) return { ok: false, text: '' };
    if (p.thirst > 0.995) return { ok: false, text: '더 마실 수 없다' };
    const inv = this.sim.inventoryOf(p);
    const key = inv.heldKey();
    const inst = key ? this.sim.items.get(key) : undefined;
    const want = Math.min(S.drinkMlPerSec * seconds, (1 - p.thirst) * S.thirstMaxMl);
    if (inst?.fluid && inst.fluid.ml > 0) {
      const ml = Math.min(want, inst.fluid.ml);
      this.sip(p, ml, inst.fluid.kind === 'salt');
      inst.fluid.ml -= ml;
      if (inst.fluid.ml <= 0.5) inst.fluid = undefined;
      return { ok: true, text: '' };
    }
    const kind = this.waterAhead(p, dir[0], dir[1], dir[2]);
    if (!kind || (key && ITEMS[baseOf(key)]?.fluidCap)) return { ok: false, text: kind ? '' : '마실 물이 없다' };
    this.sip(p, want, kind === 'salt');
    return { ok: true, text: kind === 'salt' ? '바닷물이다. 마실수록 갈증이 심해진다' : '' };
  }

  /** 손에 든 빈 그릇에 보는 물을 채운다 */
  fill(p: PlayerState, dir: [number, number, number]): DrinkResult {
    const inv = this.sim.inventoryOf(p);
    const key = inv.heldKey();
    const cap = key ? ITEMS[baseOf(key)]?.fluidCap : undefined;
    const inst = key ? this.sim.items.get(key) : undefined;
    if (!cap || !inst) return { ok: false, text: '물을 담을 그릇을 들어야 한다' };
    const kind = this.waterAhead(p, dir[0], dir[1], dir[2]);
    if (!kind) return { ok: false, text: '담을 물이 없다' };
    if (inst.fluid && inst.fluid.kind !== kind && inst.fluid.ml > 0) return { ok: false, text: '다른 물이 이미 들어 있다' };
    if ((inst.fluid?.ml ?? 0) >= cap) return { ok: false, text: '이미 가득 찼다' };
    inst.fluid = { kind, ml: cap };
    return { ok: true, text: kind === 'fresh' ? '물을 담았다' : '바닷물을 담았다 (마시면 탈이 난다)' };
  }

  /** 먹은 음식이 함께 채우는 수분 */
  eatWater(p: PlayerState, ml: number): void {
    this.sip(p, ml, false);
  }
}
