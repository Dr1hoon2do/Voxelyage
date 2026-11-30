/**
 * 아이템의 영어 id (검색과 사전에서 쓴다). 숫자 id 는 저장에 들어가고, 영어 id 는 코드의 Item 이름과 나무표에서 자동으로 만든다:
 *  Item.GrassRope -> grass_rope,  수레 부품은 나무 key 와 부품 key (palm_box, pine_big_wheel).
 * 아이템을 더하면 id 도 따로 적지 않아도 생긴다.
 */
import { ITEMS } from './itemRegistry';
import { Item } from './content/itemIds';
import { ITEMS_PER_WOOD, ITEM_PART_KEY, WOODS, cartItemId } from '../world/woods';

const snake = (s: string): string => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

let byId: Map<number, string> | null = null;
let byKey: Map<string, number> | null = null;

function build(): void {
  byId = new Map();
  byKey = new Map();
  const put = (id: number, key: string) => {
    byId!.set(id, key);
    byKey!.set(key, id);
  };
  for (const [name, id] of Object.entries(Item)) put(id as number, snake(name));
  WOODS.forEach((wd, w) => {
    for (let p = 0; p < ITEMS_PER_WOOD; p++) put(cartItemId(w, p), `${wd.key}_${ITEM_PART_KEY[p]}`);
  });
}

/** 아이템의 영어 id */
export function itemKey(id: number): string {
  if (!byId) build();
  return byId!.get(id) ?? `item_${id}`;
}

/** 영어 id 로 아이템 찾기 (없으면 undefined) */
export function itemByKey(key: string): number | undefined {
  if (!byKey) build();
  const id = byKey!.get(key);
  return id !== undefined && ITEMS[id] ? id : undefined;
}
