/**
 * 제작 레시피 데이터. 새 레시피는 defineRecipe({...}) 한 줄이면 된다. 레시피마다 제작 창의 분류(cat)를 꼭 적는다.
 */
import { defineRecipe, type Recipe } from '../recipes';
import { WOODS, cartItemId, type WoodDef } from '../../world/woods';
import { Item } from './itemIds';

/** 제작 창의 하위 분류 (제작 창에서 이 순서로 나온다) */
export const CAT = {
  rope: '로프와 끈',
  vessel: '그릇과 가방',
  build: '건축 재료',
  station: '시설과 장치',
  cart: '수레',
  cook: '조리와 보존',
  ship: '배 부품',
  tool: '낚시와 도구',
  metal: '금속과 무기',
} as const;
export const RECIPE_CATEGORIES = Object.values(CAT);

/**
 * 나무 종류만 다른 같은 레시피를 한 묶음으로 만든다 (제작 창에서는 한 줄, 나무를 고른다).
 * 야자수가 처음 레시피라서 id 는 base 그대로, 다른 나무는 base_나무키 (plank_pine 처럼). 새 나무는 world/woods.ts 한 줄이면 여기 전부 생긴다.
 * make: 그 나무의 판자(plank)/원목(log)으로 [재료, 결과]를 돌려준다. skip 이 true 면 그 나무는 뺀다.
 */
function defineWoodGroup(base: string, name: string, extra: Pick<Recipe, 'station' | 'needTool' | 'seconds' | 'cat'>, make: (wd: WoodDef, w: number) => { inputs: [number, number][]; output: [number, number] }, skip?: (wd: WoodDef) => boolean): void {
  WOODS.forEach((wd, w) => {
    if (skip?.(wd)) return;
    const r = make(wd, w);
    defineRecipe({ ...extra, ...r, id: w === 0 ? base : `${base}_${wd.key}`, name: `${name} (${wd.name})`, group: { id: base, name, label: wd.name } });
  });
}
const noBamboo = (wd: WoodDef): boolean => wd.key === 'bamboo';

/* ---------- 로프와 끈 ---------- */
defineRecipe({ id: 'grass_rope', name: '풀 로프 꼬기', cat: CAT.rope, station: 'hand', inputs: [[Item.GrassStalk, 3]], output: [Item.GrassRope, 1], group: { id: 'rope', name: '로프 꼬기', label: '풀' } });
defineRecipe({ id: 'nettle_rope', name: '쐐기풀 로프 꼬기', cat: CAT.rope, station: 'hand', inputs: [[Item.Nettle, 3]], output: [Item.NettleRope, 1], group: { id: 'rope', name: '로프 꼬기', label: '쐐기풀' } });
defineRecipe({ id: 'cloth', name: '돛천 짜기', cat: CAT.rope, station: 'hand', inputs: [[Item.Leaves, 10]], output: [Item.Cloth, 1] });

/* ---------- 그릇과 가방 ---------- */
defineRecipe({ id: 'canteen', name: '대나무 물통 만들기', cat: CAT.vessel, station: 'hand', needTool: 'blade', inputs: [[Item.Bamboo, 1], [Item.GrassRope, 1]], output: [Item.BambooCanteen, 1] });
defineRecipe({ id: 'leather_flask', name: '가죽 물통 꿰매기', cat: CAT.vessel, station: 'hand', needTool: 'blade', inputs: [[Item.Hide, 1], [Item.GrassRope, 1]], output: [Item.LeatherFlask, 1] });
defineRecipe({ id: 'raw_pot', name: '토기 빚기', cat: CAT.vessel, station: 'hand', seconds: 4, inputs: [[Item.Dirt, 4]], output: [Item.RawPot, 1] });
defineRecipe({ id: 'backpack', name: '풀 배낭 엮기', cat: CAT.vessel, station: 'hand', seconds: 6, inputs: [[Item.GrassRope, 6]], output: [Item.Backpack, 1] });

/* ---------- 건축 재료 ---------- */
defineWoodGroup('plank', '판자 켜기', { cat: CAT.build, station: 'hand', needTool: 'axe', seconds: 3 }, (wd) => ({ inputs: [[wd.log, 1]], output: [wd.plank, 2] }));
defineWoodGroup('stick', '나무막대 켜기', { cat: CAT.build, station: 'hand', needTool: 'axe', seconds: 2 }, (wd) => ({ inputs: [[wd.plank, 1]], output: [Item.Branch, 2] }));
// 경사 블록: 판자 한 장으로 두 개 (수레가 굴러 오를 길, 걸어 다닐 길)
defineWoodGroup('ramp', '경사 블록 깎기', { cat: CAT.build, station: 'hand', seconds: 2 }, (wd, w) => ({ inputs: [[wd.plank, 1]], output: [cartItemId(w, 5), 2] }));
defineRecipe({ id: 'charcoal_powder', name: '숯 빻기', cat: CAT.build, station: 'hand', inputs: [[Item.Charcoal, 100]], output: [Item.CharcoalPowder, 100] });
defineRecipe({ id: 'composite_resin', name: '복합수지 끓이기', cat: CAT.build, station: 'hand', seconds: 4, inputs: [[Item.Resin, 20], [Item.CharcoalPowder, 20]], output: [Item.CompositeResin, 40] });

/* ---------- 시설과 장치 ---------- */
defineWoodGroup('stove', '화덕 쌓기', { cat: CAT.station, station: 'hand', seconds: 6 }, (wd) => ({ inputs: [[Item.Stone, 6], [wd.plank, 1]], output: [Item.Stove, 1] }));
defineWoodGroup('water_barrel', '나무 물통 짜기', { cat: CAT.station, station: 'hand', needTool: 'axe', seconds: 8 }, (wd) => ({ inputs: [[wd.plank, 4], [Item.GrassRope, 2]], output: [Item.WaterBarrel, 1] }));
defineWoodGroup('rain_catcher', '빗물받이 만들기', { cat: CAT.station, station: 'hand', needTool: 'axe', seconds: 5 }, (wd) => ({ inputs: [[wd.plank, 2], [Item.GrassRope, 1]], output: [Item.RainCatcher, 1] }));
defineRecipe({ id: 'distiller', name: '증류기 만들기', cat: CAT.station, station: 'hand', seconds: 10, inputs: [[Item.Pot, 1], [Item.Stone, 4], [Item.GrassRope, 2]], output: [Item.Distiller, 1] });
defineWoodGroup('lamp', '등불 만들기', { cat: CAT.station, station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 1], [Item.Cloth, 1]], output: [Item.Lamp, 1] }));

/* ---------- 수레: 나무 종류마다 레시피를 만든다 (world/woods.ts). 판자는 그 나무의 것만 쓴다 ---------- */
defineWoodGroup('cart_box', '상자 짜기', { cat: CAT.cart, station: 'hand', needTool: 'axe', seconds: 6 }, (wd, w) => ({ inputs: [[wd.plank, 4], [Item.GrassRope, 3]], output: [cartItemId(w, 0), 1] }));
defineWoodGroup('cart_wheel_small', '작은 바퀴 깎기', { cat: CAT.cart, station: 'hand', needTool: 'axe', seconds: 4 }, (wd, w) => ({ inputs: [[wd.plank, 1], [Item.Branch, 1], [Item.GrassRope, 1]], output: [cartItemId(w, 3), 1] }));
defineWoodGroup('cart_wheel', '바퀴 깎기', { cat: CAT.cart, station: 'hand', needTool: 'axe', seconds: 4 }, (wd, w) => ({ inputs: [[wd.plank, 2], [Item.Branch, 2], [Item.GrassRope, 2]], output: [cartItemId(w, 1), 1] }));
defineWoodGroup('cart_wheel_large', '큰 바퀴 깎기', { cat: CAT.cart, station: 'hand', needTool: 'axe', seconds: 4 }, (wd, w) => ({ inputs: [[wd.plank, 4], [Item.Branch, 4], [Item.GrassRope, 3]], output: [cartItemId(w, 4), 1] }));
defineWoodGroup('cart_handle', '손잡이 만들기', { cat: CAT.cart, station: 'hand', seconds: 2 }, (wd, w) => ({ inputs: [[wd.plank, 1], [Item.Branch, 2], [Item.GrassRope, 2]], output: [cartItemId(w, 2), 1] }));

/* ---------- 조리와 보존 (화덕 근처에서). 굽기는 화덕 조리칸에서 시간이 걸려 이루어진다 (content/cooking.ts) ---------- */
defineRecipe({ id: 'salt_fish', name: '생선 소금 절임', cat: CAT.cook, station: 'stove', inputs: [[Item.RawFish, 2], [Item.Salt, 1]], output: [Item.SaltedFish, 2] });
defineWoodGroup('dry_fruit', '열매 말리기', { cat: CAT.cook, station: 'stove' }, (wd) => ({ inputs: [[Item.Fruit, 4], [wd.plank, 1]], output: [Item.DriedFruit, 4] }));
defineWoodGroup('salt', '소금 졸이기', { cat: CAT.cook, station: 'stove' }, (wd) => ({ inputs: [[Item.Sand, 4], [wd.plank, 1]], output: [Item.Salt, 2] })); // 모래를 졸여 소금을 얻는다

/* ---------- 배 부품 ---------- */
defineWoodGroup('rudder', '방향타 깎기', { cat: CAT.ship, station: 'hand', seconds: 4 }, (wd) => ({ inputs: [[wd.plank, 2]], output: [Item.Rudder, 1] }));
defineWoodGroup('vane', '풍향계 만들기', { cat: CAT.ship, station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 1], [Item.Cloth, 1]], output: [Item.Vane, 1] }));
defineWoodGroup('keel', '용골재 다듬기', { cat: CAT.ship, station: 'hand', seconds: 4 }, (wd) => ({ inputs: [[wd.log, 1]], output: [Item.Keel, 1] }), noBamboo);
defineWoodGroup('anchor', '닻 만들기', { cat: CAT.ship, station: 'hand', seconds: 6 }, (wd) => ({ inputs: [[Item.Stone, 3], [wd.log, 1]], output: [Item.Anchor, 1] }), noBamboo);
defineWoodGroup('oar', '노 깎기', { cat: CAT.ship, station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 2]], output: [Item.Oar, 1] }));
defineWoodGroup('helm', '조타륜 깎기', { cat: CAT.ship, station: 'hand', seconds: 4 }, (wd) => ({ inputs: [[wd.plank, 2]], output: [Item.Helm, 1] }));

/* ---------- 낚시와 도구 재료 ---------- */
defineWoodGroup('rod', '낚싯대 만들기', { cat: CAT.tool, station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 1], [Item.Cloth, 1]], output: [Item.FishingRod, 1] }));
defineRecipe({ id: 'bone_rod', name: '뼈 막대 깎기', cat: CAT.tool, station: 'hand', needTool: 'blade', inputs: [[Item.Bone, 2]], output: [Item.BoneRod, 1] });

/* ---------- 금속과 무기: 대장간 근처에서 광석을 녹이고 두드린다. 광석은 항해해야 얻는다 (world/seaBiomes.ts) ---------- */
defineRecipe({ id: 'forge', name: '대장간 쌓기', cat: CAT.station, station: 'hand', seconds: 8, inputs: [[Item.Stone, 10], [Item.Dirt, 4]], output: [Item.Forge, 1] });
defineRecipe({ id: 'copper_ingot', name: '구리 녹이기', cat: CAT.metal, station: 'forge', seconds: 6, inputs: [[Item.CopperOre, 2], [Item.Charcoal, 100]], output: [Item.CopperIngot, 1] });
defineRecipe({ id: 'iron_ingot', name: '철 녹이기', cat: CAT.metal, station: 'forge', seconds: 8, inputs: [[Item.IronOre, 2], [Item.Charcoal, 150]], output: [Item.IronIngot, 1] });
defineRecipe({ id: 'gunpowder', name: '화약 빻기', cat: CAT.metal, station: 'hand', seconds: 4, inputs: [[Item.CharcoalPowder, 20], [Item.Sulfur, 1], [Item.Salt, 1]], output: [Item.Gunpowder, 3] });
defineRecipe({ id: 'bullet', name: '탄환 주조', cat: CAT.metal, station: 'forge', inputs: [[Item.IronIngot, 1]], output: [Item.Bullet, 8] });
defineRecipe({ id: 'cannonball', name: '포탄 주조', cat: CAT.metal, station: 'forge', seconds: 5, inputs: [[Item.IronIngot, 2]], output: [Item.Cannonball, 1] });
defineWoodGroup('cutlass', '커틀러스 벼리기', { cat: CAT.metal, station: 'forge', seconds: 8 }, (wd) => ({ inputs: [[Item.IronIngot, 2], [wd.plank, 1]], output: [Item.Cutlass, 1] }));
defineWoodGroup('pistol', '부싯돌 권총 만들기', { cat: CAT.metal, station: 'forge', seconds: 10 }, (wd) => ({ inputs: [[Item.IronIngot, 3], [wd.plank, 2], [Item.Flint, 1]], output: [Item.Pistol, 1] }));
defineWoodGroup('cannon', '대포 주조', { cat: CAT.metal, station: 'forge', seconds: 14 }, (wd) => ({ inputs: [[Item.IronIngot, 8], [wd.plank, 3]], output: [Item.Cannon, 1] }));
defineRecipe({ id: 'bow', name: '활 만들기', cat: CAT.metal, station: 'hand', seconds: 5, inputs: [[Item.Branch, 2], [Item.GrassRope, 2]], output: [Item.Bow, 1] });
defineRecipe({ id: 'arrow', name: '화살 깎기', cat: CAT.metal, station: 'hand', inputs: [[Item.Branch, 1], [Item.Flint, 1]], output: [Item.Arrow, 3] });
defineWoodGroup('barrel', '통 짜기', { cat: CAT.vessel, station: 'hand', needTool: 'axe', seconds: 8 }, (wd) => ({ inputs: [[wd.plank, 6], [Item.GrassRope, 2]], output: [Item.Barrel, 1] }));
defineRecipe({ id: 'cured_meat', name: '향신료 고기 절임', cat: CAT.cook, station: 'stove', inputs: [[Item.RawMeat, 2], [Item.Spice, 1]], output: [Item.CuredMeat, 2] });
