import { G } from '../core/state.js';
import { burst, decal, floater } from '../render/Fx.js';
import { SND } from '../util/audio.js';
import { MAGIC, rk } from './common.js';
import { targetable } from '../world/Queries.js';
import { damage } from '../combat/Combat.js';
import { applySlow, applyStun } from '../units/StatusEffects.js';
import { healU } from '../items/ItemFx.js';
import { invSum } from '../items/Inventory.js';
import { clampMap } from '../world/Lane.js';
import { rndFx } from '../util/math.js';

/* ---- 루미나(서포터 여사제): 천벌 예약(strikes) · 성역 장판(zones) · 강화 보호막(wBuf) ---- */
export const LUM = 0xffe08a, COMBAT_T = 4, P_MS = 0.2, P_CDR = 12, W_T = 4;
export const lumOf = (h) => h.lum || (h.lum = { strikes: [], zones: [] });
export const inCombat = (h) => G.t - Math.max(h.lastDmgT, h.lastDealT) < COMBAT_T;

/** 조준점(tx,tz)에 가장 가까운 사거리 안 아군(자신 포함). 없으면 자신 */
export function pickAlly(h, c, rng) {
  let b = h, bd = 1e9;
  for (const u of G.heroes) { if (u.team !== h.team || u.dead || Math.hypot(u.x - h.x, u.z - h.z) > rng + 0.5) continue; const d = Math.hypot(u.x - c.tx, u.z - c.tz); if (d < bd) { bd = d; b = u; } }
  return b;
}
/** 탭 시전(조준 없음): 사거리 안에서 체력 비율이 가장 낮은 아군 */
export function lowAlly(h, rng) {
  let b = h, bs = h.hp / h.maxhp;
  for (const u of G.heroes) { if (u.team !== h.team || u.dead || Math.hypot(u.x - h.x, u.z - h.z) > rng + 0.5) continue; const p = u.hp / u.maxhp; if (p < bs) { bs = p; b = u; } }
  return b;
}
const foesIn = (h, x, z, r) => G.units.filter((u) => !u.dead && u.team !== h.team && !u.structure && targetable(u) && Math.hypot(u.x - x, u.z - z) < r + u.r * 0.5);

export function castStrike(h, c) {
  const r = 2.2; lumOf(h).strikes.push({ x: c.tx, z: c.tz, t: 0, dur: 1, r, rank: c.r });
  decal('ring', c.tx, c.tz, r, r, LUM, 1.05, 0.8); decal('disc', c.tx, c.tz, 0.3, r, LUM, 1, 0.3); SND.q(h.x);
}
export function castWard(h, c) {
  const u = pickAlly(h, c, 7), sh = rk([70, 100, 130, 160, 190], c.r) + 0.5 * h.ap;
  u.shield += sh * (1 + (u.hsp || 0)); u.shieldT = Math.max(u.shieldT, W_T);
  u.wBuf = { until: G.t + W_T, src: h, flat: rk([25, 40, 55, 70, 85], c.r) + 0.3 * h.ap, pct: rk([0.04, 0.05, 0.06, 0.07, 0.08], c.r), hitT: 0 };
  floater(u.x, u.h + 0.9, u.z, '가호!', '#ffe9a8', true); decal('ring', u.x, u.z, 0.5, 2, LUM, 0.7, 0.8); burst(u.x, 1.4, u.z, LUM, 12, 4, 0.6); SND.shield(u.x);
}
export function castSanctum(h, c) {
  const r = 3.2; lumOf(h).zones.push({ x: c.tx, z: c.tz, r, t: 0, dur: 4.5, rank: c.r, mt: 0, rt: 0 });
  decal('disc', c.tx, c.tz, r, r, LUM, 4.5, 0.22); decal('ring', c.tx, c.tz, r, r, LUM, 4.5, 0.6); burst(c.tx, 0.6, c.tz, LUM, 16, 5, 0.7); SND.boom(c.tx);
}
export function castWave(h, c) {
  const a = pickAlly(h, c, 7), r = 5, dmg = rk([120, 190, 260], c.r) + 0.6 * h.ap;
  for (const u of foesIn(h, a.x, a.z, r)) {
    damage(h, u, dmg, MAGIC); if (u.dead) continue;
    const dx = u.x - a.x, dz = u.z - a.z, d = Math.hypot(dx, dz) || 1, p = clampMap({ x: u.x + dx / d * 3.5, z: u.z + dz / d * 3.5 }, 1);
    u.pull = { sx: u.x, sz: u.z, tx: p.x, tz: p.z, t: 0, dur: 0.3 }; applyStun(u, 0.3, false); applySlow(u, 0.4, 2.4, h); burst(u.x, 1, u.z, LUM, 8, 5, 0.5);
  }
  decal('ring', a.x, a.z, 0.5, r, LUM, 0.6, 0.9); decal('disc', a.x, a.z, r, r, LUM, 0.5, 0.3); burst(a.x, 0.8, a.z, LUM, 28, 9, 0.7); SND.boom(a.x); G.shake = Math.max(G.shake, 0.25);
}

/** 강화 보호막: 지속 안의 첫 적중(평타/스킬; 같은 순간의 다중 적중 포함)에 최대 체력 비례 + 고정 마법 피해. Combat.damage 끝에서 호출 */
export function wHit(src, tgt, opt) {
  let b = src.wBuf;
  if (b) { if (G.t > b.until) { src.wBuf = null; return; } } else if (!(b = src.wLast) || G.t - b.hitT > 0.05) return;
  if (opt.fx || opt.thorn || opt.quiet || tgt.structure || tgt.team === src.team) return;
  if (src.wBuf) { src.wBuf = null; src.wLast = b; b.hitT = G.t; }
  damage(src, tgt, b.flat + Math.min(b.pct * tgt.maxhp, tgt.type === 'hero' ? 1e9 : 200), { type: 'magic', fx: 1 });
  floater(tgt.x, tgt.h + 0.9, tgt.z, '강타!', '#ffe9a8', false); burst(tgt.x, 1.2, tgt.z, LUM, 10, 5, 0.5);
}

/** 패시브: 비전투 이동 속도 / 전투 스킬 가속 (Hero.tick 에서 매 프레임) */
export function lumPassive(h) {
  const fight = inCombat(h); let e = h.msb.find((x) => x.tag === 'lp');
  if (!e) h.msb.push(e = { amt: 0, t: 1, tag: 'lp' });
  e.t = 1; e.amt = fight ? 0 : P_MS; h.cdr = invSum(h.inv).cdr + (fight ? P_CDR : 0);
}

export function lumTick(h, dt) {   // 매 프레임(죽어 있어도): 천벌 낙하 / 성역 장판
  const L = lumOf(h); if (h.dead) { L.strikes.length = 0; L.zones.length = 0; return; }
  for (let i = L.strikes.length - 1; i >= 0; i--) {
    const s = L.strikes[i]; if ((s.t += dt) < s.dur) continue; L.strikes.splice(i, 1);
    const dmg = rk([60, 95, 130, 165, 200], s.rank) + 0.5 * h.ap;
    for (const u of foesIn(h, s.x, s.z, s.r)) { damage(h, u, dmg, MAGIC); if (!u.dead) applySlow(u, 0.35, 1.5, h); }
    decal('beam', s.x, s.z, 1.2, s.r * 0.8, 0xfff2c0, 0.5, 0.8); decal('ring', s.x, s.z, 0.5, s.r * 1.2, 0xffffff, 0.5, 0.9); burst(s.x, 1.5, s.z, LUM, 24, 8, 0.7); SND.boom(s.x); G.shake = Math.max(G.shake, 0.12);
  }
  for (let i = L.zones.length - 1; i >= 0; i--) {
    const z = L.zones[i]; z.t += dt; if (z.t >= z.dur) { L.zones.splice(i, 1); continue; }
    const slow = rk([0.2, 0.25, 0.3, 0.35, 0.4], z.rank), dot = (rk([14, 20, 26, 32, 38], z.rank) + 0.12 * h.ap) * 0.5, reg = rk([0.012, 0.014, 0.016, 0.018, 0.02], z.rank);
    z.mt += dt; z.rt += dt; const tick = z.mt >= 0.5; if (tick) z.mt -= 0.5;
    for (const u of G.heroes) {
      if (u.team !== h.team || u.dead || Math.hypot(u.x - z.x, u.z - z.z) > z.r + u.r * 0.3) continue;
      let e = u.msb.find((x) => x.tag === 'lz'); if (!e) u.msb.push(e = { amt: 0.2, t: 0.3, tag: 'lz' }); e.t = 0.3; healU(u, u.maxhp * reg * dt);
    }
    for (const u of foesIn(h, z.x, z.z, z.r)) {
      if (u.fslowT <= 0 || slow >= u.fslow) { u.fslow = slow; u.fsrc = h; } u.fslowT = 0.25;
      if (tick) damage(h, u, dot, { type: 'magic', fx: 1, quiet: u.type !== 'hero' });
    }
    if (z.rt >= 0.8) { z.rt -= 0.8; decal('ring', z.x, z.z, z.r * 0.5, z.r, LUM, 0.8, 0.4); burst(z.x + rndFx(-z.r, z.r) * 0.5, 0.3, z.z + rndFx(-z.r, z.r) * 0.5, LUM, 2, 2, 0.8, 0.8); }
  }
}
