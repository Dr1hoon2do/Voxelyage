/** NPC 종류 정의. 새 종류는 defineNpcKind 로 더한다. */
import { defineNpcKind } from '../../npc/kinds';
import { Item } from './itemIds';

defineNpcKind({
  id: 'merchant',
  title: '항구 상인',
  look: { skin: 0xd9a37a, shirt: 0x3d6a8a, pants: 0x4a3b2a, hat: 0xc9a23a },
  merchant: {
    hires: true,
    sellMarkup: 1.3,
    buyRate: 0.55,
    wares: [
      { item: Item.Plank, max: 40, restock: 8 },
      { item: Item.Log, max: 20, restock: 4 },
      { item: Item.Cloth, max: 16, restock: 3 },
      { item: Item.Stone, max: 30, restock: 6 },
      { item: Item.Lamp, max: 6, restock: 1 },
      { item: Item.Oar, max: 4, restock: 1 },
      { item: Item.Rudder, max: 3, restock: 1 },
      { item: Item.Anchor, max: 2, restock: 1 },
      { item: Item.Stove, max: 2, restock: 1 },
      { item: Item.Axe, max: 2, restock: 1 },
      { item: Item.Shovel, max: 2, restock: 1 },
      { item: Item.Pickaxe, max: 2, restock: 1 },
      { item: Item.FishingRod, max: 3, restock: 1 },
      { item: Item.Salt, max: 20, restock: 5 },
      { item: Item.Fruit, max: 12, restock: 6 },
      { item: Item.DriedFruit, max: 10, restock: 3 },
      { item: Item.SmokedFish, max: 10, restock: 3 },
      { item: Item.SaltedFish, max: 8, restock: 2 },
      { item: Item.Cutlass, max: 3, restock: 1 },
      { item: Item.Pistol, max: 2, restock: 1 },
      { item: Item.Bullet, max: 60, restock: 20 },
      { item: Item.Gunpowder, max: 30, restock: 8 },
      { item: Item.Cannonball, max: 12, restock: 3 },
      { item: Item.Cannon, max: 2, restock: 1 },
      { item: Item.Barrel, max: 3, restock: 1 },
      // 도구 부품 (임시: 월드에서 주울 수 있게 되면 상점에서 뺀다)
      { item: Item.Knife, max: 3, restock: 1 },
      { item: Item.Flint, max: 30, restock: 8 },
      { item: Item.Branch, max: 30, restock: 8 },
      { item: Item.GrassRope, max: 30, restock: 8 },
    ],
  },
});
