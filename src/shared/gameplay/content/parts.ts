/**
 * 도구 부품과 도구 종류 데이터. 새 재료는 definePart 한 줄, 새 도구는 defineToolKind 한 줄이면 된다.
 * 수치는 시작값이고 플레이하며 조정한다 (docs/CRAFTING_SPEC.txt).
 */
import { defineToolKind, definePart } from '../toolParts';
import { Item } from './itemIds';

/** 머리: 기본 피해와 경도 기여 (부싯돌 = 1티어 재료) */
definePart(Item.Flint, { slot: 'head', damage: 8, hardness: 4 });
/** 손잡이: 내구도 (일반 나뭇가지 = 1티어 재료) */
definePart(Item.Branch, { slot: 'handle', durability: 1000 });
/** 로프: 강도 (풀 줄기로 꼰 로프 = 1티어 재료) */
definePart(Item.BoneRod, { slot: 'handle', durability: 3000 });
definePart(Item.GrassRope, { slot: 'lashing', strength: 5 });
definePart(Item.NettleRope, { slot: 'lashing', strength: 7 });

/** 접착제: 경도 보너스. 송진 단독 +50%, 복합수지 +100%. 도구 하나에 20g 쓴다 */
definePart(Item.Resin, { slot: 'glue', hardnessBonus: 0.5 });
definePart(Item.CompositeResin, { slot: 'glue', hardnessBonus: 1 });

const DEFAULTS = { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope };

defineToolKind(Item.Axe, { cls: 'axe', damageFactor: 1, required: ['head', 'handle', 'lashing'], defaults: DEFAULTS });
defineToolKind(Item.Pickaxe, { cls: 'pick', damageFactor: 1, required: ['head', 'handle', 'lashing'], defaults: DEFAULTS });
defineToolKind(Item.Shovel, { cls: 'shovel', damageFactor: 1, required: ['head', 'handle', 'lashing'], defaults: DEFAULTS });
defineToolKind(Item.Knife, { cls: 'blade', damageFactor: 0.625, required: ['head', 'handle', 'lashing'], defaults: DEFAULTS });
defineToolKind(Item.FishingRod, { cls: 'rod', damageFactor: 0.125, required: ['head', 'handle', 'lashing'], defaults: DEFAULTS });
defineToolKind(Item.Spear, { cls: 'blade', damageFactor: 1.5, required: ['head', 'handle', 'lashing'], defaults: DEFAULTS });
