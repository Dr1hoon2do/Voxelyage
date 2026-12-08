import * as THREE from 'three';
import { G } from '../core/state.js';
import { makeRig } from '../render/RigFactory.js';
import { BLUE, COL, HALF_W, baseX, teamDir } from '../util/constants.js';
import { mkUnit } from './Unit.js';
import { laneAt, projectToLane } from '../world/Lane.js';
import { clamp, dist, rnd } from '../util/math.js';
import { scene } from '../render/Renderer.js';
import { targetable } from '../world/Queries.js';
import { isRooted, msMul } from './StatusEffects.js';
import { faceTo } from '../combat/Combat.js';
import { doAttack } from '../combat/Attack.js';

/* ------------------------------ 미니언 ------------------------------ */
export function makeMinion(team, kind) {
  const wv = G.waveN, siege = kind === 'siege', sup = kind === 'super', ranged = kind === 'ranged' || siege;
  const rig = makeRig(team === BLUE ? 'soldier' : 'xbot', siege ? 1.9 : sup ? 2.1 : ranged ? 1.35 : 1.45, team, sup ? 0.8 : 0.55);
  const m = mkUnit({
    type: 'minion', kind, team, ranged, rig, obj: rig.grp, r: siege ? 0.85 : sup ? 0.9 : 0.6, h: siege ? 2.4 : sup ? 2.7 : 1.8,
    x: baseX(team) + teamDir(team) * 6.5 + rnd(-0.5, 0.5), z: rnd(-2.2, 2.2),
    hp: siege ? 800 + 30 * wv : sup ? 1300 + 35 * wv : (ranged ? 290 : 440) * (1 + 0.03 * wv), dmg: siege ? 40 + wv : sup ? 55 + wv : (ranged ? 22 : 13) + 0.6 * wv, as: siege ? 0.55 : ranged ? 0.7 : sup ? 0.9 : 0.8, range: siege ? 6.6 : ranged ? 5.5 : sup ? 2.3 : 1.8,
    siege, sup, armor: sup ? 25 : 0, mr: sup ? 25 : 0, ms: siege ? 2.9 : sup ? 3.3 : 3.1, gold: siege ? 55 : sup ? 45 : ranged ? 15 : 21, xp: siege ? 70 : sup ? 60 : ranged ? 26 : 38, thinkT: Math.random() * 0.2, tgt: null, lane: rnd(-2, 2),
  });
  m.maxhp = m.hp; if (ranged) { // 원거리: 작은 보주
    const orb = new THREE.Mesh(new THREE.SphereGeometry(siege ? 0.3 : 0.16, 8, 6), new THREE.MeshBasicMaterial({ color: COL[team] }));
    orb.position.set(0.35, 1.25, 0.25); rig.grp.add(orb);
  }
  scene.add(rig.grp); G.units.push(m); return m;
}

export function validTarget(m, t, leash) { return t && targetable(t) && Math.hypot(t.x - m.x, t.z - m.z) < leash; }
export function acquireMinionTarget(m) {
  const aggro = m.ranged ? 6.2 : 4;   // 사거리 안팎만 인식 (멀리서 영웅에게 끌려가지 않게)
  let best = null, bd = aggro + 1;
  for (const u of G.units) { if (u.type !== 'hero' || u.team === m.team || !targetable(u) || (u.drawT || 0) <= G.t || u.drawTeam !== m.team) continue; const d = dist(m, u); if (d < bd) { bd = d; best = u; } }
  if (best) return best;
  bd = aggro;
  for (const u of G.units) { if (u.team === m.team || !targetable(u) || u.type !== 'minion') continue; const d = dist(m, u); if (d < bd) { bd = d; best = u; } }
  if (best) return best;
  // 아군 영웅을 때린 영웅 우선
  bd = aggro * 0.8;
  for (const u of G.units) { if (u.team === m.team || !targetable(u) || u.type !== 'hero') continue; const d = dist(m, u); if (d < bd) { bd = d; best = u; } }
  if (best) return best;
  bd = aggro + 1.2;
  for (const u of G.units) { if (u.team === m.team || !targetable(u) || !u.structure) continue; const d = dist(m, u) - u.r; if (d < bd) { bd = d; best = u; } }
  return best;
}
export function updateMinion(m, dt) {
  m.atkCd -= dt; m.act = Math.max(0, m.act - dt * 3.5); m.thinkT -= dt;
  if (m.stunT > 0) { m.vx = m.vz = 0; m.spd += (0 - m.spd) * Math.min(1, dt * 10); return; }
  if (m.thinkT <= 0 || !validTarget(m, m.tgt, 9)) { m.thinkT = 0.25; m.tgt = acquireMinionTarget(m); }
  const t = m.tgt; let sp = 0;
  const dir = teamDir(m.team), msm = isRooted(m) ? 0 : msMul(m);
  if (t) {
    const dx = t.x - m.x, dz = t.z - m.z, d = Math.hypot(dx, dz) || 1, reach = m.range + t.r * 0.7;
    if (d > reach) { sp = m.ms * msm; m.vx = dx / d * sp; m.vz = dz / d * sp; m.x += m.vx * dt; m.z += m.vz * dt; faceTo(m, dx, dz); }
    else { faceTo(m, dx, dz); m.vx = m.vz = 0; if (m.atkCd <= 0) doAttack(m, t); }
  } else {
    // 라인 경로(폴리라인)를 따라 전진, 법선 방향 오프셋은 m.lane 으로 서서히 수렴
    const pr = projectToLane(m), L = laneAt(pr.t), lat = clamp((m.lane - pr.off) * 0.8, -1, 1);
    m.vx = (L.dx * dir * m.ms + L.nx * lat) * msm; m.vz = (L.dz * dir * m.ms + L.nz * lat) * msm; m.x += m.vx * dt; m.z += m.vz * dt; sp = m.ms * msm; faceTo(m, m.vx, m.vz);
  }
  m.z = clamp(m.z, -HALF_W + 0.5, HALF_W - 0.5); m.spd += (sp - m.spd) * Math.min(1, dt * 10);
}
