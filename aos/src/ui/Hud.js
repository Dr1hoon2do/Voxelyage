import { clamp } from '../util/math.js';
import { $ } from '../util/dom.js';
import { G, ref } from '../core/state.js';
import { MAX_LV, canLearn, skMana, skS, xpNeed } from '../units/Hero.js';
import { updateItemUI } from './ShopUI.js';
import { updateSpellHud } from './SpellUI.js';
import { fmtT } from '../combat/Combat.js';
import { BLUE, RED } from '../util/constants.js';
import { inFountain } from '../heroes/Skills.js';
import { drawMini, ghostStep } from '../render/UICanvas.js';
import { isRooted, slowSum } from '../units/StatusEffects.js';
import { SL_MAX, isSilenced } from '../heroes/harinKit.js';

export let bannerT = 0;
export function banner(text, color = '#fff') {
  const b = $('banner'); b.textContent = text; b.style.color = color; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

/* ------------------------------ HUD ------------------------------ */
export const hudCache = {};
export function setTxt(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
/* DOM 요소 참조 캐시 + 값이 바뀔 때만 쓰기 (프레임마다 getElementById/querySelector/style 쓰기를 하지 않는다) */
const el = {};
const E = (id) => el[id] || (el[id] = $(id));
const wr = (key, v, fn) => { if (hudCache[key] !== v) { hudCache[key] = v; fn(); } };
const SK = [];   // 스킬 버튼별 하위 요소 캐시
const skEls = (i) => SK[i] || (SK[i] = (() => { const b = E('b' + i); return { b, cd: b.querySelector('.cd'), up: b.querySelector('.up'), rk: b.querySelector('.rk'), ct: b.querySelector('.ct'), nm: b.querySelector('.nm') }; })());
const pct = (v) => Math.round(v * 1000) / 10 + '%';   // 0.1% 단위로 양자화 (너비 문자열이 같으면 쓰지 않는다)
const HG = {};
export function updateHud(dt = 0.016) {
  const G = ref.game.state, h = G.player || G.heroes[0]; if (!h) return;
  setTxt('lv', h.level); setTxt('hname', h.name + (G.player ? '' : ' (관전)'));
  const hb = E('hpbar'), hpw = pct(h.hp / h.maxhp);
  wr('hpw', hpw, () => { hb.firstChild.style.width = hpw; });
  const hf = clamp(h.hp / h.maxhp, 0, 1), gf = ghostStep(HG, hf, dt), gl = pct(hf), gw = pct(Math.max(0, gf - hf)), sw = pct(h.shield > 0 ? Math.min(1 - hf, h.shield / h.maxhp) : 0);   // 잔상(흰주황) + 보호막(하늘색) 구간
  wr('hgl', gl + gw, () => { hb.children[1].style.left = gl; hb.children[1].style.width = gw; }); wr('hsl', gl + sw, () => { hb.children[2].style.left = gl; hb.children[2].style.width = sw; }); wr('hplow', h.hp / h.maxhp < 0.3, (v) => hb.classList.toggle('low', hudCache.hplow));
  wr('hpt', Math.ceil(h.hp) + (h.shield > 0 ? ' +' + Math.ceil(h.shield) : '') + ' / ' + h.maxhp, () => { hb.lastChild.textContent = hudCache.hpt; });
  const mb = E('mpbar'), mpw = pct(h.mp / h.maxmp);
  wr('mpw', mpw, () => { mb.firstChild.style.width = mpw; }); wr('mpt', Math.ceil(h.mp) + ' / ' + h.maxmp, () => { mb.lastChild.textContent = hudCache.mpt; });
  const xw = h.level >= MAX_LV ? '100%' : pct(h.xp / xpNeed(h.level)); wr('xpw', xw, () => { E('xpbar').firstChild.style.width = xw; });
  setTxt('gold', '● ' + Math.floor(h.gold)); updateItemUI();
  setTxt('tm', fmtT(G.t));
  let kb = 0, kr = 0; for (const x of G.heroes) { if (x.team === BLUE) kb += x.kills; else if (x.team === RED) kr += x.kills; }
  setTxt('sb', kb); setTxt('sr', kr);
  for (let i = 0; i < 4; i++) {
    const S = skEls(i), cd = h.cd[i], rk = h.rank[i];
    wr('cdh' + i, cd > 0 ? pct(cd / (h.cdMax[i] || 1)) : '0', () => { S.cd.style.height = hudCache['cdh' + i]; });
    wr('lock' + i, rk === 0, () => S.b.classList.toggle('locked', hudCache['lock' + i]));
    wr('up' + i, !!G.player && canLearn(h, i), () => { if (S.up) S.up.classList.toggle('show', hudCache['up' + i]); });
    const pips = '●'.repeat(rk) + '○'.repeat(skS(h, i).max - rk); if (S.b.__pv !== pips) { S.b.__pv = pips; S.rk.textContent = pips; }
    const ctxt = cd > 0 && !(i === 3 && h.link) ? (cd > 9.9 ? String(Math.ceil(cd)) : cd.toFixed(1)) : '';
    if (S.b.__ctv !== ctxt) { S.b.__ctv = ctxt; S.ct.textContent = ctxt; }
    wr('nomana' + i, rk > 0 && h.mp < skMana(h, i) && cd <= 0, () => S.b.classList.toggle('nomana', hudCache['nomana' + i]));
    const rc2 = (i === 3 && (!!h.missile || !!h.link)); wr('recast' + i, rc2, () => S.b.classList.toggle('recast', hudCache['recast' + i]));
    const nmv = rc2 ? (i === 3 ? (h.missile ? '폭파!' : '연결 해제') : '') : skS(h, i).name; if (S.b.__nm !== nmv) { S.b.__nm = nmv; S.nm.textContent = nmv; }
  }
  updateSpellHud(h);
  const inF = inFountain(h, h.team), canShop = inF || h.dead;
  wr('shpulse', canShop && h.gold >= 300, () => E('shopb').classList.toggle('pulse', hudCache.shpulse)); wr('shdim', !canShop, () => E('shopb').classList.toggle('dim', hudCache.shdim));
  if (h.inv.length) wr('nudge', 1, () => E('shopnudge').classList.remove('show'));
  const dm = E('deadmsg'); if (h.dead) { wr('dead', 'block', () => { dm.style.display = 'block'; }); wr('deadt', '부활까지 ' + Math.ceil(h.respawn) + '초', () => { dm.textContent = hudCache.deadt; }); } else wr('dead', 'none', () => { dm.style.display = 'none'; });
  wr('rcl', h.dead ? 0.4 : 1, () => { E('rcl').style.opacity = hudCache.rcl; });
  updateFxBar(h);
  const now = performance.now(); if (now - miniT >= MINI_MS) { miniT = now; drawMini(); }   // 미니맵은 ~15Hz 로만 다시 그린다
}
let miniT = -1e9; const MINI_MS = 66;
export const resetHudCache = () => { delete HG.f; for (const k in hudCache) delete hudCache[k]; miniT = -1e9; };
export function fxList(u) {
  const a = [];
  if (u.stunT > 0) a.push([u.airDur > 0 ? '⬆' : '💫', 1, u.stunT]);
  if (isRooted(u)) a.push(['⛓', 1, u.rootT]);
  if (isSilenced(u)) a.push(['🤐', 1, u.silT]);
  if (u.sl > 0) a.push(['🟢' + u.sl, 1, 0]);
  if (u.sl >= SL_MAX) a.push(['🚫', 1, 0]);
  if (u.att) a.push(['🍯', 0, 0]);
  if (u.link) a.push(['🔗', 0, 0]);
  if (slowSum(u) > 0) a.push(['❄', 1, 0]);
  if (u.shield > 0) a.push(['🛡', 0, u.shieldT || 0]);
  if (u.drT > 0) a.push(['🔰', 0, u.drT]);
  if (u.asbT > 0) a.push(['⏩', 0, u.asbT]);
  if (u.msb.length) a.push(['👟', 0, 0]);
  if (u.bfMana > G.t) a.push(['💧', 0, u.bfMana - G.t]);
  if (u.bfPow > G.t) a.push(['🔥', 0, u.bfPow - G.t]);
  return a;
}
export function updateFxBar(h) {
  const l = h.dead ? [] : fxList(h), key = l.map((x) => x[0] + x[1] + (x[2] > 0 ? Math.ceil(x[2]) : '')).join('|');
  if (hudCache.fx === key) return; hudCache.fx = key;
  $('fxbar').innerHTML = l.map((x) => `<div class="fx ${x[1] ? 'bad' : 'good'}">${x[0]}${x[2] > 0 ? `<small style="font-size:.6em;margin-left:2px">${Math.ceil(x[2])}</small>` : ''}</div>`).join('');
}

export class Hud {
  constructor(game) { this.game = game; }
  update(dt) { updateHud(dt); }
  banner(text, color) { banner(text, color); }
}
