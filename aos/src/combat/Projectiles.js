import * as THREE from 'three';
import { scene } from '../render/Renderer.js';
import { G, ST } from '../core/state.js';
import { burst, decal } from '../render/Fx.js';
import { SND } from '../util/audio.js';
import { targetable } from '../world/Queries.js';
import { damage } from './Combat.js';
import { applySlow } from '../units/StatusEffects.js';
import { HALF_W, LANE_HALF } from '../util/constants.js';

/* ---- 투사체 ---- */
export function addProj(p) {
  if (p.line) {
    const g = new THREE.Group(), m = new THREE.Mesh(new THREE.CylinderGeometry(p.rad || 0.22, p.rad || 0.22, p.len || 2.4, 8), new THREE.MeshBasicMaterial({ color: p.color }));
    m.rotation.z = Math.PI / 2; g.add(m); g.rotation.y = Math.atan2(-p.dz, p.dx); p.mesh = g;
  } else p.mesh = new THREE.Mesh(new THREE.SphereGeometry(p.size || 0.2, 8, 6), new THREE.MeshBasicMaterial({ color: p.color }));
  p.mesh.position.set(p.x, p.y, p.z); scene.add(p.mesh);
  p.hit = new Set(); p.travelled = 0; G.projs.push(p); return p;
}
export function lobShot(h, tx, tz, o) {
  const sx = h.x + Math.sin(h.face) * 0.6, sz = h.z + Math.cos(h.face) * 0.6, d = Math.hypot(tx - sx, tz - sz), dur = Math.max(0.25, d / o.speed);
  decal('ring', tx, tz, o.radius, o.radius, 0xff8a3a, dur + 0.1, 0.8); decal('disc', tx, tz, o.radius, o.radius, 0xff8a3a, dur + 0.1, 0.25);
  addProj({ lob: true, size: 0.4, x: sx, y: 1.5, z: sz, sx, sz, tx, tz, dur, tt: 0, team: h.team, owner: h, color: o.color, radius: o.radius, dmg: o.dmg });
  SND.q(h.x);
}
export function explode(owner, x, z, radius, dmg, opt = {}) {
  for (const u of G.units) {
    if (u.dead || u.team === owner.team || !targetable(u) || (u.structure && !opt.structs)) continue;
    if (Math.hypot(u.x - x, u.z - z) < radius + u.r * 0.6) { damage(owner, u, dmg, opt); if (opt.slow) applySlow(u, opt.slow[0], opt.slow[1]); }
  }
  decal('beam', x, z, 1.2, radius * 1.2, 0xff9a4a, 0.5, 0.7); decal('ring', x, z, 1, radius * 1.3, 0xffffff, 0.5, 0.9); decal('disc', x, z, radius, radius, 0xff7a3a, 0.35, 0.4);
  burst(x, 1, z, 0xffa050, 26, 8, 0.8, 1.3); SND.boom(x); G.shake = Math.max(G.shake, 0.3);
}
export function updateProjs(dt) {
  for (let i = G.projs.length - 1; i >= 0; i--) {
    const p = G.projs[i]; let done = false;
    if (p.lob) {
      p.tt += dt; const k = Math.min(1, p.tt / p.dur);
      p.x = p.sx + (p.tx - p.sx) * k; p.z = p.sz + (p.tz - p.sz) * k; p.y = 1.5 * (1 - k) + 0.3 * k + 3.4 * 4 * k * (1 - k);
      if (k >= 1) { explode(p.owner, p.tx, p.tz, p.radius, p.dmg, { structs: true }); done = true; }
    } else if (!p.line) {
      const t = p.target;
      if (!t || t.dead) done = true;
      else {
        const ty = t.type === 'tower' || t.type === 'nexus' ? 2.2 : 1.3, dx = t.x - p.x, dz = t.z - p.z, dy = ty - p.y, d = Math.hypot(dx, dz, dy), step = p.speed * dt;
        if (d <= step + t.r * 0.5) {
          let dm = p.dmg;
          if (p.owner && p.owner.type === 'tower') { const o = p.owner; if (o.tlast === t) o.tstack = Math.min(o.tstack + 1, 5); else { o.tlast = t; o.tstack = 0; } dm *= 1 + 0.2 * o.tstack; }
          ST.statBasic = true; damage(p.owner, t, dm, { type: p.dtype }); ST.statBasic = false; burst(t.x, 1.2, t.z, p.color, 4, 3, 0.3, 0.8);
          if (p.owner && p.owner.type === 'hero') { SND.hit(t.x); const P = p.owner.def.passive; if (P.onHit) P.onHit(p.owner, t); }
          done = true;
        } else { p.x += dx / d * step; p.z += dz / d * step; p.y += dy / d * step; }
      }
    } else {
      if (p.det) done = true;
      else {
        const step = p.speed * dt; p.x += p.dx * step; p.z += p.dz * step; p.travelled += step;
        for (const u of G.units) {
          if (u.dead || u.structure || u.team === p.team || p.hit.has(u.id) || (p.heroOnly && u.type !== 'hero') || !targetable(u)) continue;
          if (Math.hypot(u.x - p.x, u.z - p.z) < p.width + u.r * 0.8) { p.hit.add(u.id); if (p.onHit && p.onHit(p, u)) { done = true; break; } }
        }
        if (p.travelled >= p.range || Math.abs(p.z) > HALF_W + 4 || Math.abs(p.x) > LANE_HALF + 4) done = true;
      }
      if (done && p.onEnd) p.onEnd(p);
    }
    if (done) { p.finished = true; if (p.owner && p.owner.missile === p) p.owner.missile = null; scene.remove(p.mesh); p.mesh.traverse((o) => { if (o.material) o.material.dispose(); if (o.geometry && (p.line)) o.geometry.dispose(); }); G.projs.splice(i, 1); }
    else p.mesh.position.set(p.x, p.y, p.z);
  }
}

