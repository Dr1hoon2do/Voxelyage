/**
 * 작동하는 설치 블록의 동작 데이터 (world/workstations.ts 의 틀 위에).
 * 화덕: 불 붙이기, 연료 태우기, 굽기. 비를 맞으면 꺼진다.
 */
import { Block, BLOCK_SOLID } from '../../world/blocks';
import { defineWorkstation, type WorkCtx } from '../../world/workstations';
import { baseOf, batchKey } from '../batch';
import { ITEMS } from '../itemRegistry';
import { COOK, FUEL_SECONDS_PER_KG } from './cooking';
import { Item } from './itemIds';

/** 이 칸 위가 하늘로 열려 있나 (비를 맞는지) */
export function skyOpen(c: Pick<WorkCtx, 'body' | 'x' | 'y' | 'z'>, span = 40): boolean {
  for (let dy = 1; dy <= span; dy++) {
    const b = c.body.getBlock(c.x, c.y + dy, c.z);
    if (b > 0 && BLOCK_SOLID[b] === 1) return false;
  }
  return true;
}

const firstKey = (slot: Record<number, number> | undefined): number | undefined => {
  if (!slot) return undefined;
  for (const k in slot) if (slot[k] > 0) return Number(k);
  return undefined;
};

const TINDER = 3; // 불쏘시개로 쓰는 풀 줄기 개수

defineWorkstation({
  block: Block.Stove,
  update(c) {
    const t = (c.state.timers ??= {});
    if (!t.lit) return;
    if (c.sim.weather.at().rain > 0.3 && skyOpen(c)) {
      t.lit = 0; // 비를 맞아 꺼졌다
      return;
    }
    const fuel = (c.state.slots.fuel ??= {});
    const cook = (c.state.slots.cook ??= {});
    let left = c.gs;
    let guard = 64;
    while (left > 0 && t.lit && guard-- > 0) {
      if ((t.burn ?? 0) <= 0) {
        const k = firstKey(fuel);
        if (k === undefined) {
          t.lit = 0;
          break;
        }
        const b = baseOf(k);
        t.burn = (FUEL_SECONDS_PER_KG[b] ?? 1800) * ITEMS[b].mass;
        if (--fuel[k] <= 0) delete fuel[k];
      }
      const step = Math.min(left, t.burn);
      t.burn -= step;
      left -= step;
      // 굽기: 조리칸의 첫 재료를 한 개씩
      const ck = firstKey(cook);
      const rule = ck === undefined ? undefined : COOK[baseOf(ck)];
      if (ck === undefined || !rule) {
        t.prog = 0;
        continue;
      }
      t.prog = (t.prog ?? 0) + step;
      while (t.prog >= rule.seconds && (cook[ck] ?? 0) > 0) {
        t.prog -= rule.seconds;
        if (--cook[ck] <= 0) delete cook[ck];
        const [item, n] = rule.out;
        const key = ITEMS[item]?.shelfLife ? batchKey(item, c.sim.clock.hourStamp) : item;
        cook[key] = (cook[key] ?? 0) + n;
      }
      if (firstKey(cook) !== ck) t.prog = 0;
    }
  },
  status(c) {
    const t = c.state.timers ?? {};
    if (!t.lit) return '불: 꺼져 있다';
    const ck = firstKey(c.state.slots.cook);
    const rule = ck === undefined ? undefined : COOK[baseOf(ck)];
    const cooking = rule ? ` · ${ITEMS[baseOf(ck!)].name} 굽는 중 ${Math.min(99, Math.floor(((t.prog ?? 0) / rule.seconds) * 100))}%` : '';
    return `불: 타는 중${cooking}`;
  },
  actions: [
    {
      id: 'ignite',
      label: '불 붙이기',
      can(c, p) {
        if (c.state.timers?.lit) return '이미 타고 있다';
        const inv = c.sim.inventoryOf(p);
        if (inv.count(Item.Flint) < 1 || inv.count(Item.Pyrite) < 1) return '부싯돌과 황철석이 있어야 한다';
        if ((c.state.slots.fuel?.[Item.GrassStalk] ?? 0) < TINDER) return `연료칸에 불쏘시개(풀 줄기 ${TINDER}개)가 필요하다`;
        const fuelKinds = Object.keys(c.state.slots.fuel ?? {}).filter((k) => (c.state.slots.fuel[Number(k)] ?? 0) > 0 && Number(k) !== Item.GrassStalk);
        if (!fuelKinds.length && (c.state.slots.fuel?.[Item.GrassStalk] ?? 0) < TINDER + 1) return '불쏘시개 말고 태울 연료도 넣어야 오래 탄다';
        if (c.sim.weather.at().rain > 0.3 && skyOpen(c)) return '비가 와서 불이 붙지 않는다';
        return null;
      },
      run(c) {
        const fuel = c.state.slots.fuel;
        fuel[Item.GrassStalk] -= TINDER;
        if (fuel[Item.GrassStalk] <= 0) delete fuel[Item.GrassStalk];
        const t = (c.state.timers ??= {});
        t.lit = 1;
        t.burn = 0;
        t.prog = 0;
        return '불을 붙였다';
      },
    },
    {
      id: 'douse',
      label: '불 끄기',
      can: (c) => (c.state.timers?.lit ? null : '타고 있지 않다'),
      run(c) {
        c.state.timers!.lit = 0;
        return '불을 껐다';
      },
    },
  ],
});
