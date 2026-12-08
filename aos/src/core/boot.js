import soldierBin from '../../assets/gz/Soldier.glb.gz';
import xbotBin from '../../assets/gz/Xbot.glb.gz';
import * as THREE from 'three';
import { buildWorld } from '../render/WorldBuilder.js';
import { Q, applyQuality, camera, renderer, resize, scene } from '../render/Renderer.js';
import { setupInput } from '../ui/InputController.js';
import { G } from './state.js';
import { MODELS, loadModel } from '../render/assets.js';
import { frame, stepSim, update } from './GameLoop.js';
import { damage, endGame } from '../combat/Combat.js';
import { canCast, castSkill, startRecall } from '../heroes/Skills.js';
import { msMul, slowSum } from '../units/StatusEffects.js';
import { SL_MAX, addSlime, harinTick, isSilenced, landSwamp } from '../heroes/harinKit.js';
import { HERO_DEFS, HERO_KEYS } from '../heroes/registry.js';
import { clearGame, newGame } from './Game.js';
import { DIFF } from '../ai/difficulty.js';
import { learnSkill, recalc, skS } from '../units/Hero.js';
import { buildHeroRig, makeRig } from '../render/RigFactory.js';
import { syncVisual } from '../systems/VisualSystem.js';
import { updateCamera } from '../systems/CameraSystem.js';
import { ITEM, ITEMS, itemDesc, itemFull, itemUpgrades, sellValue } from '../items/items.js';
import { buyItem, buyQuote, sellItem, startItemsFor } from '../items/Inventory.js';
import { botBuy, botPlan } from '../ai/BotActions.js';
import { $ } from '../util/dom.js';
import { AC, ac } from '../util/audio.js';
import { PICK, buildPickUI, makeCfg, makeThumbs } from '../ui/MenuUI.js';
import { initItemUI, togglePause, toggleShop } from '../ui/ShopUI.js';
import { banner } from '../ui/Hud.js';

export async function boot() {
  buildWorld(); resize(); setupInput();
  G.pending = []; G.towers = [[], []]; G.nexus = [];
  await Promise.all([loadModel('soldier', soldierBin), loadModel('xbot', xbotBin)]);
  const touch = matchMedia('(pointer:coarse)').matches; Q.level = touch ? 1 : 2; applyQuality();
  requestAnimationFrame(frame);
  window.__aos = { damage, canCast, msMul, slowSum, addSlime, isSilenced, harinTick, landSwamp, SL_MAX, update, endGame, HERO_DEFS, G, newGame, stepSim, castSkill, startRecall, DIFF, skS, scene, camera, renderer, THREE, MODELS, makeRig, syncVisual, updateCamera, buildHeroRig, learnSkill, ITEMS, ITEM, itemUpgrades, itemDesc, itemFull, buyQuote, buyItem, sellItem, sellValue, startItemsFor, recalc, botBuy, botPlan };
  const qs = new URLSearchParams(location.search);
  if (qs.has('auto')) { G.diff = +(qs.get('d') ?? 1); await newGame({ blue: [{ def: qs.get('a') || 'vanguard' }], red: [{ def: qs.get('b') || 'beta' }], diff: G.diff, auto: true }); return; }
  // 메뉴
  document.querySelectorAll('#diff button').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('#diff button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); G.diff = +b.dataset.d; }));
  let busy = false;
  const start = async (cfg) => { if (busy) return; busy = true; const sb = $('startb'); sb.textContent = '불러오는 중…'; try { await newGame(cfg); } finally { busy = false; sb.textContent = '게임 시작'; } };
  $('startb').addEventListener('click', () => { ac(); AC && AC.resume && AC.resume(); start(makeCfg()); });
  $('again').addEventListener('click', () => { $('end').classList.remove('show'); const c = G.lastCfg; c.red[0].def = PICK.opp === 'random' ? HERO_KEYS[Math.floor(Math.random() * HERO_KEYS.length)] : c.red[0].def; start(c); });
  const toMenu = () => { G.running = false; G.paused = true; $('end').classList.remove('show'); $('pause').classList.remove('show'); $('shop').classList.remove('show'); $('hud').classList.add('off'); $('menu').classList.add('show'); clearGame(); };
  $('tomenu').addEventListener('click', toMenu); $('quit').addEventListener('click', toMenu);
  $('resume').addEventListener('click', () => togglePause(false));
  $('pausb').addEventListener('click', () => togglePause(true));
  initItemUI();
  $('shopb').addEventListener('click', () => toggleShop());
  $('shopclose').addEventListener('click', () => toggleShop(false));
  $('qual').addEventListener('click', () => { Q.level = (Q.level + 1) % 3; applyQuality(); banner('화질: ' + ['낮음', '보통', '높음'][Q.level], '#fff'); });
  $('startb').disabled = true; $('startb').textContent = '캐릭터 불러오는 중…';
  const thumbs = await makeThumbs(); buildPickUI(thumbs);
  $('startb').disabled = false; $('startb').textContent = '게임 시작';
}
boot().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', '<pre style="position:fixed;left:8px;top:8px;color:#f88;z-index:99">' + (e && e.stack || e) + '</pre>'); });
