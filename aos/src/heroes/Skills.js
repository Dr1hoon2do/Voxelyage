import { canLearn, skCd, skMana, skS } from '../units/Hero.js';
import { SL_MAX, isSilenced } from './harinKit.js';
import { isRooted } from '../units/StatusEffects.js';
import { nearestFoe } from '../world/Queries.js';
import { clamp } from '../util/math.js';
import { clampMap } from '../world/Lane.js';
import { BLUE, FOUNTAIN_R, HALF_W, LANE_HALF, baseX } from '../util/constants.js';
import { faceTo } from '../combat/Combat.js';
import { G } from '../core/state.js';
import { itemCast } from '../items/ItemFx.js';
import { banner } from '../ui/Hud.js';
import { SND } from '../util/audio.js';

/* ---- 영웅 스킬 ---- */
export function canCast(h, i) { const S = skS(h, i); return !h.dead && h.rank[i] > 0 && h.cd[i] <= 0 && h.mp >= skMana(h, i) && !h.dash && !h.cast && h.stunT <= 0 && !isSilenced(h) && !(S.mv && (isRooted(h) || h.att || h.sl >= SL_MAX)); }
export function aimDir(h, S, dx, dz) {
  if (dx === null || dx === undefined) {
    const rng = S.auto || (S.range || 10) + 1, t = nearestFoe(h, rng, (u) => u.type === 'hero') || nearestFoe(h, rng, (u) => !u.structure) || (S.aim === 'line' && S.range > 10 ? nearestFoe(h, rng) : null);
    if (t) { dx = t.x - h.x; dz = t.z - h.z; } else { dx = Math.sin(h.face); dz = Math.cos(h.face); }
  }
  const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l];
}
export function aimPoint(h, S, dx, dz, power) {
  let tx, tz; const rng = S.range;
  if (dx === null || dx === undefined) {
    const t = nearestFoe(h, rng + 1.5, (u) => u.type === 'hero') || nearestFoe(h, rng, (u) => u.type === 'minion');
    if (t) { tx = t.x + (t.vx || 0) * 0.5; tz = t.z + (t.vz || 0) * 0.5; } else { tx = h.x + Math.sin(h.face) * rng * 0.7; tz = h.z + Math.cos(h.face) * rng * 0.7; }
  } else { const l = Math.hypot(dx, dz) || 1, dd = rng * clamp(power == null ? 0.7 : power, 0.15, 1); tx = h.x + dx / l * dd; tz = h.z + dz / l * dd; }
  const dd = Math.hypot(tx - h.x, tz - h.z); if (dd > rng) { tx = h.x + (tx - h.x) / dd * rng; tz = h.z + (tz - h.z) / dd * rng; }
  const p = clampMap({ x: tx, z: tz }, 1); return [p.x, p.z];
}
export function castSkill(h, i, dx, dz, power, fire) {
  const S = skS(h, i);
  if (!fire) {
    if (S.recast && h.rank[i] > 0 && !h.dead && h.stunT <= 0 && !isSilenced(h) && S.recast(h)) return true;
    if (canCast(h, i)) {
      h.cd[i] = h.cdMax[i] = skCd(h, i); h.mp -= skMana(h, i); h.aw = null; h.rec = null; cancelRecall(h);
      let fx = null, fz = null;
      if (S.aim === 'line' || S.aim === 'ground') { const rng = S.auto || (S.range || 10) + 1; if (dx !== null && dx !== undefined) { fx = dx; fz = dz; } else { const t = nearestFoe(h, rng, (u) => u.type === 'hero') || nearestFoe(h, rng, (u) => !u.structure); if (t) { fx = t.x - h.x; fz = t.z - h.z; } } }
      else if (S.aim === 'dash') { if (dx !== null && dx !== undefined) { fx = dx; fz = dz; } else if (Math.abs(h.in.mx) + Math.abs(h.in.mz) > 0.2) { fx = h.in.mx; fz = h.in.mz; } }
      if (fx !== null) faceTo(h, fx, fz);
      h.cast = { i, dx, dz, power, t: 0, dur: S.cast, fx, fz };
      return true;
    }
    if (h === G.player && h.rank[i] === 0 && !h.dead) banner(canLearn(h, i) ? '＋ 버튼으로 스킬을 배우세요' : '아직 배울 수 없는 스킬이에요', '#ffd0a0');
    return false;
  }
  const c = { r: h.rank[i], power, dx: 0, dz: 0, tx: h.x, tz: h.z, dist: 0 };
  if (S.aim === 'ground') { [c.tx, c.tz] = aimPoint(h, S, dx, dz, power); const l = Math.hypot(c.tx - h.x, c.tz - h.z) || 1; c.dx = (c.tx - h.x) / l; c.dz = (c.tz - h.z) / l; }
  else if (S.aim === 'line') { [c.dx, c.dz] = aimDir(h, S, dx, dz); }
  else if (S.aim === 'dash') {
    if (dx === null || dx === undefined) { dx = h.in.mx; dz = h.in.mz; if (Math.hypot(dx, dz) < 0.2) { dx = Math.sin(h.face); dz = Math.cos(h.face); } }
    const l = Math.hypot(dx, dz) || 1; c.dx = dx / l; c.dz = dz / l; c.dist = S.range * (power == null ? 1 : clamp(0.35 + power * 0.65, 0.35, 1));
  }
  if (S.aim !== 'self') { h.face = h.faceT = Math.atan2(c.dx, c.dz); }
  h.act = 1; if (h.fxN) itemCast(h, i); S.fire(h, c);
  cancelRecall(h);
  return true;
}

/* ---- 귀환 ---- */
export function startRecall(h) {
  if (h.dead || h.recall || inFountain(h, h.team)) return;
  h.recall = { t: 0 }; SND.recall();
}
export function cancelRecall(h) { if (h.recall) { h.recall = null; } }
export const inFountain = (u, team, r = FOUNTAIN_R - 0.5) => Math.hypot(u.x - (baseX(team) + (team === BLUE ? 2 : -2)), u.z) < r;

