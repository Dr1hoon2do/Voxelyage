import { describe, expect, it } from 'vitest';
import { Item } from '../src/shared/gameplay/items';
import { itemByKey, itemKey } from '../src/shared/gameplay/itemKeys';
import { itemCategory, itemSubs } from '../src/shared/gameplay/itemCategories';
import { cartItemId } from '../src/shared/world/woods';
import { ITEMS } from '../src/shared/gameplay/items';
import { matcher, resolveItems } from '../src/shared/gameplay/itemSearch';

const find = (q: string): number[] => {
  const m = matcher(q);
  return Object.keys(ITEMS).map(Number).filter((i) => ITEMS[i] && m(i));
};

describe('아이템 영어 id', () => {
  it('Item 이름에서 snake_case 로 만들고, 수레 부품은 나무와 부품 key 를 쓴다', () => {
    expect(itemKey(Item.GrassRope)).toBe('grass_rope');
    expect(itemKey(Item.PinePlank)).toBe('pine_plank');
    expect(itemKey(cartItemId(0, 0))).toBe('palm_box');
    expect(itemKey(cartItemId(2, 4))).toBe('oak_big_wheel');
    expect(itemByKey('palm_box')).toBe(cartItemId(0, 0));
    expect(itemByKey('nope')).toBeUndefined();
  });

  it('모든 아이템의 영어 id 는 서로 다르다', () => {
    const ids = Object.keys(ITEMS).map(Number).filter((i) => ITEMS[i]).map(itemKey);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.some((k) => k.startsWith('item_'))).toBe(false);
  });
});

describe('아이템 검색', () => {
  it('글자는 영어 id 와 이름에서 찾는다', () => {
    expect(find('grass_rope')).toContain(Item.GrassRope);
    expect(find('로프')).toContain(Item.GrassRope);
    expect(find('로프')).toContain(Item.NettleRope);
    expect(find('GRASS')).toContain(Item.GrassRope);
  });

  it('id: 는 딱 그 아이템, 숫자와 이름도 된다', () => {
    expect(find('id:grass_rope')).toEqual([Item.GrassRope]);
    expect(find(`id:${Item.Stone}`)).toEqual([Item.Stone]);
    expect(find('id:돌')).toEqual([Item.Stone]);
    expect(resolveItems('pine_plank')).toEqual([Item.PinePlank]);
  });

  it('ingredient: 는 재료, use: 는 그 재료로 만드는 것', () => {
    const ing = find('ingredient:stove');
    expect(ing).toContain(Item.Stone);
    expect(ing).toContain(Item.Plank);
    expect(find('use:grass_rope')).toContain(Item.Backpack);
    expect(find('use:grass_rope')).not.toContain(Item.Stove);
    expect(find('use:flint')).toContain(Item.Axe); // 부품은 도구를 조립하는 재료
    expect(find('ingredient:axe')).toContain(Item.Flint);
    expect(find('use:arrow')).toContain(Item.Bow); // 탄약
  });

  it('태그와 조건 합치기', () => {
    expect(find('part:head')).toContain(Item.Flint);
    expect(find('part:head')).not.toContain(Item.Stone);
    expect(find('tool:axe')).toContain(Item.Axe);
    expect(find('tag:food')).toContain(Item.Fruit);
    expect(find('tag:weapon')).toContain(Item.Cutlass);
    expect(find('station:forge')).toContain(Item.IronIngot);
    expect(find('tag:part rope')).toContain(Item.GrassRope);
    expect(find('tag:part rope')).not.toContain(Item.Flint);
  });
});

describe('수레 부품 분류', () => {
  it('상자는 기능 블록, 경사 블록은 건축 블록, 바퀴와 손잡이는 구조물 블록', () => {
    expect(itemSubs(cartItemId(1, 0))).toEqual(['func']);
    expect(itemSubs(cartItemId(1, 5))).toEqual(['build']);
    expect(itemCategory(cartItemId(1, 1))).toBe('struct');
    expect(itemCategory(cartItemId(1, 2))).toBe('struct');
    expect(itemCategory(cartItemId(1, 3))).toBe('struct');
    expect(itemCategory(cartItemId(1, 4))).toBe('struct');
  });
});
