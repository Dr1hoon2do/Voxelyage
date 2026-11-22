/**
 * 아이템 정의 레지스트리. 정의 데이터는 content/items.ts 에 있고, 여기는 틀과 조회만 가진다.
 * 새 아이템은 content/items.ts 에 defineItem({...}) 한 줄을 더하면 된다 (가방·손에 들기·놓기·버리기가 자동으로 따라온다).
 */
import type { ToolClass } from '../world/materials';
import { baseOf, isBatchKey } from './batch';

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
  food?: { nutrition: number };
  /** 유통기한 (게임 일수). 없으면 상하지 않는다. 월드 시계 기준 (freshness.ts) */
  shelfLife?: number;
  /** 상한 뒤에 바뀌는 아이템 id (기본: 썩은 음식) */
  rotsInto?: number;
  /** 기본 가격 (금화). 없으면 거래할 수 없다 */
  value?: number;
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
