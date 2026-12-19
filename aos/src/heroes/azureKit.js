import { G, ST } from '../core/state.js';
import { burst, decal, floater } from '../render/Fx.js';
import { SND } from '../util/audio.js';
import { MAGIC, rk } from './common.js';
import { targetable } from '../world/Queries.js';
import { damage } from '../combat/Combat.js';
import { applySlow } from '../units/StatusEffects.js';
import { addProj } from '../combat/Projectiles.js';
import { skMana } from '../units/Hero.js';

/* ---- 아즈린(푸른 마법사): '마법의 기운'(R로 2초) · 스킬 뒤 첫 평타 패시브 · 폭발 예약(blasts) ---- */
export const AZ = 0x4aa8ff, AURA_T = 2, Q_RANGE = 8, W_FAST = 0.25, W_SLOW = 1, P_R = 2;
export const azOf = (h) => h.az || (h.az = { aura: 0, p: false, ms: 0, blasts: [], fxT: 0 });
export const hasAura = (h) => azOf(h).aura > 0;
const foesIn = (h, x, z, r) => G.units.filter((u) => !u.dead && u.team !== h.team && !u.structure && targetable(u) && Math.hypot(u.x - x, u.z - z) < r + u.r * 0.5);
const arm = (h) => { azOf(h).p = true; };   // 스킬을 쓰면 다음 평타에 패시브 장전

export function castBolt(h, c) {
  arm(h); const A = azOf(h), far = A.aura > 0, dmg = rk([55, 85, 115, 145, 175], c.r) + 0.55 * h.ap; let n = 0;
  addProj({ line: true, len: 1.6, rad: 0.28, x: h.x + c.dx * 0.8, y: 1.5, z: h.z + c.dz * 0.8, dx: c.dx, dz: c.dz, speed: far ? 30 : 22, range: Q_RANGE * (far ? 2 : 1), width: 0.8, team: h.team, owner: h, color: far ? 0x9fd8ff : AZ,
    onHit: (p, u) => {
      if (n++ === 0) ST.statBasic = true;   // 첫 대상만 적중 시 효과(아이템 onHit/둔화) 적용
      damage(h, u, dmg, MAGIC); ST.statBasic = false; burst(u.x, 1.2, u.z, AZ, 8, 5, 0.5); return n >= 3;
    } });
  SND.q(h.x);
}
export function castBlast(h, c) {
  arm(h); const dur = hasAura(h) ? W_FAST : W_SLOW, r = 2.4;
  azOf(h).blasts.push({ x: c.tx, z: c.tz, t: 0, dur, r, rank: c.r });
  decal('ring', c.tx, c.tz, r, r, AZ, dur + 0.05, 0.8); decal('disc', c.tx, c.tz, 0.3, r, AZ, dur, 0.3); SND.q(h.x);
}
/** 대상 지정: 조준점에 가장 가까운 사거리 안 적(영웅 우선). 없으면 마나/쿨 환급 */
export function castBind(h, c) {
  let t = null, bs = 1e9;
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.structure || !targetable(u) || Math.hypot(u.x - h.x, u.z - h.z) > 7) continue;
    const sc = Math.hypot(u.x - c.tx, u.z - c.tz) + (u.type === 'hero' ? 0 : 3); if (sc < bs) { bs = sc; t = u; }
  }
  if (!t) { h.cd[2] = 1; h.mp += skMana(h, 2); return; }
  arm(h); damage(h, t, rk([60, 90, 120, 150, 180], c.r) + 0.5 * h.ap, MAGIC);
  if (!t.dead) {
    if (hasAura(h)) { t.rootT = Math.max(t.rootT, rk([1, 1.1, 1.2, 1.3, 1.4], c.r)); floater(t.x, t.h + 0.9, t.z, '속박!', '#9fd8ff', false); }
    else applySlow(t, rk([0.35, 0.4, 0.45, 0.5, 0.55], c.r), 2, h);
    decal('ring', t.x, t.z, 0.4, 1.8, AZ, 0.6, 0.8); burst(t.x, 1.2, t.z, AZ, 14, 5, 0.6);
  }
  SND.shield(h.x);
}
export function castAura(h, c) {
  arm(h); const A = azOf(h); A.aura = AURA_T; A.ms = rk([0.5, 0.6, 0.7], c.r);
  decal('ring', h.x, h.z, 0.5, 2.4, AZ, 0.7, 0.8); burst(h.x, 1, h.z, AZ, 18, 5, 0.6); floater(h.x, h.h + 0.9, h.z, '마법의 기운', '#9fd8ff', true); SND.shield(h.x);
}

/** 패시브: 스킬 뒤 첫 평타 → 대상 주변 반경 2: 평타 피해(대상 외) + 주문력 마법 피해, 기운 중이면 둔화 */
export function azPassive(h, t) {
  const A = azOf(h); if (!A.p) return; A.p = false;
  const ex = 14 + 3 * h.level + 0.4 * h.ap, ad = h.ad * (h.adMul || 1), aura = A.aura > 0;
  for (const u of foesIn(h, t.x, t.z, P_R)) {
    if (u !== t) damage(h, u, ad); if (u.dead) continue;
    damage(h, u, ex, MAGIC); if (!u.dead && aura) applySlow(u, 0.3, 1.2, h);
  }
  decal('ring', t.x, t.z, 0.4, P_R, AZ, 0.4, 0.8); burst(t.x, 1.2, t.z, AZ, 10, 5, 0.5);
}

export function azTick(h, dt) {   // 매 프레임(죽어 있어도): 기운 이속 감소 곡선 / 폭발 예약
  const A = azOf(h); if (h.dead) { A.aura = 0; A.p = false; A.blasts.length = 0; }
  let e = h.msb.find((x) => x.tag === 'azr');
  if (A.aura > 0) {
    A.aura = Math.max(0, A.aura - dt);
    if (!e) h.msb.push(e = { amt: 0, t: 1, tag: 'azr' });
    e.t = 1; e.amt = A.ms * A.aura / AURA_T;
    if ((A.fxT -= dt) <= 0) { A.fxT = 0.15; burst(h.x, 0.8, h.z, AZ, 2, 2, 0.5); }
  } else if (e) h.msb.splice(h.msb.indexOf(e), 1);
  for (let i = A.blasts.length - 1; i >= 0; i--) {
    const b = A.blasts[i]; if ((b.t += dt) < b.dur) continue; A.blasts.splice(i, 1);
    const dmg = rk([70, 110, 150, 190, 230], b.rank) + 0.6 * h.ap;
    for (const u of foesIn(h, b.x, b.z, b.r)) { damage(h, u, dmg, MAGIC); if (!u.dead) applySlow(u, 0.3, 1.5, h); }
    decal('beam', b.x, b.z, 1.2, b.r * 0.8, 0x9fd8ff, 0.5, 0.8); decal('ring', b.x, b.z, 0.5, b.r * 1.2, 0xffffff, 0.5, 0.9); burst(b.x, 1.5, b.z, AZ, 22, 8, 0.7); SND.boom(b.x); G.shake = Math.max(G.shake, 0.1);
  }
}
