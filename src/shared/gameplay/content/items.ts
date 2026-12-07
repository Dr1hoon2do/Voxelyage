/** 아이템 정의 데이터 (질량 kg, 종류, 색, 놓을 블록, 도구 등급, 가방 용량) */
import { Block } from '../../world/blocks';
import { defineItem } from '../itemRegistry';
import { ITEM_PART_NAME, WOODS, cartBlockId, cartItemId, shade } from '../../world/woods';
import { Item } from './itemIds';

defineItem({ id: Item.Dirt, name: '흙', mass: 18, kind: 'material', hex: 0x8b5a2b, block: Block.Dirt, perBlock: 2, value: 1 });
defineItem({ id: Item.Sand, name: '모래', mass: 20, kind: 'material', hex: 0xe0d08a, block: Block.Sand, perBlock: 2, value: 1 });
defineItem({ id: Item.Stone, name: '돌', mass: 15, kind: 'material', hex: 0x7d7d80, block: Block.Stone, perBlock: 2, value: 2 });
defineItem({ id: Item.Plank, name: '판자', mass: 18, kind: 'material', hex: 0xb8854a, block: Block.Planks, perBlock: 1, value: 4 });
defineItem({ id: Item.Log, name: '통나무', mass: 40, kind: 'material', hex: 0x6b4a2a, block: Block.Log, perBlock: 1, value: 8 });
defineItem({ id: Item.Leaves, name: '야자 잎', mass: 2, kind: 'material', hex: 0x3f8a2e, block: Block.Leaves, perBlock: 1, value: 1 });
defineItem({ id: Item.PineLeaf, name: '솔잎', mass: 2, kind: 'material', hex: 0x2f6b3a, block: Block.PineLeaves, perBlock: 1, value: 1 });
defineItem({ id: Item.OakLeaf, name: '참나무 잎', mass: 2, kind: 'material', hex: 0x6a8f2a, block: Block.OakLeaves, perBlock: 1, value: 1 });
defineItem({ id: Item.PalmSapling, name: '야자 묘목', mass: 0.5, kind: 'material', hex: 0x4a9a34, block: Block.PalmSapling, perBlock: 1, value: 2 });
defineItem({ id: Item.PineSapling, name: '소나무 묘목', mass: 0.5, kind: 'material', hex: 0x2f6b3a, block: Block.PineSapling, perBlock: 1, value: 2 });
defineItem({ id: Item.OakSapling, name: '참나무 묘목', mass: 0.5, kind: 'material', hex: 0x6a8f2a, block: Block.OakSapling, perBlock: 1, value: 2 });
defineItem({ id: Item.Cloth, name: '돛천', mass: 3, kind: 'material', hex: 0xece4cf, block: Block.Sail, perBlock: 1, value: 6 });
defineItem({ id: Item.Helm, name: '조타륜', mass: 13, kind: 'material', hex: 0x8a5a2e, block: Block.Helm, perBlock: 1, value: 30 });
defineItem({ id: Item.Rudder, name: '방향타', mass: 14, kind: 'material', hex: 0x6a4a2c, block: Block.Rudder, perBlock: 1, value: 25 });
defineItem({ id: Item.Vane, name: '풍향계', mass: 1.5, kind: 'material', hex: 0xd9534f, block: Block.Vane, perBlock: 1, value: 10 });
defineItem({ id: Item.Keel, name: '용골재', mass: 45, kind: 'material', hex: 0x3b2a18, block: Block.Keel, perBlock: 1, value: 40 });
defineItem({ id: Item.Anchor, name: '닻', mass: 80, kind: 'material', hex: 0x4a5560, block: Block.Anchor, perBlock: 1, value: 70 });
defineItem({ id: Item.Oar, name: '노', mass: 6, kind: 'material', hex: 0xb8854a, block: Block.Oar, perBlock: 1, value: 12 });
defineItem({ id: Item.Lamp, name: '등불', mass: 3, kind: 'material', hex: 0xffd36a, block: Block.Lamp, perBlock: 1, value: 12 });
defineItem({ id: Item.Shovel, name: '삽', mass: 3, kind: 'tool', hex: 0x9aa7b0, tool: 'shovel', quality: 1, value: 20, instance: true });
defineItem({ id: Item.Axe, name: '도끼', mass: 2.5, kind: 'tool', hex: 0xb86b3a, tool: 'axe', quality: 1, value: 22, instance: true });
defineItem({ id: Item.Pickaxe, name: '곡괭이', mass: 4, kind: 'tool', hex: 0x6f7c86, tool: 'pick', quality: 1, value: 26, instance: true });
defineItem({ id: Item.Backpack, name: '배낭', mass: 1.5, kind: 'container', hex: 0x4d6b4a, capacity: 50, carryBonus: 8, reduction: 0.45, value: 40 });


defineItem({ id: Item.Stove, name: '화덕', mass: 20, kind: 'material', hex: 0x5b4a44, block: Block.Stove, perBlock: 1, value: 35 });
defineItem({ id: Item.FishingRod, name: '낚싯대', mass: 1, kind: 'tool', hex: 0x8a6a3a, tool: 'rod', quality: 1, value: 25, instance: true });

/**
 * 음식. shelfLife 는 게임 일수(하루 = 현실 20분), 월드 시계 기준으로 상한다. 상하면 '썩은 음식'이 된다.
 * 가공할수록 오래 간다: 날것 → 구이(3일) → 훈제(14일) → 소금 절임(40일).
 */
defineItem({ id: Item.Rotten, name: '썩은 음식', mass: 0.5, kind: 'material', hex: 0x4a5a2a, food: { nutrition: -0.15 } });
defineItem({ id: Item.Fruit, name: '열매', mass: 0.3, kind: 'material', hex: 0xd9533f, food: { nutrition: 0.12 }, shelfLife: 4, value: 3 });
defineItem({ id: Item.RawFish, name: '생선', mass: 1, kind: 'material', hex: 0x9db4c0, food: { nutrition: 0.1 }, shelfLife: 1.2, value: 5 });
defineItem({ id: Item.CookedFish, name: '구운 생선', mass: 0.8, kind: 'material', hex: 0xd9a066, food: { nutrition: 0.35 }, shelfLife: 3, value: 9 });
defineItem({ id: Item.SmokedFish, name: '훈제 생선', mass: 0.6, kind: 'material', hex: 0xa0693c, food: { nutrition: 0.3 }, shelfLife: 14, value: 14 });
defineItem({ id: Item.SaltedFish, name: '소금 절임 생선', mass: 0.7, kind: 'material', hex: 0xc9c2b0, food: { nutrition: 0.28 }, shelfLife: 40, value: 16 });
defineItem({ id: Item.DriedFruit, name: '말린 열매', mass: 0.15, kind: 'material', hex: 0x8a3a2a, food: { nutrition: 0.15 }, shelfLife: 25, value: 8 });
defineItem({ id: Item.Salt, name: '소금', mass: 0.5, kind: 'material', hex: 0xf2f2f0, value: 4 });
defineItem({ id: Item.Coin, name: '금화', mass: 0.01, kind: 'material', hex: 0xf2c230 });

/* ---------- 무기와 탄약 ---------- */
defineItem({ id: Item.Cutlass, name: '커틀러스', mass: 1.4, kind: 'tool', hex: 0xb9c2cc, tool: 'blade', quality: 1, value: 40, weapon: { kind: 'melee', damage: 22, reach: 2.4, cooldown: 0.55 } });
defineItem({ id: Item.Pistol, name: '부싯돌 권총', mass: 1.1, kind: 'tool', hex: 0x4a4038, tool: 'gun', quality: 1, value: 70, weapon: { kind: 'ranged', damage: 30, reach: 60, cooldown: 1.4, ammo: Item.Bullet, speed: 85, spread: 0.02 } });
/* ---------- 목재 종류와 자원 (질량은 야자수 통나무 40kg, 판자 18kg 기준으로 종류별 무게를 곱했다) ---------- */
defineItem({ id: Item.PineLog, name: '소나무 통나무', mass: 20, kind: 'material', hex: 0x5a4026, block: Block.PineLog, perBlock: 1, value: 9 });
defineItem({ id: Item.OakLog, name: '참나무 통나무', mass: 52, kind: 'material', hex: 0x4f3b22, block: Block.OakLog, perBlock: 1, value: 12 });
defineItem({ id: Item.Bamboo, name: '대나무', mass: 28, kind: 'material', hex: 0x9bbd55, block: Block.Bamboo, perBlock: 1, value: 5 });
defineItem({ id: Item.PinePlank, name: '소나무 판자', mass: 9, kind: 'material', hex: 0xd2a86a, block: Block.PinePlanks, perBlock: 1, value: 5 });
defineItem({ id: Item.OakPlank, name: '참나무 판자', mass: 23.4, kind: 'material', hex: 0x9a6b3a, block: Block.OakPlanks, perBlock: 1, value: 7 });
defineItem({ id: Item.BambooPlank, name: '대나무 판자', mass: 12.6, kind: 'material', hex: 0xd8c47a, block: Block.BambooPlanks, perBlock: 1, value: 3 });
defineItem({ id: Item.Gravel, name: '자갈', mass: 1.2, kind: 'material', hex: 0x8c8c8e, block: Block.Gravel, perBlock: 1, value: 2 });
defineItem({ id: Item.Pyrite, name: '황철석', mass: 0.5, kind: 'material', hex: 0xc8a94a, value: 4 });
defineItem({ id: Item.GrassStalk, name: '풀 줄기', mass: 0.02, kind: 'material', hex: 0x6dbb3a, value: 0 });
defineItem({ id: Item.Nettle, name: '쐐기풀', mass: 0.03, kind: 'material', hex: 0x3f7a3a, value: 0 });

/* ---------- 도구 부품 (머리, 손잡이, 로프) ---------- */
defineItem({ id: Item.Knife, name: '칼', mass: 0.4, kind: 'tool', hex: 0x8c949c, tool: 'blade', quality: 1, value: 18, instance: true });
defineItem({ id: Item.Flint, name: '부싯돌', mass: 0.3, kind: 'material', hex: 0x2b2b30, value: 2 });
defineItem({ id: Item.Branch, name: '나무막대', mass: 0.5, kind: 'material', hex: 0x8a6a3a, value: 1 });
defineItem({ id: Item.NettleRope, name: '쐐기풀 로프', mass: 0.1, kind: 'material', hex: 0x5f8a4a, value: 4 });
defineItem({ id: Item.GrassRope, name: '풀 로프', mass: 0.1, kind: 'material', hex: 0x9bb05a, value: 2 });

defineItem({ id: Item.Bullet, name: '탄환', mass: 0.03, kind: 'material', hex: 0x8a8d92, value: 1 });
defineItem({ id: Item.Gunpowder, name: '화약', mass: 0.3, kind: 'material', hex: 0x2d2d2f, value: 6 });
defineItem({ id: Item.Cannonball, name: '포탄', mass: 4, kind: 'material', hex: 0x1f2125, value: 12 });
defineItem({ id: Item.Cannon, name: '대포', mass: 40, kind: 'material', hex: 0x2a2d33, block: Block.Cannon, perBlock: 1, value: 90 });
defineItem({ id: Item.TreasureMap, name: '보물 지도', mass: 0.1, kind: 'material', hex: 0xd9c08a, value: 40 });
defineItem({ id: Item.Barrel, name: '통', mass: 6, kind: 'container', hex: 0x7a5530, capacity: 70, preserve: 2.5, value: 30 });

/* ---------- 물과 그릇 (6단계) ---------- */
defineItem({ id: Item.Coconut, name: '코코넛', mass: 1, kind: 'material', hex: 0x7a5a3a, food: { nutrition: 0.08, water: 300 }, shelfLife: 12, value: 4 });
defineItem({ id: Item.BambooCanteen, name: '대나무 물통', mass: 0.3, kind: 'material', hex: 0x8fbd4a, instance: true, fluidCap: 250, value: 6 });

/* ---------- 불과 조리 (7단계) ---------- */
defineItem({ id: Item.RawPot, name: '날 토기', mass: 0.8, kind: 'material', hex: 0xb8805a, value: 1 });
defineItem({ id: Item.Pot, name: '토기', mass: 0.7, kind: 'material', hex: 0xa0522d, value: 12 });
defineItem({ id: Item.Charcoal, name: '숯', mass: 0.001, kind: 'material', hex: 0x2a2a2a, unit: 'g', value: 0 });
defineItem({ id: Item.CharcoalPowder, name: '숯가루', mass: 0.001, kind: 'material', hex: 0x1a1a1a, unit: 'g', value: 0 });

/* ---------- 사냥 (8단계) ---------- */
defineItem({ id: Item.RawMeat, name: '날고기', mass: 0.5, kind: 'material', hex: 0xb8434a, food: { nutrition: 0.06 }, shelfLife: 1, value: 6 });
defineItem({ id: Item.CookedMeat, name: '구운 고기', mass: 0.4, kind: 'material', hex: 0x8a4a2a, food: { nutrition: 0.3 }, shelfLife: 3, value: 14 });
defineItem({ id: Item.Hide, name: '가죽', mass: 1, kind: 'material', hex: 0x9a7448, value: 8 });
defineItem({ id: Item.Bone, name: '뼈', mass: 0.3, kind: 'material', hex: 0xe8e2cf, value: 3 });

/* ---------- 접착류 (9단계) ---------- */
defineItem({ id: Item.Resin, name: '송진', mass: 0.001, kind: 'material', hex: 0xe0a53a, unit: 'g', value: 0 });
defineItem({ id: Item.Spear, name: '작살', mass: 1.2, kind: 'tool', hex: 0x9a7a4a, tool: 'blade', quality: 1, value: 20, instance: true });
defineItem({ id: Item.LeatherFlask, name: '가죽 물통', mass: 0.4, kind: 'material', hex: 0x9a7448, instance: true, fluidCap: 500, value: 14 });
defineItem({ id: Item.BoneRod, name: '뼈 막대', mass: 0.4, kind: 'material', hex: 0xe8e2cf, value: 6 });

/* ---------- 물 장치 (9단계) ---------- */
defineItem({ id: Item.WaterBarrel, name: '나무 물통', mass: 12, kind: 'material', hex: 0x8a6035, block: Block.WaterBarrel, perBlock: 1, value: 30 });
defineItem({ id: Item.RainCatcher, name: '빗물받이', mass: 6, kind: 'material', hex: 0x9a7448, block: Block.RainCatcher, perBlock: 1, value: 20 });
defineItem({ id: Item.Distiller, name: '증류기', mass: 18, kind: 'material', hex: 0x7a5a44, block: Block.Distiller, perBlock: 1, value: 60 });
defineItem({ id: Item.CompositeResin, name: '복합수지', mass: 0.001, kind: 'material', hex: 0x6a4a2a, unit: 'g', value: 0 });

/* ---------- 수레: 나무 종류마다 상자, 바퀴, 손잡이 (world/woods.ts 의 표대로) ---------- */
WOODS.forEach((wd, w) => {
  // 아이템 부품 번호: 0 상자, 1 바퀴(중), 2 손잡이, 3 작은 바퀴, 4 큰 바퀴, 5 경사 블록. 블록은 그 부품의 북향(없으면 기본) 블록
  const part = [
    { mass: 10, value: 25, shade: 1, block: 0 },
    { mass: 5, value: 15, shade: 0.7, block: 1 },
    { mass: 3, value: 10, shade: 0.85, block: 2 },
    { mass: 2.5, value: 8, shade: 0.7, block: 9 },
    { mass: 12, value: 40, shade: 0.7, block: 13 },
    { mass: 4, value: 6, shade: 0.95, block: 17 },
  ];
  part.forEach((pt, p) => {
    defineItem({ id: cartItemId(w, p), name: `${wd.name} ${ITEM_PART_NAME[p]}`, mass: pt.mass * wd.weight, kind: 'material', hex: shade(wd.color, pt.shade), block: cartBlockId(w, pt.block), perBlock: 1, value: Math.round(pt.value * (0.8 + 0.2 * wd.sturdy)) });
  });
});

/* ---------- 금속과 바다 바이옴 특산, 활과 화살, 해적 표식 ---------- */
defineItem({ id: Item.CopperOre, name: '구리 광석', mass: 1.5, kind: 'material', hex: 0xb87333, value: 6 });
defineItem({ id: Item.CopperIngot, name: '구리 주괴', mass: 1.2, kind: 'material', hex: 0xd08a4c, value: 16 });
defineItem({ id: Item.IronOre, name: '철광석', mass: 1.5, kind: 'material', hex: 0x8a5a4a, value: 8 });
defineItem({ id: Item.IronIngot, name: '철 주괴', mass: 1.4, kind: 'material', hex: 0x9aa3ac, value: 24 });
defineItem({ id: Item.Sulfur, name: '황', mass: 0.5, kind: 'material', hex: 0xe6d84a, value: 10 });
defineItem({ id: Item.Obsidian, name: '흑요석', mass: 0.8, kind: 'material', hex: 0x1c1a28, value: 12 });
defineItem({ id: Item.Coral, name: '산호', mass: 1, kind: 'material', hex: 0xe8706a, value: 15 });
defineItem({ id: Item.Pearl, name: '진주', mass: 0.02, kind: 'material', hex: 0xf3efe6, value: 60 });
defineItem({ id: Item.Spice, name: '향신료 열매', mass: 0.05, kind: 'material', hex: 0xb0502a, value: 25 });
defineItem({ id: Item.Fur, name: '모피', mass: 0.4, kind: 'material', hex: 0x7a5a3a, value: 14 });
defineItem({ id: Item.Forge, name: '대장간', mass: 25, kind: 'material', hex: 0x4a3f3a, block: Block.Forge, perBlock: 1, value: 40 });
defineItem({ id: Item.CuredMeat, name: '향신료 고기', mass: 0.5, kind: 'material', hex: 0x8a3a24, food: { nutrition: 0.32 }, shelfLife: 40, value: 18 });
defineItem({ id: Item.PirateMark, name: '해적 표식', mass: 0.2, kind: 'material', hex: 0x2b2b30, value: 60 });
defineItem({ id: Item.Bow, name: '활', mass: 0.9, kind: 'tool', hex: 0x8a6a3a, tool: 'gun', quality: 1, value: 28, weapon: { kind: 'ranged', damage: 16, reach: 45, cooldown: 1.1, ammo: Item.Arrow, speed: 55, spread: 0.03 } });
defineItem({ id: Item.Arrow, name: '화살', mass: 0.05, kind: 'material', hex: 0xb8a070, value: 2 });
defineItem({ id: Item.Compass, name: '나침반', mass: 0.2, kind: 'material', hex: 0xb9a36a, value: 30 });

/* ---------- 육지 몬스터 드랍 ---------- */
defineItem({ id: Item.SlimeGel, name: '슬라임 젤', mass: 0.1, kind: 'material', hex: 0x6fd08a, value: 4 });
defineItem({ id: Item.GoblinTooth, name: '도깨비 이빨', mass: 0.05, kind: 'material', hex: 0xe8e0c0, value: 5 });
defineItem({ id: Item.SpiderFang, name: '거미 독니', mass: 0.05, kind: 'material', hex: 0x9a5ac0, value: 9 });
defineItem({ id: Item.WolfFang, name: '늑대 송곳니', mass: 0.05, kind: 'material', hex: 0xdfe6ee, value: 8 });
defineItem({ id: Item.MagmaShard, name: '용암 조각', mass: 0.3, kind: 'material', hex: 0xe8602a, value: 14 });
defineItem({ id: Item.SoulDust, name: '영혼 가루', mass: 0.02, kind: 'material', hex: 0xb8c8f0, value: 16 });
/* ---------- 보스 전용 재료와 그 무기 ---------- */
defineItem({ id: Item.RoyalGel, name: '왕의 젤', mass: 0.4, kind: 'material', hex: 0x3fb86a, value: 80 });
defineItem({ id: Item.QueenFang, name: '여왕의 독니', mass: 0.2, kind: 'material', hex: 0xb04ae0, value: 120 });
defineItem({ id: Item.FrostFang, name: '서리 송곳니', mass: 0.2, kind: 'material', hex: 0x9fd8f0, value: 160 });
defineItem({ id: Item.EmberCore, name: '불씨 핵', mass: 1, kind: 'material', hex: 0xff7a1a, value: 240 });
defineItem({ id: Item.WraithEssence, name: '망령의 정수', mass: 0.1, kind: 'material', hex: 0xa8a0ff, value: 320 });
defineItem({ id: Item.GuildBadge, name: '길드 증표', mass: 0.05, kind: 'material', hex: 0xd9b24a, value: 0 });
defineItem({ id: Item.GelClub, name: '젤 곤봉', mass: 2.4, kind: 'tool', hex: 0x3fb86a, tool: 'hand', quality: 1, value: 220, weapon: { kind: 'melee', damage: 36, reach: 2.5, cooldown: 0.7 } });
defineItem({ id: Item.VenomDagger, name: '독니 단검', mass: 0.8, kind: 'tool', hex: 0xb04ae0, tool: 'blade', quality: 1, value: 300, weapon: { kind: 'melee', damage: 34, reach: 2.2, cooldown: 0.4 } });
defineItem({ id: Item.FrostBow, name: '서리 활', mass: 1.1, kind: 'tool', hex: 0x9fd8f0, tool: 'gun', quality: 1, value: 420, weapon: { kind: 'ranged', damage: 42, reach: 60, cooldown: 0.9, ammo: Item.Arrow, speed: 70, spread: 0.015 } });
defineItem({ id: Item.MagmaBlade, name: '용암 대검', mass: 3.2, kind: 'tool', hex: 0xe8602a, tool: 'blade', quality: 1, value: 620, weapon: { kind: 'melee', damage: 62, reach: 2.8, cooldown: 0.75 } });
defineItem({ id: Item.SoulRevolver, name: '영혼 리볼버', mass: 1.4, kind: 'tool', hex: 0x8a82e8, tool: 'gun', quality: 1, value: 800, weapon: { kind: 'ranged', damage: 78, reach: 80, cooldown: 1.0, ammo: Item.Bullet, speed: 110, spread: 0.01 } });
