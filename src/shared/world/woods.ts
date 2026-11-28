/**
 * 목재 종류 표. 수레 같은 '나무로 만드는 물건'의 종류별 변형은 이 표만 보고 자동으로 만들어진다.
 *
 * 새 나무를 늘리는 법:
 *   1. gameplay/content/itemIds.ts 에 그 나무의 판자 아이템을 만든다 (예: BirchPlank).
 *   2. 아래 WOODS 끝에 한 줄을 더한다. (key, 이름, 판자 아이템, 색, 무게 배율, 튼튼함 배율)
 * 그러면 수레 상자, 바퀴, 손잡이의 블록, 아이템, 모델, 레시피, 내구도가 모두 생긴다.
 *
 * 번호 규칙 (저장에 들어가므로 순서를 바꾸지 않는다, 새 나무는 끝에만 붙인다):
 *   블록 id = 38 + 나무 번호 * 3 + 종류,  아이템 id = 98 + 나무 번호 * 3 + 종류   (종류 0 상자, 1 바퀴, 2 손잡이)
 *   0번(야자수)이 처음 만든 38~40, 98~100 이다. 블록 id 는 255 가 한계라 나무는 70종 넘게 못 늘린다.
 */
import { Item } from '../gameplay/content/itemIds';

export interface WoodDef {
  key: string;
  name: string;
  /** 이 나무의 판자 아이템 (제작 재료) */
  plank: number;
  /** 대표 색 (수레 상자 판자색). 어두운 판, 테두리, 축 색은 여기서 계산한다 */
  color: number;
  /** 질량 배율 (야자수 1) */
  weight: number;
  /** 튼튼함 배율 (야자수 1): 블록 체력과 구조 강도에 곱한다 */
  sturdy: number;
}

export const WOODS: readonly WoodDef[] = [
  { key: 'palm', name: '야자수', plank: Item.Plank, color: 0xa07a48, weight: 1, sturdy: 0.8 },
  { key: 'pine', name: '소나무', plank: Item.PinePlank, color: 0xd2a86a, weight: 0.8, sturdy: 1 },
  { key: 'oak', name: '참나무', plank: Item.OakPlank, color: 0x9a6b3a, weight: 1.4, sturdy: 1.3 },
  { key: 'bamboo', name: '대나무', plank: Item.BambooPlank, color: 0xd8c47a, weight: 0.7, sturdy: 0.7 },
];

/** 수레 부품 종류 */
export const CART_PARTS = ['box', 'wheel', 'handle'] as const;
export type CartPart = (typeof CART_PARTS)[number];
export const CART_PART_NAME: Record<CartPart, string> = { box: '수레 상자', wheel: '수레 바퀴', handle: '수레 손잡이' };

const BLOCK_BASE_ID = 38;
const ITEM_BASE_ID = 98;
export const cartBlockId = (wood: number, part: number): number => BLOCK_BASE_ID + wood * 3 + part;
export const cartItemId = (wood: number, part: number): number => ITEM_BASE_ID + wood * 3 + part;

/** 색을 배율만큼 밝게/어둡게 (sRGB 단순 곱) */
export function shade(hex: number, f: number): number {
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((hex >> s) & 255) * f)));
  return (c(16) << 16) | (c(8) << 8) | c(0);
}

/** 블록 id → 수레 부품 종류 (0 상자, 1 바퀴, 2 손잡이), 수레 블록이 아니면 -1 */
export const CART_PART_OF = new Int8Array(256).fill(-1);
/** 블록 id → 나무 번호, 수레 블록이 아니면 -1 */
export const CART_WOOD_OF = new Int8Array(256).fill(-1);
WOODS.forEach((_, w) => {
  for (let p = 0; p < 3; p++) {
    CART_PART_OF[cartBlockId(w, p)] = p;
    CART_WOOD_OF[cartBlockId(w, p)] = w;
  }
});
