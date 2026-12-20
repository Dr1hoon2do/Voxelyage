import { G, ST } from '../core/state.js';
import { burst, decal } from '../render/Fx.js';
import { damage } from '../combat/Combat.js';
import { applySlow } from '../units/StatusEffects.js';
import { targetable } from '../world/Queries.js';
import { healMul } from '../spells/heal.js';

/* ---- 아이템 고유 효과 (최상위 아이템) ----
   h.fx[id] 플래그(Hero.recalc가 인벤토리에서 생성) + h.fxN. 훅: itemPre(damage 직전) / itemHit(damage 직후) / itemCast(스킬 발동) / itemKill(미니언 처치) / itemTick(영웅 매 틱).
   추가 피해는 opt.fx = 1 (재귀·카운트 제외), 마법 피해는 opt.type = 'magic' 으로 표시한다. */
export const healU = (u, a) => { u.hp = Math.min(u.maxhp, u.hp + a * (1 + (u.hsp || 0)) * healMul(u)); };
export function gainShield(u, amt, dur) {
  amt *= 1 + (u.hsp || 0); u.shield += amt; u.shieldT = Math.max(u.shieldT, dur);
  if (u.fx && u.fx.l_guardrune) u.hp = Math.min(u.maxhp, u.hp + amt * 0.3 * healMul(u));   // 수호 룬 갑옷: 보호막을 얻을 때 체력도 회복 (30%)
}
/** 같은 태그의 둔화는 갱신만 한다 (중복 합산 방지) */
export function fxSlow(u, amt, t, src, tag) {
  if (u.structure || u.dead) return;
  const e = u.slows.find((x) => x.tag === tag); if (e) { e.amt = amt * (1 - (u.slowRes || 0)); e.t = Math.max(e.t, t); return; }
  applySlow(u, amt, t, src); const l = u.slows[u.slows.length - 1]; if (l && l.src === src && !l.tag) l.tag = tag;
}
export function itemPre(src, tgt, raw, opt) {
  if (tgt.walled > G.t) raw *= 0.8;   // 성벽 깃발: 아군 미니언 받는 피해 -20%
  if (tgt.shredT > G.t && opt.type !== 'magic' && opt.type !== 'true' && !opt.pure) {   // 쐐기 도끼: 방어력 감소 = 실효 방어력 보정
    const A = Math.max(0, tgt.armor * (src && src.armorPen ? 1 - src.armorPen : 1));
    raw *= (100 + A) / (100 + A * (1 - 0.1 * tgt.shred));
  }
  return raw;
}
export function itemHit(src, tgt, d, opt) {
  const t = G.t, tf = tgt.fx;
  if (tf && opt.type === 'magic' && tf.l_oath) tgt.oathT = t + 3;   // 서약의 부적
  if (opt.fx) return;
  const sf = src && src.fx;
  if (sf && src.type === 'hero') {
    if (ST.statBasic) {
      if (sf.l_storm) { src.stN = src.stTgt === tgt && t - src.stT < 3 ? Math.min(6, src.stN + 1) : 0; src.stTgt = tgt; src.stT = t; }
      if (sf.l_axe && (src.axN = (src.axN || 0) + 1) % 3 === 0) { tgt.shred = Math.min(3, (tgt.shredT > t ? tgt.shred : 0) + 1); tgt.shredT = t + 6; }
      if (sf.l_champion) { src.chN = Math.min(5, (src.chT > t ? src.chN : 0) + 1); src.chT = t + 5; }
      if (sf.l_magicblade && !tgt.structure && (t >= (src.mbCd || 0) || src.mbNext)) {
        const n = src.mbNext ? 2 : 1; src.mbNext = false; src.mbCd = t + 2;
        for (let i = 0; i < n; i++) damage(src, tgt, 25 + 0.5 * src.ap, { type: 'magic', fx: 1, quiet: i });
      }
    } else if (!opt.thorn && !tgt.structure) {   // 스킬 적중
      if (sf.l_thunder && (src.thN = (src.thN || 0) + 1) >= 3 && t >= (src.thCd || 0)) {
        src.thN = 0; src.thCd = t + 3;
        for (const u of G.units) if (u.team === tgt.team && !u.dead && !u.structure && targetable(u) && Math.hypot(u.x - tgt.x, u.z - tgt.z) < 3 + u.r * 0.6) { damage(src, u, 40 + 0.6 * src.ap, { type: 'magic', fx: 1 }); fxSlow(u, 0.25, 1, src, 'thunder'); }
        decal('ring', tgt.x, tgt.z, 0.6, 3.4, 0xffe27a, 0.5, 0.6); burst(tgt.x, 1.2, tgt.z, 0xffe27a, 12, 6, 0.5);
      }
      if (sf.l_runeshield && tgt.hp > 0) fxSlow(tgt, Math.min(0.35, 0.2 + 0.0005 * src.ap), 1.5, src, 'rune');
    }
  }
  if (tf && tgt.type === 'hero') {
    if (tf.l_moon && tgt.hp > 0 && tgt.hp < tgt.maxhp * 0.3 && t >= (tgt.moonCd || 0)) { tgt.moonCd = t + 60; gainShield(tgt, 80 + 1.2 * tgt.ap, 3); }
    if (tf.l_guardrune && tgt.hp > 0 && t >= (tgt.grCd || 0)) { tgt.grCd = t + 14; gainShield(tgt, 40 + 0.5 * tgt.ap + 0.03 * tgt.maxhp, 3); }
    if (tf.l_thornaxe) {
      tgt.taN = Math.min(8, (tgt.taT > t ? tgt.taN : 0) + 1); tgt.taT = t + 4;
      if (src && !src.structure && !src.dead && opt.type !== 'magic' && opt.type !== 'true' && !opt.thorn) damage(tgt, src, d * 0.15, { pure: true, thorn: true, fx: 1, quiet: 1 });
    }
  }
}
export function itemCast(h) {
  const f = h.fx;
  if (f.l_fuse) for (const u of G.units) if (u.type === 'minion' && u.team !== h.team && !u.dead && Math.hypot(u.x - h.x, u.z - h.z) < 5) { u.burnT = 3; u.burnDps = 6 + 0.25 * h.ap; u.burnSrc = h; u.burnTk = u.burnTk > 0 ? u.burnTk : 0.5; }
  if (f.l_clock) h.clockT = G.t + 3;
  if (f.l_magicblade) h.mbNext = true;
}
export function itemKill(h) {
  const f = h.fx;
  if (f.l_pioneer) h.pioT = G.t + 3;
  if (f.l_scythe) { healU(h, 20 + 0.015 * h.maxhp); h.mp = Math.min(h.maxmp, h.mp + 12); }
}
/** 화상(화염 도화선) 틱: StatusEffects.tickStatus에서 호출 */
export function burnTick(u, dt) {
  u.burnT -= dt;
  if ((u.burnTk -= dt) <= 0) { u.burnTk = 0.5; damage(u.burnSrc, u, u.burnDps * 0.5, { type: 'magic', fx: 1, quiet: 1 }); }
}
export function itemTick(h, dt) {
  const f = h.fx, t = G.t;
  if ((h.auraT = (h.auraT || 0) - dt) <= 0 && (f.l_banner || f.l_ember || f.l_citadel)) {
    h.auraT = 0.5;
    for (const u of G.units) {
      if (u.dead) continue;
      const d = Math.hypot(u.x - h.x, u.z - h.z);
      if (u.team === h.team) { if (f.l_banner && u.type === 'minion' && d < 6) u.walled = t + 0.8; continue; }
      if (u.structure || !targetable(u) || d > 3.5 + u.r * 0.6) continue;
      if (f.l_citadel) u.chillT = t + 0.8;
      if (f.l_ember) damage(h, u, 0.5 * (0.01 * u.maxhp + 0.03 * h.armor) * (u.type === 'minion' ? 2 : 1), { type: 'magic', fx: 1, quiet: 1 });
    }
  }
  h.fxAs = (h.pioT > t ? 0.2 : 0) + (f.l_storm && t - (h.stT || -9) < 3 ? 0.05 * (h.stN || 0) : 0) + (h.clockT > t ? 0.25 : 0) + (f.l_thornaxe && h.taT > t ? 0.04 * h.taN : 0);
  if (f.l_undying || f.l_champion) {
    const lost = f.l_undying ? 0.4 * (1 - h.hp / h.maxhp) : 0;
    h.armor = h.armorB * (1 + lost + (f.l_champion && h.chT > t ? 0.03 * h.chN : 0)); h.mr = h.mrB * (1 + lost);
  }
  if (f.l_oath) h.ap = h.apB * (h.oathT > t ? 1.15 : 1);
}
