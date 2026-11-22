/**
 * 제작 레시피 데이터. 새 레시피는 defineRecipe({...}) 한 줄이면 된다.
 * 아래는 제작 틀이 동작하는지 보여 주는 기본 레시피다 (수량은 자리표시값, 콘텐츠 작업 때 조정한다).
 */
import { defineRecipe } from '../recipes';
import { Item } from './itemIds';

defineRecipe({ id: 'plank', name: '판자 켜기', station: 'hand', inputs: [[Item.Log, 1]], output: [Item.Plank, 2] });
defineRecipe({ id: 'cloth', name: '돛천 짜기', station: 'hand', inputs: [[Item.Leaves, 10]], output: [Item.Cloth, 1] });
defineRecipe({ id: 'rudder', name: '방향타 깎기', station: 'hand', inputs: [[Item.Plank, 2]], output: [Item.Rudder, 1] });
defineRecipe({ id: 'vane', name: '풍향계 만들기', station: 'hand', inputs: [[Item.Plank, 1], [Item.Cloth, 1]], output: [Item.Vane, 1] });
defineRecipe({ id: 'keel', name: '용골재 다듬기', station: 'hand', inputs: [[Item.Log, 1]], output: [Item.Keel, 1] });
defineRecipe({ id: 'anchor', name: '닻 만들기', station: 'hand', inputs: [[Item.Stone, 3], [Item.Log, 1]], output: [Item.Anchor, 1] });
defineRecipe({ id: 'oar', name: '노 깎기', station: 'hand', inputs: [[Item.Plank, 2]], output: [Item.Oar, 1] });
defineRecipe({ id: 'lamp', name: '등불 만들기', station: 'hand', inputs: [[Item.Plank, 1], [Item.Cloth, 1]], output: [Item.Lamp, 1] });
defineRecipe({ id: 'helm', name: '조타륜 깎기', station: 'hand', inputs: [[Item.Plank, 2]], output: [Item.Helm, 1] });

/* ---------- 식량과 보존 (화덕 근처에서) ---------- */
defineRecipe({ id: 'stove', name: '화덕 쌓기', station: 'hand', inputs: [[Item.Stone, 6], [Item.Plank, 1]], output: [Item.Stove, 1] });
defineRecipe({ id: 'rod', name: '낚싯대 만들기', station: 'hand', inputs: [[Item.Plank, 1], [Item.Cloth, 1]], output: [Item.FishingRod, 1] });
defineRecipe({ id: 'cook_fish', name: '생선 굽기', station: 'stove', inputs: [[Item.RawFish, 3], [Item.Plank, 1]], output: [Item.CookedFish, 3] });
defineRecipe({ id: 'smoke_fish', name: '생선 훈제', station: 'stove', inputs: [[Item.RawFish, 3], [Item.Log, 1]], output: [Item.SmokedFish, 3] });
defineRecipe({ id: 'salt_fish', name: '생선 소금 절임', station: 'stove', inputs: [[Item.RawFish, 2], [Item.Salt, 1]], output: [Item.SaltedFish, 2] });
defineRecipe({ id: 'dry_fruit', name: '열매 말리기', station: 'stove', inputs: [[Item.Fruit, 4], [Item.Plank, 1]], output: [Item.DriedFruit, 4] });
// 소금은 바닷물을 졸여 얻는 것이 맞지만 물 퍼 담기가 아직 없어서, 모래를 졸이는 자리표시 레시피를 둔다
defineRecipe({ id: 'salt', name: '소금 졸이기 (임시)', station: 'stove', inputs: [[Item.Sand, 4], [Item.Plank, 1]], output: [Item.Salt, 2] });
