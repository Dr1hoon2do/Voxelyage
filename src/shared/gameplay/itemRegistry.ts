/**
 * 아이템 정의 레지스트리. 정의 데이터는 content/items.ts 에 있고, 여기는 틀과 조회만 가진다.
 * 새 아이템은 content/items.ts 에 defineItem({...}) 한 줄을 더하면 된다 (가방·손에 들기·놓기·버리기가 자동으로 따라온다).
 */
import type { ToolClass } from '../world/materials';
import { baseOf, isBatchKey } from './batch';

export interface WeaponDef {
  kind: 'melee' | 'ranged';
  /** 한 번 맞힐 때 피해 */
  damage: number;
  /** 근접: 닿는 거리(m) / 원거리: 사거리(m) */
  reach: number;
  /** 다음 공격까지 (초) */
  cooldown: number;
  /** 원거리: 쓰는 탄약 아이템 id */
  ammo?: number;
  /** 원거리: 탄속(m/s)과 흩어짐(rad) */
  speed?: number;
  spread?: number;
}

export interface ItemDef {
  id: number;
  name: string;
  /** 하나(1개)의 질량 kg */
  mass: number;
  kind: 'material' | 'tool' | 'container';
  hex: number;
  /** 재료: 놓을 수 있는 블록과 한 칸에 필요한 개수 */
  block?: number;
  perBlock?: number;
  /** 도구 */
  tool?: ToolClass;
  quality?: number;
  /** 가방 */
  capacity?: number;
  reduction?: number;
  /** 음식: 먹으면 채우는 허기(0~1). 음수면 탈이 난다 */
  food?: { nutrition: number; /** 먹으면 함께 채우는 수분(ml) */ water?: number };
  /** 액체를 담는 그릇의 용량(ml). 개별 아이템(instance)이어야 한다 */
  fluidCap?: number;
  /** 유통기한 (게임 일수). 없으면 상하지 않는다. 월드 시계 기준 (freshness.ts) */
  shelfLife?: number;
  /** 상한 뒤에 바뀌는 아이템 id (기본: 썩은 음식) */
  rotsInto?: number;
  /** 무기: 근접이면 reach 안의 것을 베고, 원거리면 ammo 를 소비해 발사체를 쏜다 */
  weapon?: WeaponDef;
  /** 배낭: 메면 들 수 있는 무게 한도가 이만큼(kg) 늘어난다 */
  carryBonus?: number;
  /** 도구: 필요한 손 수 (기본 1). 2 이면 양손을 쓴다 */
  hands?: 1 | 2;
  /** 가방: 이 배율만큼 안의 음식이 느리게 상한다 (통, 소금 항아리 …). 1보다 커야 한다 */
  preserve?: number;
  /** 기본 가격 (금화). 없으면 거래할 수 없다 */
  value?: number;
  /** 개별 아이템: 하나하나 부품·내구도·담긴 양이 다르다 (itemInstances.ts). 쌓이지 않는다 */
  instance?: boolean;
  /** 개수 대신 무게 단위로 센다: 1개가 1g 이고 mass 는 1g 의 질량(kg)이다. 인벤토리에는 수백 개씩 들어 있다 */
  unit?: 'g';
}

const DEFS: Record<number, ItemDef> = {};
/**
 * 아이템 정의 조회. 배치 키(만든 시각이 붙은 키, batch.ts)로 찾아도 기본 아이템의 정의가 나온다.
 */
export const ITEMS: Record<number, ItemDef> = new Proxy(DEFS, {
  get(t, p, r) {
    if (typeof p === 'string') {
      const n = Number(p);
      if (Number.isInteger(n) && isBatchKey(n)) return t[baseOf(n)];
    }
    return Reflect.get(t, p, r);
  },
});
/** 블록 → 놓을 수 있는 재료 아이템 */
export const ITEM_FOR_BLOCK: Record<number, number> = {};

export function defineItem(d: ItemDef): ItemDef {
  if (d.id >= 1000) throw new Error(`아이템 id ${d.id} 는 1000 미만이어야 합니다 (배치 키 때문)`);
  if (DEFS[d.id]) throw new Error(`아이템 id ${d.id} 가 겹칩니다 (${DEFS[d.id].name}, ${d.name})`);
  DEFS[d.id] = d;
  if (d.block !== undefined) ITEM_FOR_BLOCK[d.block] = d.id;
  return d;
}
