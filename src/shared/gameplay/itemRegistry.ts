/**
 * 아이템 정의 레지스트리. 정의 데이터는 content/items.ts 에 있고, 여기는 틀과 조회만 가진다.
 * 새 아이템은 content/items.ts 에 defineItem({...}) 한 줄을 더하면 된다 (가방·손에 들기·놓기·버리기가 자동으로 따라온다).
 */
import type { ToolClass } from '../world/materials';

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
}

export const ITEMS: Record<number, ItemDef> = {};
/** 블록 → 놓을 수 있는 재료 아이템 */
export const ITEM_FOR_BLOCK: Record<number, number> = {};

export function defineItem(d: ItemDef): ItemDef {
  if (ITEMS[d.id]) throw new Error(`아이템 id ${d.id} 가 겹칩니다 (${ITEMS[d.id].name}, ${d.name})`);
  ITEMS[d.id] = d;
  if (d.block !== undefined) ITEM_FOR_BLOCK[d.block] = d.id;
  return d;
}
