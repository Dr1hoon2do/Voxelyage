import { describe, expect, it } from 'vitest';
import { ITEMS } from '../src/shared/gameplay/items';
import { hasItemSprite } from '../src/shared/gameplay/content/icons';
import { itemIcon } from '../src/shared/gameplay/itemIcons';
import { ICON } from '../src/shared/gameplay/pixelArt';
import { Item } from '../src/shared/gameplay/content/itemIds';

const opaque = (id: number, opts?: Parameters<typeof itemIcon>[1]): number => {
  const d = itemIcon(id, opts).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
  return n;
};

describe('아이템 아이콘 (16x16)', () => {
  it('모든 아이템에 알아볼 만한 아이콘이 있다', () => {
    for (const k of Object.keys(ITEMS)) {
      const d = (ITEMS as Record<string, { id: number; name: string }>)[k];
      if (!d) continue;
      expect(itemIcon(d.id).data.length, d.name).toBe(ICON * ICON * 4);
      expect(opaque(d.id), d.name).toBeGreaterThan(14);
    }
  });

  it('블록이 아닌 아이템은 손으로 그린 도트가 있고, 블록 아이템은 블록 모양이다', () => {
    for (const id of [Item.Axe, Item.Cutlass, Item.Pistol, Item.Fruit, Item.Coin, Item.IronIngot, Item.Pearl, Item.Bow, Item.Arrow, Item.Backpack]) expect(hasItemSprite(id), String(id)).toBe(true);
    for (const id of [Item.Stone, Item.Plank, Item.Log, Item.Forge]) expect(hasItemSprite(id), String(id)).toBe(false);
    expect(opaque(Item.Stone)).toBeGreaterThan(100); // 육각형 블록 모양
  });

  it('도구 아이콘은 부품 색에 따라 달라진다', () => {
    const a = Array.from(itemIcon(Item.Axe, { head: 0x4a4a54, handle: 0x8a6a3a }).data);
    const b = Array.from(itemIcon(Item.Axe, { head: 0xd08a4c, handle: 0x8a6a3a }).data);
    expect(a).not.toEqual(b);
  });

  it('같은 아이템의 아이콘은 한 번만 만들어 나눠 쓴다', () => {
    expect(itemIcon(Item.Axe)).toBe(itemIcon(Item.Axe));
  });
});
