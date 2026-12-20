import { G } from '../core/state.js';
import { burst, decal, floater } from '../render/Fx.js';
import { healMul } from '../spells/heal.js';
import { cancelRecall } from './Skills.js';
import { clamp, rnd } from '../util/math.js';
import { HALF_W } from '../util/constants.js';
import { applyStun } from '../units/StatusEffects.js';
import { MAGIC, rk } from './common.js';
import { targetable } from '../world/Queries.js';
import { damage } from '../combat/Combat.js';
import { SND } from '../util/audio.js';
import { clampUnit } from '../units/Unit.js';

/* ---- 하린: 점액 중첩(sl, 0~5) ---- */
export const SL_MAX = 25, SL_HOLD = 4, SL_STEP = 0.2, SL_CONTACT = 3.5, SL_OUT_MAX = 0.25, SL_SLOW_MAX = 0.32, LINK_BREAK = 11, LINK_SPRING = 3, SL_REGEN_CAP = 1.2, SL_AMP_MAX = 1.5;
/** 중첩 n(0~25)에 따른 주는 피해 감소(선형, 최대 35%)와 이동 속도 감소(완만한 곡선, 최대 32%) */
export const slimeOut = (n) => SL_OUT_MAX * (n || 0) / SL_MAX;
/** 하린이 중첩을 쌓은 대상에게 하린이 주는 피해 증가(선형, 25중첩 +60%) */
export const slimeAmp = (n) => SL_AMP_MAX * (n || 0) / SL_MAX;
export const slimeSlow = (u) => SL_SLOW_MAX * Math.pow((u.sl || 0) / SL_MAX, 1.15);
export const isSilenced = (u) => u.silT > 0;
export function addSlime(u, src, n) {
  if (u.type !== 'hero' || u.dead || !src) return;
  const s0 = u.sl; u.slSrc = src; u.slT = G.t; u.slDec = 0; u.sl = Math.min(SL_MAX, s0 + n);
  if (u.sl === s0) return;
  floater(u.x, u.h + 0.9, u.z, '🟢 ' + u.sl + '/' + SL_MAX, '#9ff0c8', true); burst(u.x, 1, u.z, 0x6fe8b0, 6, 3, 0.5);
  if (u.sl >= SL_MAX) { cancelRecall(u); floater(u.x, u.h + 1.3, u.z, '이동기 봉인!', '#6fe8b0', true); decal('ring', u.x, u.z, 0.5, 2.2, 0x4fd8c8, 0.8, 0.9); }
}
export function pullToFront(h, u) {   // Q: 하린 앞으로 끌어당김 (0.3초 기절)
  const dx = u.x - h.x, dz = u.z - h.z, d = Math.hypot(dx, dz) || 1, d0 = 2 + u.r * 0.3; if (d <= d0 + 0.2) return;
  u.pull = { sx: u.x, sz: u.z, tx: h.x + dx / d * d0, tz: h.z + dz / d * d0, t: 0, dur: 0.3 };
  applyStun(u, 0.3, false, h); if (u.type === 'hero') u.airDur = 0;
}
export const harinCC = (h) => h.stunT > 0 || h.rootT > 0 || h.pull || h.airDur > 0;
export function endAtt(h, why) { if (h.att && why && !h.dead) floater(h.x, h.h + 0.6, h.z, why, '#b0f0d0', false); h.att = null; }
export function endLink(h, release) {
  if (!h.link) return; const tg = h.link.tgt; h.link = null; h.cd[3] = h.cdMax[3] = h.skCd(3);
  floater(tg.x, tg.h + 0.6, tg.z, release ? '연결 해제' : '연결 끊김', '#b0f0d0', false); decal('ring', tg.x, tg.z, 0.4, 1.6, 0x4fd8c8, 0.5, 0.7);
}
export function startLink(h, u, r) {
  h.link = { tgt: u, tick: 0, stk: 0.4, cc: 0 }; addSlime(u, h, 1);
  floater(u.x, u.h + 1.2, u.z, '점액 연결!', '#6fe8b0', true); decal('ring', u.x, u.z, 0.5, 2, 0x6fe8b0, 0.7, 0.9); burst(u.x, 1.2, u.z, 0x6fe8b0, 14, 5, 0.6);
}
export function landSwamp(h, x, z, r) {   // E 착지: 작은 피해 + 점액 늪
  const dmg = rk([20, 30, 40, 50, 60], r) + 0.03 * h.maxhp + 0.15 * h.ap;
  for (const u of G.units) { if (u.dead || u.team === h.team || u.structure || !targetable(u)) continue; if (Math.hypot(u.x - x, u.z - z) < 2.4 + u.r * 0.5) damage(h, u, u.type === 'hero' ? dmg : dmg * 0.7, MAGIC); }
  h.swamps.push({ x, z, r: 3, t: 0, dur: 4, rank: r, stk: new Map(), tick: 0, mt: 0 });
  decal('disc', x, z, 3, 3, 0x2fbf80, 4, 0.3); decal('ring', x, z, 3, 3, 0x6fe8b0, 4, 0.5); burst(x, 0.6, z, 0x6fe8b0, 20, 6, 0.7); SND.boom(x); G.shake = Math.max(G.shake, 0.1);
}
export function harinTick(h, dt) {   // 매 프레임(죽어 있어도): 포옹 / 연결 / 늪 / 패시브 회복
  if (h.dead) { h.att = null; if (h.link) endLink(h, true); h.swamps.length = 0; h.slRegen = 0; return; }
  const A = h.att;
  if (A) {
    const tg = A.tgt;
    if (tg.dead || !targetable(tg) || harinCC(h)) endAtt(h, '포옹 끊김');
    else if ((A.t += dt) >= A.dur) endAtt(h);
    else {
      tg.rootT = Math.max(tg.rootT, 0.15); A.tick += dt; A.sec += dt;
      while (A.tick >= 0.5) {
        A.tick -= 0.5; const d = damage(h, tg, (rk([10, 14, 18, 22, 26], A.r) + 0.02 * h.maxhp + 0.15 * h.ap) * 0.5, MAGIC);
        h.hp = Math.min(h.maxhp, h.hp + d * (tg.type === 'hero' ? 0.4 : 0.3) * (1 + h.hsp) * healMul(h)); burst(tg.x, 1.1, tg.z, 0x6fe8b0, 3, 3, 0.4);
      }
      while (A.sec >= 1) { A.sec -= 1; addSlime(tg, h, 1); }
    }
  }
  const L = h.link;
  if (L) {
    const tg = L.tgt, r = h.rank[3], dx = tg.x - h.x, dz = tg.z - h.z, d = Math.hypot(dx, dz) || 1;
    L.cc = (h.stunT > 0 || h.pull || h.airDur > 0) ? L.cc + dt : 0;
    const up = rk([14, 12, 10], r) * dt;
    if (tg.dead || !targetable(tg) || d > LINK_BREAK || L.cc > 1 || h.mp < up) endLink(h, false);
    else {
      h.mp -= up;
      if (d > LINK_SPRING) { const mv = Math.min((d - LINK_SPRING) * rk([1.1, 1.4, 1.7], r) * dt, d - LINK_SPRING); tg.x -= dx / d * mv; tg.z -= dz / d * mv; clampUnit(tg); }
      h.hp = Math.min(h.maxhp, h.hp + h.maxhp * rk([0.01, 0.013, 0.016], r) * dt * (1 + h.hsp) * healMul(h));
      L.tick += dt; L.stk -= dt;
      while (L.tick >= 0.5) { L.tick -= 0.5; damage(h, tg, (rk([5, 7, 9], r) + 0.008 * h.maxhp + 0.05 * h.ap) * 0.5, MAGIC); }
      if (L.stk <= 0) { L.stk += 0.8; addSlime(tg, h, 1); }
    }
  }
  for (let i = h.swamps.length - 1; i >= 0; i--) {
    const s = h.swamps[i]; s.t += dt; if (s.t >= s.dur) { h.swamps.splice(i, 1); continue; }
    const amt = rk([0.25, 0.3, 0.35, 0.4, 0.45], s.rank); s.tick += dt; s.mt += dt; const dotTick = s.mt >= 0.5; if (dotTick) s.mt -= 0.5;
    let nm = 0;
    for (const u of G.units) {
      if (u.dead || u.team === h.team || u.structure || !targetable(u) || Math.hypot(u.x - s.x, u.z - s.z) > s.r + u.r * 0.3) continue;
      if (u.fslowT <= 0 || amt >= u.fslow) { u.fslow = amt; u.fsrc = h; } u.fslowT = 0.25;
      if (u.type === 'hero') { const a = (s.stk.get(u.id) ?? 0.6) + dt; if (a >= 0.8) { s.stk.set(u.id, a - 0.8); addSlime(u, h, 1); } else s.stk.set(u.id, a); }
      else if (u.type === 'minion') { nm++; if (dotTick) damage(h, u, (rk([12, 17, 22, 27, 32], s.rank) + 0.015 * h.maxhp + 0.1 * h.ap) * 0.5, MAGIC); }
    }
    if (nm) { nm = Math.min(6, nm); h.mp = Math.min(h.maxmp, h.mp + 1.5 * nm * dt); h.hp = Math.min(h.maxhp, h.hp + h.maxhp * 0.0015 * nm * healMul(h) * dt); }
    if (s.tick >= 0.5) { s.tick -= 0.5; decal('ring', s.x, s.z, s.r * 0.6, s.r, 0x6fe8b0, 0.6, 0.4); burst(s.x + rnd(-2, 2), 0.4, s.z + rnd(-2, 2), 0x6fe8b0, 2, 2, 0.6, 0.8); }
  }
  // 패시브: 둔화시킨 적 비례 회복 + 5중첩 영웅 근접 회복
  let sum = 0, near = false;
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.structure) continue; const hero = u.type === 'hero';
    let f = 0; if (hero && u.sl > 0 && u.slSrc === h) f += slimeSlow(u); if (u.fslowT > 0 && u.fsrc === h) f += u.fslow;
    if (f > 0) sum += Math.min(1, f);   // 영웅·미니언 동일 가중 (계수를 0.015→0.005로 낮춘 만큼 미니언 몫은 그대로)
    if (hero && u.sl >= SL_MAX && u.slSrc === h && Math.hypot(u.x - h.x, u.z - h.z) < 4) near = true;
  }
  h.slRegen = 0.002 * Math.min(SL_REGEN_CAP, sum) + (near ? 0.002 + 0.0001 * h.level : 0);
  if (h.slRegen > 0) h.hp = Math.min(h.maxhp, h.hp + h.maxhp * h.slRegen * healMul(h) * dt);
}
