/**
 * 제작 레시피 데이터. 새 레시피는 defineRecipe({...}) 한 줄이면 된다.
 * 아래는 제작 틀이 동작하는지 보여 주는 기본 레시피다 (수량은 자리표시값, 콘텐츠 작업 때 조정한다).
 */
import { RECIPES, defineRecipe, type Recipe } from '../recipes';
import { WOODS, cartItemId, type WoodDef } from '../../world/woods';
import { Item } from './itemIds';

const CART_SECONDS: Record<string, number> = { box: 8, wheel: 6, handle: 3 };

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

/* ---------- 첫 도구 루프: 맨손으로 줍고 엮어서 도구를 만든다 ---------- */
defineRecipe({ id: 'grass_rope', name: '풀 로프 꼬기', station: 'hand', inputs: [[Item.GrassStalk, 4]], output: [Item.GrassRope, 1], group: { id: 'rope', name: '로프 꼬기', label: '풀' } });
defineRecipe({ id: 'nettle_rope', name: '쐐기풀 로프 꼬기', station: 'hand', inputs: [[Item.Nettle, 3]], output: [Item.NettleRope, 1], group: { id: 'rope', name: '로프 꼬기', label: '쐐기풀' } });
defineRecipe({ id: 'canteen', name: '대나무 물통 만들기', station: 'hand', needTool: 'blade', inputs: [[Item.Bamboo, 1], [Item.GrassRope, 1]], output: [Item.BambooCanteen, 1] });
defineRecipe({ id: 'backpack', name: '풀 배낭 엮기', station: 'hand', inputs: [[Item.GrassRope, 6]], output: [Item.Backpack, 1] });
defineWoodGroup('plank', '판자 켜기', { station: 'hand', needTool: 'axe' }, (wd) => ({ inputs: [[wd.log, 1]], output: [wd.plank, 2] }));
defineWoodGroup('stick', '나무막대 켜기', { station: 'hand', needTool: 'axe' }, (wd) => ({ inputs: [[wd.plank, 1]], output: [Item.Branch, 2] })); // 판자 하나에서 나무막대 둘 (잎에서 얻는 것 말고도 얻는 길)
defineRecipe({ id: 'cloth', name: '돛천 짜기', station: 'hand', inputs: [[Item.Leaves, 10]], output: [Item.Cloth, 1] });
defineWoodGroup('rudder', '방향타 깎기', { station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 2]], output: [Item.Rudder, 1] }));
defineWoodGroup('vane', '풍향계 만들기', { station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 1], [Item.Cloth, 1]], output: [Item.Vane, 1] }));
defineWoodGroup('keel', '용골재 다듬기', { station: 'hand' }, (wd) => ({ inputs: [[wd.log, 1]], output: [Item.Keel, 1] }), noBamboo);
defineWoodGroup('anchor', '닻 만들기', { station: 'hand' }, (wd) => ({ inputs: [[Item.Stone, 3], [wd.log, 1]], output: [Item.Anchor, 1] }), noBamboo);
defineWoodGroup('oar', '노 깎기', { station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 2]], output: [Item.Oar, 1] }));
defineWoodGroup('lamp', '등불 만들기', { station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 1], [Item.Cloth, 1]], output: [Item.Lamp, 1] }));
defineWoodGroup('helm', '조타륜 깎기', { station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 2]], output: [Item.Helm, 1] }));

/* ---------- 불과 조리 (7단계): 굽기는 화덕 조리칸에서 시간이 걸려 이루어진다 (content/cooking.ts) ---------- */
defineRecipe({ id: 'raw_pot', name: '토기 빚기', station: 'hand', inputs: [[Item.Dirt, 4]], output: [Item.RawPot, 1] });
defineRecipe({ id: 'charcoal_powder', name: '숯 빻기', station: 'hand', inputs: [[Item.Charcoal, 100]], output: [Item.CharcoalPowder, 100] });

/* ---------- 식량과 보존 (화덕 근처에서) ---------- */
defineWoodGroup('stove', '화덕 쌓기', { station: 'hand' }, (wd) => ({ inputs: [[Item.Stone, 6], [wd.plank, 1]], output: [Item.Stove, 1] }));
defineWoodGroup('rod', '낚싯대 만들기', { station: 'hand' }, (wd) => ({ inputs: [[wd.plank, 1], [Item.Cloth, 1]], output: [Item.FishingRod, 1] }));
defineRecipe({ id: 'salt_fish', name: '생선 소금 절임', station: 'stove', inputs: [[Item.RawFish, 2], [Item.Salt, 1]], output: [Item.SaltedFish, 2] });
defineWoodGroup('dry_fruit', '열매 말리기', { station: 'stove' }, (wd) => ({ inputs: [[Item.Fruit, 4], [wd.plank, 1]], output: [Item.DriedFruit, 4] }));
// 소금은 바닷물을 졸여 얻는 것이 맞지만 물 퍼 담기가 아직 없어서, 모래를 졸이는 자리표시 레시피를 둔다
defineWoodGroup('salt', '소금 졸이기 (임시)', { station: 'stove' }, (wd) => ({ inputs: [[Item.Sand, 4], [wd.plank, 1]], output: [Item.Salt, 2] }));

/* ---------- 사냥 (8단계) ---------- */
defineRecipe({ id: 'leather_flask', name: '가죽 물통 꿰매기', station: 'hand', needTool: 'blade', inputs: [[Item.Hide, 1], [Item.GrassRope, 1]], output: [Item.LeatherFlask, 1] });
defineRecipe({ id: 'bone_rod', name: '뼈 막대 깎기', station: 'hand', needTool: 'blade', inputs: [[Item.Bone, 2]], output: [Item.BoneRod, 1] });

/* ---------- 물 장치와 접착류 (9단계) ---------- */
defineRecipe({ id: 'composite_resin', name: '복합수지 끓이기', station: 'hand', inputs: [[Item.Resin, 20], [Item.CharcoalPowder, 20]], output: [Item.CompositeResin, 40] });
defineWoodGroup('water_barrel', '나무 물통 짜기', { station: 'hand', needTool: 'axe' }, (wd) => ({ inputs: [[wd.plank, 4], [Item.GrassRope, 2]], output: [Item.WaterBarrel, 1] }));
defineWoodGroup('rain_catcher', '빗물받이 만들기', { station: 'hand', needTool: 'axe' }, (wd) => ({ inputs: [[wd.plank, 2], [Item.GrassRope, 1]], output: [Item.RainCatcher, 1] }));
defineRecipe({ id: 'distiller', name: '증류기 만들기', station: 'hand', inputs: [[Item.Pot, 1], [Item.Stone, 4], [Item.GrassRope, 2]], output: [Item.Distiller, 1] });

/* ---------- 수레: 나무 종류마다 레시피를 만든다 (world/woods.ts). 판자는 그 나무의 것만 쓴다 ---------- */
defineWoodGroup('cart_box', '상자 짜기', { station: 'hand', needTool: 'axe' }, (wd, w) => ({ inputs: [[wd.plank, 4], [Item.GrassRope, 3]], output: [cartItemId(w, 0), 1] }));
defineWoodGroup('cart_wheel_small', '작은 바퀴 깎기', { station: 'hand', needTool: 'axe' }, (wd, w) => ({ inputs: [[wd.plank, 1], [Item.Branch, 1], [Item.GrassRope, 1]], output: [cartItemId(w, 3), 1] }));
defineWoodGroup('cart_wheel', '바퀴 깎기', { station: 'hand', needTool: 'axe' }, (wd, w) => ({ inputs: [[wd.plank, 2], [Item.Branch, 2], [Item.GrassRope, 2]], output: [cartItemId(w, 1), 1] }));
defineWoodGroup('cart_wheel_large', '큰 바퀴 깎기', { station: 'hand', needTool: 'axe' }, (wd, w) => ({ inputs: [[wd.plank, 4], [Item.Branch, 4], [Item.GrassRope, 3]], output: [cartItemId(w, 4), 1] }));
defineWoodGroup('cart_handle', '손잡이 만들기', { station: 'hand' }, (wd, w) => ({ inputs: [[wd.plank, 1], [Item.Branch, 2], [Item.GrassRope, 2]], output: [cartItemId(w, 2), 1] }));
// 경사 블록: 판자 한 장으로 두 개 (수레가 굴러 오를 길, 걸어 다닐 길)
defineWoodGroup('ramp', '경사 블록 깎기', { station: 'hand' }, (wd, w) => ({ inputs: [[wd.plank, 1]], output: [cartItemId(w, 5), 2] }));

/* ---------- 제작 창의 하위 분류와 걸리는 시간 ---------- */
export const RECIPE_CATEGORIES = ['로프와 끈', '그릇과 가방', '건축 재료와 장치', '수레', '조리와 보존', '배 부품'] as const;
const CATEGORY: Record<string, (typeof RECIPE_CATEGORIES)[number]> = {
  grass_rope: '로프와 끈', nettle_rope: '로프와 끈', stick: '건축 재료와 장치', ramp: '건축 재료와 장치',
  backpack: '그릇과 가방', canteen: '그릇과 가방', leather_flask: '그릇과 가방', raw_pot: '그릇과 가방', bone_rod: '그릇과 가방',
  plank: '건축 재료와 장치',
  water_barrel: '건축 재료와 장치', rain_catcher: '건축 재료와 장치', distiller: '건축 재료와 장치', stove: '건축 재료와 장치',
  charcoal_powder: '건축 재료와 장치', composite_resin: '건축 재료와 장치',
  salt_fish: '조리와 보존', dry_fruit: '조리와 보존', salt: '조리와 보존',
  cloth: '배 부품', rudder: '배 부품', vane: '배 부품', keel: '배 부품', anchor: '배 부품', oar: '배 부품', lamp: '배 부품', helm: '배 부품', rod: '그릇과 가방',
};
const SECONDS: Record<string, number> = { plank: 4, stick: 3, ramp: 3, stove: 8, water_barrel: 10, rain_catcher: 6, distiller: 12, raw_pot: 6, backpack: 8, composite_resin: 5, anchor: 8, rudder: 6, helm: 6, keel: 6 };
for (const r of RECIPES) {
  const key = r.group?.id ?? r.id; // 묶음은 묶음 id 로 분류와 시간을 정한다
  r.cat = CATEGORY[key] ?? (key.startsWith('cart_') ? '수레' : '배 부품');
  r.seconds = SECONDS[key] ?? (key.startsWith('cart_') ? CART_SECONDS[key.split('_')[1]] ?? 6 : r.seconds);
}
