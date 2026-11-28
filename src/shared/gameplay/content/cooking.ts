/**
 * 화덕 조리 규칙: 조리칸에 넣은 것이 불 위에서 무엇으로 바뀌는지 (7단계).
 * 시간은 게임 시간 초다 (1시간 = 3600). 한 번에 한 개씩 굽는다.
 * 규칙: 조리 500g당 1시간(음식), 나무 1kg은 4시간에 숯 300g, 날 토기는 6시간.
 */
import { Item } from './itemIds';
import { ITEMS } from '../itemRegistry';

export interface CookRule {
  /** 만들어지는 아이템과 개수 */
  out: [number, number];
  /** 한 개를 굽는 데 걸리는 시간 (게임 초) */
  seconds: number;
}

const HOUR = 3600;
/** 음식: 500g당 1시간 */
const food = (item: number, out: number): CookRule => ({ out: [out, 1], seconds: (ITEMS[item].mass / 0.5) * HOUR });
/** 나무: 1kg당 4시간에 숯 300g */
const char = (item: number): CookRule => ({ out: [Item.Charcoal, Math.round(ITEMS[item].mass * 300)], seconds: ITEMS[item].mass * 4 * HOUR });

export const COOK: Record<number, CookRule> = {};
export function defineCooking(item: number, rule: CookRule): void {
  COOK[item] = rule;
}

defineCooking(Item.RawFish, food(Item.RawFish, Item.CookedFish));
defineCooking(Item.RawMeat, food(Item.RawMeat, Item.CookedMeat));
defineCooking(Item.RawPot, { out: [Item.Pot, 1], seconds: 6 * HOUR });
for (const w of [Item.Branch, Item.Plank, Item.PinePlank, Item.OakPlank, Item.BambooPlank]) defineCooking(w, char(w));

/** 연료로 태우는 재료와 1kg당 타는 시간 (게임 초): 나무 30분, 숯은 두 배 */
export const FUEL_SECONDS_PER_KG: Record<number, number> = {
  [Item.Branch]: 1800,
  [Item.Plank]: 1800,
  [Item.PinePlank]: 1800,
  [Item.OakPlank]: 1800,
  [Item.BambooPlank]: 1800,
  [Item.GrassStalk]: 1800,
  [Item.Charcoal]: 3600,
};
