import { $ } from '../util/dom.js';
import { G } from '../core/state.js';
import { MAX_LV, canLearn, skMana, skS, xpNeed } from '../units/Hero.js';
import { updateItemUI } from './ShopUI.js';
import { fmtT } from '../combat/Combat.js';
import { BLUE, RED } from '../util/constants.js';
import { inFountain } from '../heroes/Skills.js';
import { drawMini } from '../render/UICanvas.js';
import { isRooted, slowSum } from '../units/StatusEffects.js';
import { SL_MAX, isSilenced } from '../heroes/harinKit.js';

export let bannerT = 0;
export function banner(text, color = '#fff') {
  const b = $('banner'); b.textContent = text; b.style.color = color; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

/* ------------------------------ HUD ------------------------------ */
export const hudCache = {};
export function setTxt(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
export function updateHud() {
  const h = G.player || G.heroes[0]; if (!h) return;
  setTxt('lv', h.level); setTxt('hname', h.name + (G.player ? '' : ' (관전)'));
  const hb = $('hpbar'); hb.firstChild.style.width = (h.hp / h.maxhp * 100) + '%'; hb.classList.toggle('low', h.hp / h.maxhp < 0.3);
  hb.lastChild.textContent = Math.ceil(h.hp) + (h.shield > 0 ? ' +' + Math.ceil(h.shield) : '') + ' / ' + h.maxhp;
  const mb = $('mpbar'); mb.firstChild.style.width = (h.mp / h.maxmp * 100) + '%'; mb.lastChild.textContent = Math.ceil(h.mp) + ' / ' + h.maxmp;
  $('xpbar').firstChild.style.width = (h.level >= MAX_LV ? 100 : h.xp / xpNeed(h.level) * 100) + '%';
  setTxt('gold', '● ' + Math.floor(h.gold)); updateItemUI();
  setTxt('tm', fmtT(G.t));
  const kb = G.heroes.filter((x) => x.team === BLUE).reduce((a, x) => a + x.kills, 0), kr = G.heroes.filter((x) => x.team === RED).reduce((a, x) => a + x.kills, 0);
  setTxt('sb', kb); setTxt('sr', kr);
  for (let i = 0; i < 4; i++) {
    const b = $('b' + i), cd = h.cd[i], rk = h.rank[i];
    b.querySelector('.cd').style.height = cd > 0 ? (cd / (h.cdMax[i] || 1) * 100) + '%' : '0';
    b.classList.toggle('locked', rk === 0);
    const lrn = canLearn(h, i); const up = b.querySelector('.up'); if (up) up.classList.toggle('show', !!G.player && lrn);
    const pips = '●'.repeat(rk) + '○'.repeat(skS(h, i).max - rk); if (b.__pv !== pips) { b.__pv = pips; b.querySelector('.rk').textContent = pips; }
    if (!b.__ct) b.__ct = b.querySelector('.ct');
    const ctxt = cd > 0 && !(i === 3 && h.link) ? (cd > 9.9 ? String(Math.ceil(cd)) : cd.toFixed(1)) : '';
    if (b.__ctv !== ctxt) { b.__ctv = ctxt; b.__ct.textContent = ctxt; }
    b.classList.toggle('nomana', rk > 0 && h.mp < skMana(h, i) && cd <= 0);
    const rc2 = (i === 3 && (!!h.missile || !!h.link)); b.classList.toggle('recast', rc2); const nmv = rc2 ? (i === 3 ? (h.missile ? '폭파!' : '연결 해제') : '') : skS(h, i).name; if (b.__nm !== nmv) { b.__nm = nmv; b.querySelector('.nm').textContent = nmv; }
  }
  const inF = inFountain(h, h.team); const canShop = inF || h.dead; $('shopb').classList.toggle('pulse', canShop && h.gold >= 300); if (h.inv.length) $('shopnudge').classList.remove('show'); $('shopb').classList.toggle('dim', !canShop);
  const dm = $('deadmsg'); if (h.dead) { dm.style.display = 'block'; dm.textContent = '부활까지 ' + Math.ceil(h.respawn) + '초'; } else dm.style.display = 'none';
  $('rcl').style.opacity = h.dead ? 0.4 : 1;
  updateFxBar(h); drawMini();
}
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
  update() { updateHud(); }
  banner(text, color) { banner(text, color); }
}
