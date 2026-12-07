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

/** 마을 NPC: 길드 접수원은 몬스터 재료를 사 주고 길드 의뢰를 내놓는다. 대장장이는 쇠붙이, 가게는 살림살이 */
const MONSTER_MATERIALS = [
  Item.SlimeGel, Item.GoblinTooth, Item.SpiderFang, Item.WolfFang, Item.MagmaShard, Item.SoulDust,
  Item.RoyalGel, Item.QueenFang, Item.FrostFang, Item.EmberCore, Item.WraithEssence,
];

defineNpcKind({
  id: 'guildmaster',
  title: '길드 접수원',
  faction: 'guild',
  look: { skin: 0xd9a37a, shirt: 0x7a2f3a, pants: 0x2f2f3a, hat: 0xd9b24a, style: 'guild' },
  merchant: {
    sellMarkup: 1.2,
    buyRate: 1,
    buys: MONSTER_MATERIALS,
    wares: [
      { item: Item.Arrow, max: 60, restock: 20 },
      { item: Item.Bullet, max: 40, restock: 10 },
      { item: Item.Bow, max: 2, restock: 1 },
      { item: Item.Knife, max: 3, restock: 1 },
      { item: Item.Spear, max: 3, restock: 1 },
      { item: Item.CookedFish, max: 12, restock: 4 },
      { item: Item.DriedFruit, max: 12, restock: 4 },
    ],
  },
});

defineNpcKind({
  id: 'blacksmith',
  title: '대장장이',
  look: { skin: 0xc9906a, shirt: 0x4a3a30, pants: 0x2a2a2a, hat: 0x555555, style: 'smith' },
  merchant: {
    sellMarkup: 1.25,
    buyRate: 0.6,
    buys: [Item.CopperOre, Item.CopperIngot, Item.IronOre, Item.IronIngot, Item.Sulfur, Item.Flint],
    wares: [
      { item: Item.CopperIngot, max: 20, restock: 4 },
      { item: Item.IronIngot, max: 12, restock: 2 },
      { item: Item.Axe, max: 2, restock: 1 },
      { item: Item.Pickaxe, max: 2, restock: 1 },
      { item: Item.Shovel, max: 2, restock: 1 },
      { item: Item.Cutlass, max: 2, restock: 1 },
      { item: Item.Anchor, max: 1, restock: 1 },
    ],
  },
});

defineNpcKind({
  id: 'shopkeeper',
  title: '잡화상',
  look: { skin: 0xd9a37a, shirt: 0x3d8a5a, pants: 0x4a3b2a, hat: 0xc9a23a, style: 'merchant' },
  merchant: {
    sellMarkup: 1.15,
    buyRate: 0.55,
    wares: [
      { item: Item.Plank, max: 40, restock: 8 },
      { item: Item.Stone, max: 40, restock: 8 },
      { item: Item.Cloth, max: 16, restock: 3 },
      { item: Item.Lamp, max: 6, restock: 1 },
      { item: Item.Backpack, max: 2, restock: 1 },
      { item: Item.FishingRod, max: 3, restock: 1 },
      { item: Item.Fruit, max: 16, restock: 6 },
      { item: Item.DriedFruit, max: 12, restock: 4 },
      { item: Item.CookedFish, max: 12, restock: 4 },
      { item: Item.Salt, max: 20, restock: 5 },
      { item: Item.Barrel, max: 3, restock: 1 },
    ],
  },
});

defineNpcKind({
  id: 'villager',
  title: '마을 사람',
  look: { skin: 0xd9a37a, shirt: 0x8a6a4a, pants: 0x4a3b2a, style: 'villager' },
});
