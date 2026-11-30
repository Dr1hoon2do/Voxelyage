/**
 * 아이템 분류 (가방 화면의 분류 칩과 정렬).
 *  큰 분류는 아이템마다 하나, 작은 분류는 여러 개를 가질 수 있다 (기준은 엄격하게: 실제로 두 쓰임이 모두 있는 것만).
 *   도구: 전투 / 도구 / 유용한 것
 *   블록: 건축 블록 / 기능 블록 / 구조물 블록
 *   재료·소모품: 일반 자원 / 전투 소모품 / 식량
 * 작은 분류의 첫 번째가 대표 분류다 (정렬과 묶음 제목에 쓴다).
 */
import { ITEMS } from './itemRegistry';
import { baseOf } from './batch';
import { Item } from './content/itemIds';
import { ITEMS_PER_WOOD, WOODS, cartItemId } from '../world/woods';

/** 수레 아이템 부품 번호 (world/woods.ts): 상자는 보관함이라 기능 블록, 경사 블록은 수레 없이도 쓰는 길이라 건축 블록 */
const CART_BOX = 0;
const CART_RAMP = 5;

export type ItemBig = 'tool' | 'block' | 'material';
export type ItemSub = 'combat' | 'tool' | 'useful' | 'build' | 'func' | 'struct' | 'res' | 'ammo' | 'food';

export interface BigDef {
  id: ItemBig;
  name: string;
  subs: { id: ItemSub; name: string }[];
}

/** 큰 분류와 그 안의 작은 분류 (화면에 보이는 순서) */
export const ITEM_BIGS: BigDef[] = [
  { id: 'tool', name: '도구', subs: [{ id: 'combat', name: '전투' }, { id: 'tool', name: '도구' }, { id: 'useful', name: '유용한 것' }] },
  { id: 'block', name: '블록', subs: [{ id: 'build', name: '건축 블록' }, { id: 'func', name: '기능 블록' }, { id: 'struct', name: '구조물 블록' }] },
  { id: 'material', name: '재료·소모품', subs: [{ id: 'res', name: '일반 자원' }, { id: 'ammo', name: '전투 소모품' }, { id: 'food', name: '식량' }] },
];

/** 작은 분류 전체 (큰 분류 순서대로) */
export const ITEM_SUBS = ITEM_BIGS.flatMap((b) => b.subs.map((s) => ({ ...s, big: b.id })));
export const SUB_NAME = Object.fromEntries(ITEM_SUBS.map((s) => [s.id, s.name])) as Record<ItemSub, string>;
export const BIG_OF = Object.fromEntries(ITEM_SUBS.map((s) => [s.id, s.big])) as Record<ItemSub, ItemBig>;

/** 기능 블록: 놓고 쓰는 시설 */
const FUNC = new Set<number>([Item.Stove, Item.WaterBarrel, Item.RainCatcher, Item.Distiller, Item.Cannon, Item.Lamp, Item.Forge]);
/** 구조물 블록: 배와 수레에서만 쓰이는 부품 (배 부품, 수레 바퀴와 손잡이) */
const SHIP = new Set<number>([Item.Helm, Item.Rudder, Item.Vane, Item.Keel, Item.Anchor, Item.Oar]);
/** 바로 쓰는 전투 소모품 */
const AMMO = new Set<number>([Item.Bullet, Item.Gunpowder, Item.Cannonball, Item.Arrow]);
/** 칼은 사냥과 채집 도구이면서 무기다 */
const BOTH = new Set<number>([Item.Knife]);
/** 수레 부품 아이템 (나무 종류별 전부): 상자, 바퀴, 손잡이, 경사 블록 */
const CART_ITEMS = new Set<number>();
const CART_BOXES = new Set<number>();
const CART_RAMPS = new Set<number>();
for (let w = 0; w < WOODS.length; w++) {
  for (let p = 0; p < ITEMS_PER_WOOD; p++) CART_ITEMS.add(cartItemId(w, p));
  CART_BOXES.add(cartItemId(w, CART_BOX));
  CART_RAMPS.add(cartItemId(w, CART_RAMP));
}

/** 아이템의 작은 분류들 (첫 번째가 대표) */
export function itemSubs(key: number): ItemSub[] {
  const id = baseOf(key);
  const d = ITEMS[id];
  if (!d) return ['res'];
  if (d.kind === 'container' || d.fluidCap) return ['useful']; // 가방, 물통
  if (d.kind === 'tool' || d.weapon) {
    if (BOTH.has(id)) return ['tool', 'combat'];
    if (d.weapon || id === Item.Spear) return ['combat'];
    return ['tool'];
  }
  if (d.food) return ['food'];
  if (AMMO.has(id)) return ['ammo'];
  if (FUNC.has(id) || CART_BOXES.has(id)) return ['func'];
  if (CART_RAMPS.has(id)) return ['build'];
  if (SHIP.has(id) || CART_ITEMS.has(id)) return ['struct'];
  if (d.block !== undefined && id !== Item.Cloth) return ['build']; // 흙, 모래, 돌, 자갈, 통나무와 판자류, 잎, 대나무 줄기. 돛천은 돛이 되지만 재료로 본다
  return ['res'];
}

/** 대표 작은 분류 */
export function itemCategory(key: number): ItemSub {
  return itemSubs(key)[0];
}

/** 큰 분류 (아이템마다 하나) */
export function itemBig(key: number): ItemBig {
  return BIG_OF[itemCategory(key)];
}
