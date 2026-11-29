/**
 * 아이템 분류 (가방 화면의 분류 칩과 정렬). 아이템마다 분류가 하나다.
 * 도구, 음식, 가방은 아이템 종류(kind, food, fluidCap)로 정하고, 나머지는 아래 목록으로 나눈다. 목록에 없으면 재료다.
 */
import { ITEMS } from './itemRegistry';
import { baseOf } from './batch';
import { Item } from './content/itemIds';
import { ITEMS_PER_WOOD, WOODS, cartItemId } from '../world/woods';

export type ItemCat = 'tool' | 'food' | 'material' | 'block' | 'device' | 'ship' | 'cart' | 'bag' | 'misc';

/** 분류 이름과 가방 화면에서 보이는 순서 */
export const ITEM_CATS: { id: ItemCat; name: string; chip: string }[] = [
  { id: 'tool', name: '도구와 무기', chip: '도구·무기' },
  { id: 'food', name: '음식과 물', chip: '음식·물' },
  { id: 'material', name: '재료', chip: '재료' },
  { id: 'block', name: '건축 블록', chip: '건축 블록' },
  { id: 'device', name: '장치와 시설', chip: '장치' },
  { id: 'ship', name: '배 부품', chip: '배 부품' },
  { id: 'cart', name: '수레와 경사', chip: '수레·경사' },
  { id: 'bag', name: '가방', chip: '가방' },
  { id: 'misc', name: '탄약과 기타', chip: '기타' },
];

const DEVICE = new Set<number>([Item.Stove, Item.WaterBarrel, Item.RainCatcher, Item.Distiller, Item.Cannon, Item.Lamp, Item.Forge]);
const SHIP = new Set<number>([Item.Helm, Item.Rudder, Item.Vane, Item.Keel, Item.Anchor, Item.Oar]);
const MISC = new Set<number>([Item.Coin, Item.TreasureMap, Item.Bullet, Item.Gunpowder, Item.Cannonball, Item.Arrow, Item.PirateMark, Item.Pearl]);
/** 수레 상자, 바퀴, 손잡이, 경사 블록 (나무 종류별 전부) */
const CART_ITEMS = new Set<number>();
for (let w = 0; w < WOODS.length; w++) for (let p = 0; p < ITEMS_PER_WOOD; p++) CART_ITEMS.add(cartItemId(w, p));

export function itemCategory(key: number): ItemCat {
  const id = baseOf(key);
  const d = ITEMS[id];
  if (!d) return 'material';
  if (d.kind === 'container') return 'bag';
  if (d.kind === 'tool' || d.weapon) return 'tool';
  if (d.food || d.fluidCap) return 'food';
  if (CART_ITEMS.has(id)) return 'cart';
  if (DEVICE.has(id)) return 'device';
  if (SHIP.has(id)) return 'ship';
  if (MISC.has(id)) return 'misc';
  if (d.block !== undefined && id !== Item.Cloth) return 'block'; // 흙, 모래, 돌, 자갈, 통나무와 판자류, 잎, 대나무 줄기. 돛천은 돛이 되지만 재료로 본다
  return 'material';
}
