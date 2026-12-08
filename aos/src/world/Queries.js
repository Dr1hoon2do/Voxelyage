import { G } from '../core/state.js';
import { dist } from '../util/math.js';

export const isFoe = (a, b) => a.team !== b.team;
export const targetable = (u) => !u.dead && !u.protected && !u.invis;
export function foesRect(h, dx, dz, len, hw, backoff = 0.4) {
  const out = [];
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.structure || !targetable(u)) continue;
    const rx = u.x - h.x, rz = u.z - h.z, along = rx * dx + rz * dz, perp = Math.abs(rx * -dz + rz * dx);
    if (along > -backoff && along < len + u.r * 0.5 && perp < hw + u.r * 0.6) out.push({ u, along });
  }
  return out;
}
export function nearestFoe(h, maxD, pred) {
  let best = null, bd = maxD;
  for (const u of G.units) { if (u.team === h.team || !targetable(u) || (pred && !pred(u))) continue; const d = dist(h, u) - u.r * 0.5; if (d < bd) { bd = d; best = u; } }
  return best;
}
export function allyMinionsNear(team, p, r) { let n = 0; for (const u of G.units) if (!u.dead && u.type === 'minion' && u.team === team && Math.hypot(u.x - p.x, u.z - p.z) < r) n++; return n; }
