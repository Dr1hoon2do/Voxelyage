import * as THREE from 'three';
import { scene, camera, renderer } from '../render/Renderer.js';
import { MODELS } from '../render/assets.js';
import { damage, endGame } from '../combat/Combat.js';
import { canCast, castSkill, startRecall } from '../heroes/Skills.js';
import { msMul, slowSum } from '../units/StatusEffects.js';
import { SL_MAX, addSlime, harinTick, isSilenced, landSwamp } from '../heroes/harinKit.js';
import { HERO_DEFS } from '../heroes/registry.js';
import { DIFF } from '../ai/difficulty.js';
import { learnSkill, recalc, skS } from '../units/Hero.js';
import { buildHeroRig, makeRig } from '../render/RigFactory.js';
import { syncVisual } from '../systems/VisualSystem.js';
import { updateCamera } from '../systems/CameraSystem.js';
import { ITEM, ITEMS, itemDesc, itemFull, itemUpgrades, sellValue } from '../items/items.js';
import { buyItem, buyQuote, sellItem, startItemsFor } from '../items/Inventory.js';
import { botBuy, botMove, botPlan } from '../ai/BotActions.js';
import { ST } from './state.js';
import { renderShop } from '../ui/ShopUI.js';
import * as Lane from '../world/Lane.js';
import { MON, CAMP, CAMP_LAYOUT } from '../units/Monster.js';
import { drawMini } from '../render/UICanvas.js';
import { SPELL_DEFS, smiteDmg, igniteTotal } from '../spells/defs.js';
import { castSpell } from '../spells/Spell.js';
import { healMul } from '../spells/heal.js';
import { jungleCharge, jungleKill } from '../items/JungleFx.js';
import { botSpells } from '../ai/Spells.js';
import { STRUCTS, worldToView, viewToWorld } from '../util/constants.js';
import { make5v5Cfg, composeTeam, ROLES } from './TeamMode.js';

/* 테스트/벤치 훅: window.__aos (tools/bt-scenarios.js, tools/bt-bench.js 가 사용). 새 객체들로 조립한다. */
export function createAosHook(game) {
  return {
    damage, canCast, msMul, slowSum, addSlime, isSilenced, harinTick, landSwamp, SL_MAX, endGame, HERO_DEFS, castSkill, startRecall, DIFF, skS,
    scene, camera, renderer, THREE, MODELS, makeRig, syncVisual, updateCamera, buildHeroRig, learnSkill,
    shopView: (tab, flt) => { ST.shopTab = tab; ST.shopFilter = flt || 'all'; ST.shopSel = null; renderShop(); return document.getElementById('shgrid').querySelectorAll('.gi').length; },
    ITEMS, ITEM, itemUpgrades, itemDesc, itemFull, buyQuote, buyItem, sellItem, sellValue, startItemsFor, recalc, botBuy, botPlan,
    castSpell, SPELL_DEFS, smiteDmg, igniteTotal, healMul, jungleCharge, jungleKill, botSpells,   // 소환사 스펠 / 정글 아이템 (h.spells[i] = {id, cd, cdMax, n})
    make5v5Cfg, composeTeam, ROLES, G: game.state, ST, Lane, MON, CAMP, CAMP_LAYOUT, STRUCTS, worldToView, viewToWorld, drawMini,
    update: game.loop.tick,                       // 시뮬레이션 1틱
    stepSim: game.loop.step,                      // 렌더 없이 N초 진행
    newGame: (cfg) => game.newGame(cfg),
    arena: game.arena,                            // 아레나 모드 객체 (reset(), onDeath ...)
    arenaStart: (cfg) => game.newGame({ mode: 'arena', ...cfg }),   // 아레나 시작: {blue:{def,level,items,bot}, red:{...}, seed}
    perf: game.perf,                              // 프로파일러: perf.start() → 프레임 → perf.report()
    frameStep: (dt) => game.loop.frameStep(dt),   // 렌더 프레임 1개를 고정 dt 로 직접 실행 (측정용)
    map: game.map, botMove,                       // 격자 맵(MapGrid)과 봇 이동 입력 (테스트용)
    game,
  };
}
