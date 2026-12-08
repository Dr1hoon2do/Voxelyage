import { ITEM, sellValue } from './items.js';
import { recalc } from '../units/Hero.js';
import { vanguard } from '../heroes/vanguard.js';
import { beta } from '../heroes/beta.js';
import { harin } from '../heroes/harin.js';

export const INV_MAX = 6;
/** 레시피 소모 시뮬레이션: pool(보유 id 배열 복사본)에서 id의 재료를 재귀적으로 소모하고 소모한 id 목록을 돌려준다 */
export function recipeConsume(id, pool) {
  const used = [];
  for (const c of ITEM[id].from) { const i = pool.indexOf(c); if (i >= 0) { pool.splice(i, 1); used.push(c); } else used.push(...recipeConsume(c, pool)); }
  return used;
}
export function buyQuote(h, id) {
  const it = ITEM[id]; if (!it) return { price: 0, consumes: [], slotsAfter: h.inv.length, ok: false, reason: '알 수 없는 아이템' };
  const consumes = recipeConsume(id, h.inv.slice());
  const price = Math.max(0, it.cost - consumes.reduce((a, c) => a + ITEM[c].cost, 0));
  const slotsAfter = h.inv.length - consumes.length + 1;
  let ok = true, reason = '';
  if (slotsAfter > INV_MAX) { ok = false; reason = '인벤토리가 가득 찼습니다'; } else if (h.gold < price) { ok = false; reason = '골드 부족'; }
  return { price, consumes, slotsAfter, ok, reason };
}
export function buyItem(h, id) {
  const q = buyQuote(h, id); if (!q.ok) return false;
  for (const c of q.consumes) h.inv.splice(h.inv.indexOf(c), 1);
  h.gold -= q.price; h.inv.push(id); recalc(h); return true;
}
export function sellItem(h, i) {
  const id = h.inv[i]; if (id === undefined) return false;
  h.inv.splice(i, 1); h.gold += sellValue(id); recalc(h); return true;
}
export const START_BY_HERO = { vanguard: ['dsword', 'dshield', 'dring'], beta: ['dshield', 'dsword', 'dring'], harin: ['dshield', 'dring', 'dsword'] };
export const startItemsFor = (h) => (START_BY_HERO[h.defKey] || START_BY_HERO.vanguard).slice();
/** 인벤토리 합산 (장화 이동속도는 가장 높은 하나만) */
export function invSum(inv) {
  const S = { hp: 0, mp: 0, ad: 0, ap: 0, as: 0, armor: 0, mr: 0, magicPen: 0, ms: 0, hpRegen: 0, mpRegen: 0, lifesteal: 0, omni: 0, armorPen: 0, hsp: 0, slowRes: 0, onHit: 0, onHitSlow: 0, thorns: 0, apMul: 0, oocMs: 0, lowShield: 0 };
  let bootMs = 0;
  for (const id of inv) {
    const it = ITEM[id]; if (!it) continue;
    for (const k in it.stats) { if (k === 'ms' && it.uniq === 'boots') bootMs = Math.max(bootMs, it.stats.ms); else S[k] += it.stats[k]; }
  }
  S.ms += bootMs; return S;
}
