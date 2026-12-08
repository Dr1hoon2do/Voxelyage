import { G, ST } from './state.js';
import { scene } from '../render/Renderer.js';
import { FX, partPool } from '../render/Fx.js';
import { BLUE, RED, TOWER_X, baseX, teamDir } from '../util/constants.js';
import { buildHeroRig } from '../render/RigFactory.js';
import { makeStructure } from '../units/Structure.js';
import { refreshProtection } from '../combat/Combat.js';
import { makeHero } from '../units/Hero.js';
import { $ } from '../util/dom.js';
import { closeSlotPop } from '../ui/ShopUI.js';
import { banner, hudCache } from '../ui/Hud.js';

/* ------------------------------ 게임 시작/종료 ------------------------------ */
export function clearGame() {
  for (const u of G.units) { if (u.obj) scene.remove(u.obj); }
  for (const p of G.projs) scene.remove(p.mesh);
  for (const d of FX.decals) scene.remove(d.mesh);
  for (const p of FX.parts) { scene.remove(p.mesh); partPool.push(p); }
  FX.parts.length = 0; FX.decals.length = 0; FX.floaters.length = 0;
  G.units = []; G.heroes = []; G.projs = []; G.queue = []; G.pending = []; G.towers = [[], []]; G.nexus = [];
}
export async function newGame(cfg) {
  G.running = false; G.lastCfg = cfg;
  const jobs = []; [[BLUE, cfg.blue], [RED, cfg.red]].forEach(([team, list]) => list.forEach((o) => { o.__rig = buildHeroRig(o.def, team); jobs.push(o.__rig); }));
  await Promise.all(jobs);
  clearGame();
  Object.assign(G, { t: 0, waveN: 0, waveT: 9, over: false, winner: null, shake: 0, cfg, diff: cfg.diff ?? G.diff });
  for (const t of [BLUE, RED]) {
    const d = teamDir(t);
    G.towers[t] = [makeStructure(t, 'tower', -d * TOWER_X[0]), makeStructure(t, 'tower', -d * TOWER_X[1])];
    G.nexus[t] = makeStructure(t, 'nexus', baseX(t));
  }
  refreshProtection();
  G.player = null;
  for (const [team, list] of [[BLUE, cfg.blue], [RED, cfg.red]]) {
    for (let i = 0; i < list.length; i++) { const o = list[i]; const h = makeHero(team, o.def, !!o.player && !cfg.auto, i, list.length, await o.__rig); if (o.player && !cfg.auto) G.player = h; }
  }
  const hero = G.player || G.heroes[0];
  for (let i = 0; i < 4; i++) { const b = $('b' + i); b.querySelector('.ic').textContent = hero.def.sk[i].ic; b.querySelector('.nm').textContent = hero.def.sk[i].name; }
  for (const h of G.heroes) if (!h.isPlayer) h.rank = [0, 0, 0, 0];
  G.cam.x = G.player ? G.player.x : baseX(BLUE); G.cam.z = 0;
  $('hud').classList.remove('off'); $('end').classList.remove('show'); $('shop').classList.remove('show'); $('pause').classList.remove('show'); $('menu').classList.remove('show');
  G.paused = false; G.running = true;
  closeSlotPop(); ST.shopSel = null; ST.shopTab = 'rec'; ST.shopFilter = 'all'; hudCache.invKey = null; if (G.player) { $('shopnudge').textContent = '🛒 상점에서 시작 아이템을 사세요'; $('shopnudge').classList.add('show'); }
  banner('스킬 포인트가 있어요! 스킬의 ＋ 버튼을 눌러 배우세요', '#ffe27a');
}
export const DEFAULT_CFG = { blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }] };

