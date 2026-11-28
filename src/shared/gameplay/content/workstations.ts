/**
 * 작동하는 설치 블록의 동작 데이터 (world/workstations.ts 의 틀 위에).
 * 화덕: 불 붙이기, 연료 태우기, 굽기. 증류기: 같은 불로 바닷물을 끓여 맑은 물을 받는다.
 * 나무 물통, 빗물받이: 물을 담고, 손에 든 물통으로 푸고 붓는다. 비를 맞는 불은 꺼진다.
 * 물은 상태의 수치로 들어 있다: timers.ml (양), timers.salt (1 = 바닷물).
 */
import { Block, BLOCK_SOLID } from '../../world/blocks';
import { defineWorkstation, type WorkAction, type WorkCtx } from '../../world/workstations';
import type { PlayerState } from '../../player';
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

const raining = (c: WorkCtx): boolean => c.sim.weather.at().rain > 0.3 && skyOpen(c);

/* ---------------- 불 ---------------- */
const TINDER = 3; // 불쏘시개로 쓰는 풀 줄기 개수

/** 불을 한 틱 태운다: 연료를 하나씩 쓰며 지나간 게임 시간 step 마다 perStep 을 부른다. 비를 맞으면 꺼진다 */
function burn(c: WorkCtx, perStep: (step: number) => void): void {
  const t = (c.state.timers ??= {});
  if (!t.lit) return;
  if (raining(c)) {
    t.lit = 0;
    return;
  }
  const fuel = (c.state.slots.fuel ??= {});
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
    perStep(step);
  }
}

const fireActions: WorkAction[] = [
  {
    id: 'ignite',
    label: '불 붙이기',
    can(c, p) {
      if (c.state.timers?.lit) return '이미 타고 있다';
      const inv = c.sim.inventoryOf(p);
      if (inv.count(Item.Flint) < 1 || inv.count(Item.Pyrite) < 1) return '부싯돌과 황철석이 있어야 한다';
      const fuel = c.state.slots.fuel ?? {};
      if ((fuel[Item.GrassStalk] ?? 0) < TINDER) return `연료칸에 불쏘시개(풀 줄기 ${TINDER}개)가 필요하다`;
      const others = Object.keys(fuel).some((k) => (fuel[Number(k)] ?? 0) > 0 && Number(k) !== Item.GrassStalk);
      if (!others && (fuel[Item.GrassStalk] ?? 0) < TINDER + 1) return '불쏘시개 말고 태울 연료도 넣어야 오래 탄다';
      if (raining(c)) return '비가 와서 불이 붙지 않는다';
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
];

defineWorkstation({
  block: Block.Stove,
  update(c) {
    const cook = (c.state.slots.cook ??= {});
    const t = (c.state.timers ??= {});
    burn(c, (step) => {
      // 굽기: 조리칸의 첫 재료를 한 개씩
      const ck = firstKey(cook);
      const rule = ck === undefined ? undefined : COOK[baseOf(ck)];
      if (ck === undefined || !rule) {
        t.prog = 0;
        return;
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
    });
  },
  status(c) {
    const t = c.state.timers ?? {};
    if (!t.lit) return '불: 꺼져 있다';
    const ck = firstKey(c.state.slots.cook);
    const rule = ck === undefined ? undefined : COOK[baseOf(ck)];
    const cooking = rule ? ` · ${ITEMS[baseOf(ck!)].name} 굽는 중 ${Math.min(99, Math.floor(((t.prog ?? 0) / rule.seconds) * 100))}%` : '';
    return `불: 타는 중${cooking}`;
  },
  actions: fireActions,
});

/* ---------------- 물 ---------------- */
const WATER = { barrelMl: 5000, catcherMl: 2000, distillerInMl: 2000, distillMlPerHour: 250, rainPerHour: 1000, stormPerHour: 2000 };

const waterOf = (c: WorkCtx, key = 'ml') => c.state.timers?.[key] ?? 0;
const setWater = (c: WorkCtx, ml: number, salt: boolean, key = 'ml', saltKey = 'salt') => {
  const t = (c.state.timers ??= {});
  t[key] = Math.max(0, ml);
  t[saltKey] = salt && ml > 0 ? 1 : 0;
};

/** 손에 든 물통(개별 아이템) */
function heldFlask(c: WorkCtx, p: PlayerState) {
  const inv = c.sim.inventoryOf(p);
  const key = inv.heldKey();
  const cap = key ? ITEMS[baseOf(key)]?.fluidCap : undefined;
  const inst = key ? c.sim.items.get(key) : undefined;
  return cap && inst ? { inst, cap } : null;
}

/** 물을 받는 곳(통, 받이, 증류기 입력)에서 손에 든 물통으로 푸고, 붓는 동작 한 쌍 */
function pourActions(src: { ml: string; salt: string }, capacity: number, canPour: boolean): WorkAction[] {
  const acts: WorkAction[] = [
    {
      id: 'scoop',
      label: '물통에 푸기',
      can(c, p) {
        const f = heldFlask(c, p);
        if (!f) return '물을 담을 그릇을 손에 들어야 한다';
        if (waterOf(c, src.ml) < 1) return '물이 없다';
        const salt = waterOf(c, src.salt) > 0;
        if (f.inst.fluid && f.inst.fluid.ml > 0 && (f.inst.fluid.kind === 'salt') !== salt) return '다른 물이 이미 들어 있다';
        if ((f.inst.fluid?.ml ?? 0) >= f.cap) return '이미 가득 찼다';
        return null;
      },
      run(c, p) {
        const f = heldFlask(c, p)!;
        const have = waterOf(c, src.ml), salt = waterOf(c, src.salt) > 0;
        const take = Math.min(have, f.cap - (f.inst.fluid?.ml ?? 0));
        f.inst.fluid = { kind: salt ? 'salt' : 'fresh', ml: (f.inst.fluid?.ml ?? 0) + take };
        setWater(c, have - take, salt, src.ml, src.salt);
        return `물 ${Math.round(take)}ml를 펐다`;
      },
    },
  ];
  if (canPour)
    acts.push({
      id: 'pour',
      label: '물통에서 붓기',
      can(c, p) {
        const f = heldFlask(c, p);
        if (!f || !f.inst.fluid || f.inst.fluid.ml < 1) return '물이 든 그릇을 손에 들어야 한다';
        const have = waterOf(c, src.ml);
        if (have >= capacity) return '이미 가득 찼다';
        if (have > 0 && (waterOf(c, src.salt) > 0) !== (f.inst.fluid.kind === 'salt')) return '다른 물이 이미 들어 있다';
        return null;
      },
      run(c, p) {
        const f = heldFlask(c, p)!;
        const fl = f.inst.fluid!;
        const room = capacity - waterOf(c, src.ml);
        const put = Math.min(fl.ml, room);
        setWater(c, waterOf(c, src.ml) + put, fl.kind === 'salt', src.ml, src.salt);
        fl.ml -= put;
        if (fl.ml < 1) f.inst.fluid = undefined;
        return `물 ${Math.round(put)}ml를 부었다`;
      },
    });
  return acts;
}

const waterText = (c: WorkCtx, cap: number, key = 'ml', saltKey = 'salt') => {
  const ml = Math.round(waterOf(c, key));
  return ml > 0 ? `${waterOf(c, saltKey) > 0 ? '바닷물' : '맑은 물'} ${ml}ml / ${cap}ml` : `비어 있다 (최대 ${cap}ml)`;
};

defineWorkstation({
  block: Block.WaterBarrel,
  status: (c) => `물: ${waterText(c, WATER.barrelMl)}`,
  actions: pourActions({ ml: 'ml', salt: 'salt' }, WATER.barrelMl, true),
});

defineWorkstation({
  block: Block.RainCatcher,
  update(c) {
    const w = c.sim.weather.at();
    if (w.rain <= 0.3 || !skyOpen(c)) return;
    const rate = w.storm > 0.3 ? WATER.stormPerHour : WATER.rainPerHour;
    const ml = Math.min(WATER.catcherMl, waterOf(c) + (rate * c.gs) / 3600);
    setWater(c, ml, false);
  },
  status: (c) => `고인 빗물: ${waterText(c, WATER.catcherMl)}`,
  actions: pourActions({ ml: 'ml', salt: 'salt' }, WATER.catcherMl, false),
});

defineWorkstation({
  block: Block.Distiller,
  update(c) {
    burn(c, (step) => {
      // 끓이면 시간당 250ml 가 맑은 물이 되어 받이(out)에 고인다
      const have = waterOf(c, 'inMl');
      if (have <= 0) return;
      const make = Math.min(have, (WATER.distillMlPerHour * step) / 3600);
      setWater(c, have - make, waterOf(c, 'inSalt') > 0, 'inMl', 'inSalt');
      setWater(c, waterOf(c, 'outMl') + make, false, 'outMl', 'outSalt');
    });
  },
  status(c) {
    return `불: ${c.state.timers?.lit ? '타는 중' : '꺼져 있다'} · 끓일 물: ${waterText(c, WATER.distillerInMl, 'inMl', 'inSalt')} · 맑은 물: ${Math.round(waterOf(c, 'outMl'))}ml`;
  },
  actions: [
    ...fireActions,
    ...pourActions({ ml: 'inMl', salt: 'inSalt' }, WATER.distillerInMl, true).map((a) => ({ ...a, id: a.id === 'scoop' ? 'scoopIn' : 'pourIn', label: a.id === 'scoop' ? '끓일 물 푸기' : '끓일 물 붓기' })),
    {
      id: 'scoopOut',
      label: '맑은 물 푸기',
      can(c, p) {
        const f = heldFlask(c, p);
        if (!f) return '물을 담을 그릇을 손에 들어야 한다';
        if (waterOf(c, 'outMl') < 1) return '받은 물이 없다';
        if (f.inst.fluid && f.inst.fluid.ml > 0 && f.inst.fluid.kind === 'salt') return '다른 물이 이미 들어 있다';
        if ((f.inst.fluid?.ml ?? 0) >= f.cap) return '이미 가득 찼다';
        return null;
      },
      run(c, p) {
        const f = heldFlask(c, p)!;
        const take = Math.min(waterOf(c, 'outMl'), f.cap - (f.inst.fluid?.ml ?? 0));
        f.inst.fluid = { kind: 'fresh', ml: (f.inst.fluid?.ml ?? 0) + take };
        setWater(c, waterOf(c, 'outMl') - take, false, 'outMl', 'outSalt');
        return `맑은 물 ${Math.round(take)}ml를 펐다`;
      },
    },
  ],
});

