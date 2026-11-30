/** NPC 종류 정의. 새 종류는 defineNpcKind 로 더한다. */
import { defineNpcKind } from '../../npc/kinds';
import { Item } from './itemIds';

defineNpcKind({
  id: 'merchant',
  title: '항구 상인',
  look: { skin: 0xd9a37a, shirt: 0x3d6a8a, pants: 0x4a3b2a, hat: 0xc9a23a, style: 'merchant' },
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
    ],
  },
});

/** 해군 장교: 해군 배 갑판에서 군수품을 팔고 해적 표식을 사들인다 */
defineNpcKind({
  id: 'navy_officer',
  title: '해군 장교',
  look: { skin: 0xd9a37a, shirt: 0x2f5fb0, pants: 0xe8e8ee, hat: 0xf2f2f6, style: 'navy' },
  merchant: {
    sellMarkup: 1,
    buyRate: 1,
    buys: [Item.PirateMark],
    wares: [
      { item: Item.Gunpowder, max: 30, restock: 8 },
      { item: Item.Cannonball, max: 12, restock: 3 },
      { item: Item.Bullet, max: 60, restock: 20 },
      { item: Item.Arrow, max: 60, restock: 20 },
      { item: Item.Cutlass, max: 3, restock: 1 },
      { item: Item.Pistol, max: 2, restock: 1 },
      { item: Item.Bow, max: 3, restock: 1 },
      { item: Item.Plank, max: 20, restock: 5 },
      { item: Item.Cloth, max: 10, restock: 2 },
      { item: Item.Anchor, max: 1, restock: 1 },
      { item: Item.Cannon, max: 1, restock: 1 },
    ],
  },
});
