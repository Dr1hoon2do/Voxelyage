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
defineRecipe({ id: 'helm', name: '조타륜 깎기', station: 'hand', inputs: [[Item.Plank, 2]], output: [Item.Helm, 1] });
