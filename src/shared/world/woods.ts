/**
 * 목재 종류 표. 수레 같은 '나무로 만드는 물건'의 종류별 변형은 이 표만 보고 자동으로 만들어진다.
 *
 * 새 나무를 늘리는 법:
 *   1. gameplay/content/itemIds.ts 에 그 나무의 판자 아이템을 만든다 (예: BirchPlank).
 *   2. 아래 WOODS 끝에 한 줄을 더한다. (key, 이름, 판자 아이템, 색, 무게 배율, 튼튼함 배율)
 * 그러면 수레 상자, 바퀴, 손잡이의 블록, 아이템, 모델, 레시피, 내구도가 모두 생긴다.
 *
 * 번호 규칙 (저장에 들어가므로 순서를 바꾸지 않는다, 새 나무는 끝에만 붙인다):
 *   블록 id = 38 + 나무 번호 * 21 + 나무 안의 번호 (BLOCK_PARTS 표),  아이템 id = 98 + 나무 번호 * 6 + 부품 번호
 *   0번(야자수)이 처음 만든 38~46, 98~100 은 그대로다. 블록 id 는 255 가 한계라 나무는 10종쯤까지 늘릴 수 있다.
 */
import { Item } from '../gameplay/content/itemIds';

export interface WoodDef {
  key: string;
  name: string;
  /** 이 나무의 판자 아이템 (제작 재료) */
  plank: number;
  /** 판자를 켜는 원목 아이템 (대나무는 대나무 줄기) */
  log: number;
  /** 대표 색 (수레 상자 판자색). 어두운 판, 테두리, 축 색은 여기서 계산한다 */
  color: number;
  /** 질량 배율 (야자수 1) */
  weight: number;
  /** 튼튼함 배율 (야자수 1): 블록 체력과 구조 강도에 곱한다 */
  sturdy: number;
}

export const WOODS: readonly WoodDef[] = [
  { key: 'palm', name: '야자수', plank: Item.Plank, log: Item.Log, color: 0xa07a48, weight: 1, sturdy: 0.8 },
  { key: 'pine', name: '소나무', plank: Item.PinePlank, log: Item.PineLog, color: 0xd2a86a, weight: 0.8, sturdy: 1 },
  { key: 'oak', name: '참나무', plank: Item.OakPlank, log: Item.OakLog, color: 0x9a6b3a, weight: 1.4, sturdy: 1.3 },
  { key: 'bamboo', name: '대나무', plank: Item.BambooPlank, log: Item.Bamboo, color: 0xd8c47a, weight: 0.7, sturdy: 0.7 },
];

/** 부품 종류 (블록 쪽) */
export type PartKind = 'box' | 'wheel' | 'handle' | 'ramp';

/** 바퀴 크기별 모양: R 반지름, a 차축이 칸 바닥에서 올라온 높이 (R - a 만큼 칸 아래로 튀어나와 상자를 땅에서 띄운다) */
export const WHEEL_SPEC = [
  { name: '작은 바퀴', R: 0.3, a: 0.2 },
  { name: '바퀴', R: 0.5, a: 0.35 },
  { name: '큰 바퀴', R: 0.9, a: 0.5 },
] as const;
/** 바퀴 판이 붙는 쪽 끝으로 얼마나 치우치나 (칸 중심에서, m) */
export const WHEEL_SIDE = 0.4;

/**
 * 나무마다 블록 21개 (번호는 나무 안의 순서). 방향 f: 0 북, 1 동, 2 남, 3 서 (바퀴·손잡이는 붙인 면의 바깥, 경사는 높아지는 쪽).
 *   0 상자 / 1 바퀴(중, 북) / 2 손잡이(북) / 3~5 바퀴(중, 동남서) / 6~8 손잡이(동남서)
 *   9~12 작은 바퀴(북동남서) / 13~16 큰 바퀴(북동남서) / 17~20 경사 블록(북동남서)
 * 아이템은 나무마다 6개: 0 상자, 1 바퀴(중), 2 손잡이, 3 작은 바퀴, 4 큰 바퀴, 5 경사 블록
 */
export interface PartIndex {
  kind: PartKind;
  /** 이 부품의 아이템 번호 (나무 안) */
  item: number;
  /** 방향 (상자는 0) */
  f: number;
  /** 바퀴 크기 0 작 / 1 중 / 2 대 */
  size: number;
}
export const BLOCK_PARTS: readonly PartIndex[] = [
  { kind: 'box', item: 0, f: 0, size: 0 },
  { kind: 'wheel', item: 1, f: 0, size: 1 },
  { kind: 'handle', item: 2, f: 0, size: 0 },
  ...[1, 2, 3].map((f): PartIndex => ({ kind: 'wheel', item: 1, f, size: 1 })),
  ...[1, 2, 3].map((f): PartIndex => ({ kind: 'handle', item: 2, f, size: 0 })),
  ...[0, 1, 2, 3].map((f): PartIndex => ({ kind: 'wheel', item: 3, f, size: 0 })),
  ...[0, 1, 2, 3].map((f): PartIndex => ({ kind: 'wheel', item: 4, f, size: 2 })),
  ...[0, 1, 2, 3].map((f): PartIndex => ({ kind: 'ramp', item: 5, f, size: 0 })),
];
export const BLOCKS_PER_WOOD = BLOCK_PARTS.length; // 21
export const ITEMS_PER_WOOD = 6;
export const ITEM_PART_KIND: readonly PartKind[] = ['box', 'wheel', 'handle', 'wheel', 'wheel', 'ramp'];
export const ITEM_PART_NAME: readonly string[] = ['상자', '바퀴', '손잡이', '작은 바퀴', '큰 바퀴', '경사 블록'];

const BLOCK_BASE_ID = 38;
const ITEM_BASE_ID = 98;
export const cartBlockId = (wood: number, index: number): number => BLOCK_BASE_ID + wood * BLOCKS_PER_WOOD + index;
export const cartItemId = (wood: number, itemPart: number): number => ITEM_BASE_ID + wood * ITEMS_PER_WOOD + itemPart;

const indexOf = (kind: PartKind, f: number, size: number): number => BLOCK_PARTS.findIndex((p) => p.kind === kind && p.f === f && (kind !== 'wheel' || p.size === size));
/** f 방향을 향한 바퀴 (size 0 작, 1 중, 2 대) */
export const wheelBlockId = (wood: number, f: number, size = 1): number => cartBlockId(wood, indexOf('wheel', f, size));
export const handleBlockId = (wood: number, f: number): number => cartBlockId(wood, indexOf('handle', f, 0));
export const rampBlockId = (wood: number, f: number): number => cartBlockId(wood, indexOf('ramp', f, 0));

/** 색을 배율만큼 밝게/어둡게 (sRGB 단순 곱) */
export function shade(hex: number, f: number): number {
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((hex >> s) & 255) * f)));
  return (c(16) << 16) | (c(8) << 8) | c(0);
}

/** 블록 id → 부품 정보 (이 표의 블록이 아니면 undefined) */
export const PART_OF: (PartIndex | undefined)[] = new Array(256).fill(undefined);
/** 블록 id → 나무 번호, 이 표의 블록이 아니면 -1 */
export const CART_WOOD_OF = new Int8Array(256).fill(-1);
WOODS.forEach((_, w) => {
  BLOCK_PARTS.forEach((part, i) => {
    PART_OF[cartBlockId(w, i)] = part;
    CART_WOOD_OF[cartBlockId(w, i)] = w;
  });
});
