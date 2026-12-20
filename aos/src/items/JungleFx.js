import { G } from '../core/state.js';
import { ITEM } from './items.js';
import { floater } from '../render/Fx.js';
import { gainShield, healU } from './ItemFx.js';

/* ---- 정글 아이템 효과 (몬스터 피해/처치 보상은 stats jg*, 여기는 처치 훅·충전·진화) ----
   충전 h.jgN = 정글 업그레이드 라인(meta.evolve)을 가진 동안 센 몬스터 처치 + 강타 사용 횟수. 임계 n 에 닿으면 그 슬롯이 evolve.to 로 바뀐다(무료, 골드로 조합해도 된다). */
export function jungleCharge(h) {
  const inv = h.inv, i = inv.findIndex((id) => ITEM[id].evolve); if (i < 0) return;
  h.jgN = (h.jgN || 0) + 1;
  const ev = ITEM[inv[i]].evolve;
  if (h.jgN >= ev.n) { inv[i] = ev.to; h.recalc(); if (h === G.player) h.game.hud.banner(ITEM[ev.to].name + ' 으로 진화!', '#ffe27a'); }
}
/** 몬스터 처치(영웅 kh): 체력/마나 회복, 추가 골드, 충전, 최상위 효과 */
export function jungleKill(h, m) {
  if (h.jgHeal) healU(h, h.jgHeal); if (h.jgMana) h.mp = Math.min(h.maxmp, h.mp + h.jgMana);
  if (h.jgGold) { h.game.combat.giveGold(h, h.jgGold); floater(m.x, m.h + 1.4, m.z, '+' + h.jgGold, '#ffd24a', false); }
  jungleCharge(h);
  if (h.fx.l_jking) { const e = h.msb.find((x) => x.tag === 'jk'); if (e) e.t = 2.5; else h.msb.push({ amt: 0.25, t: 2.5, tag: 'jk' }); }
  if (h.fx.l_jwarden) gainShield(h, 60 + 0.06 * h.maxhp, 4);
}
