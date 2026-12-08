import * as THREE from 'three';
import { COL } from '../util/constants.js';
import { mkUnit } from './Unit.js';
import { scene } from '../render/Renderer.js';
import { G } from '../core/state.js';
import { dist } from '../util/math.js';
import { targetable } from '../world/Queries.js';
import { doAttack } from '../combat/Attack.js';

/* ------------------------------ 구조물 ------------------------------ */
export function makeTowerMesh(team, big) {
  const g = new THREE.Group();
  const stone = new THREE.MeshLambertMaterial({ color: 0x9aa1ad });
  const dark = new THREE.MeshLambertMaterial({ color: 0x5b6270 });
  const glow = new THREE.MeshBasicMaterial({ color: COL[team] });
  const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  if (!big) {
    add(new THREE.CylinderGeometry(1.9, 2.2, 0.8, 10), dark, 0.4);
    add(new THREE.CylinderGeometry(1.1, 1.5, 4.2, 10), stone, 2.9);
    add(new THREE.CylinderGeometry(1.6, 1.2, 0.6, 10), dark, 5.2);
    const ring = add(new THREE.TorusGeometry(1.25, 0.1, 6, 20), glow, 3.2); ring.rotation.x = Math.PI / 2;
    g.crystal = add(new THREE.OctahedronGeometry(0.75), glow, 6.2);
  } else {
    add(new THREE.CylinderGeometry(3.2, 3.8, 1, 12), dark, 0.5);
    add(new THREE.CylinderGeometry(2.2, 2.8, 2.2, 12), stone, 2.1);
    const ring = add(new THREE.TorusGeometry(2.5, 0.14, 6, 24), glow, 2.7); ring.rotation.x = Math.PI / 2;
    g.crystal = add(new THREE.OctahedronGeometry(1.7), glow, 5.2); g.crystal.scale.y = 1.5;
  }
  g.glowMat = glow; g.scale.setScalar(big ? 0.72 : 0.66); return g;
}
export function makeStructure(team, kind, x) {
  const big = kind === 'nexus';
  const u = mkUnit({
    type: kind, team, x, z: 0, r: big ? 2.0 : 1.25, hp: big ? 3200 : 2400, armor: big ? 40 : 30, mr: big ? 40 : 30, structure: true, h: big ? 5.4 : 5.2,
    dmg: 125, as: 0.8, range: 7.8, tstack: 0, tlast: null,
  });
  u.maxhp = u.hp; u.obj = makeTowerMesh(team, big); u.obj.position.set(x, 0, 0); scene.add(u.obj);
  G.units.push(u); return u;
}

export function updateStructure(s, dt) {
  if (s.dead) return;
  if (s.obj.crystal) { s.obj.crystal.rotation.y += dt * 1.5; s.obj.crystal.position.y += Math.sin(G.t * 2 + s.x) * dt * 0.15; }
  if (s.type !== 'tower') return;
  s.atkCd -= dt;
  const inR = (u) => dist(s, u) - u.r * 0.5 <= s.range;
  let t = null;
  for (const h of G.heroes) { if (h.team !== s.team && targetable(h) && (h.towerAggro || 0) > G.t && inR(h)) { t = h; break; } }
  if (!t) { let bd = 1e9; for (const u of G.units) { if (u.team === s.team || !targetable(u) || u.type !== 'minion' || !inR(u)) continue; const d = dist(s, u); if (d < bd) { bd = d; t = u; } } }
  if (!t) { let bd = 1e9; for (const u of G.units) { if (u.team === s.team || !targetable(u) || u.type !== 'hero' || !inR(u)) continue; const d = dist(s, u); if (d < bd) { bd = d; t = u; } } }
  if (t && s.atkCd <= 0) { doAttack(s, t); s.act = 0; }
}
