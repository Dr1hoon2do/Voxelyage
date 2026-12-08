import * as THREE from 'three';
import { clamp, rndFx as rnd } from '../util/math.js';
import { scene } from './Renderer.js';

/* ---------- 이펙트: 파티클 / 원형 데칼 / 투사체 비주얼 ---------- */
export const FX = { parts: [], decals: [], floaters: [] };
export const partGeo = new THREE.SphereGeometry(0.12, 5, 4);
export const partPool = [];
export function burst(x, y, z, color, n = 8, speed = 4, life = 0.5, size = 1) {
  for (let i = 0; i < n; i++) {
    let p = partPool.pop();
    if (!p) { p = { mesh: new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ transparent: true })), vx: 0, vy: 0, vz: 0, t: 0, life: 1 }; }
    p.mesh.material.color.setHex(color); p.mesh.material.opacity = 1; p.mesh.position.set(x, y, z);
    const a = Math.random() * 6.28, up = Math.random() * 0.9 + 0.1, sp = speed * rnd(0.4, 1);
    p.vx = Math.cos(a) * sp; p.vz = Math.sin(a) * sp; p.vy = up * speed; p.t = 0; p.life = life * rnd(0.7, 1.2); p.size = size;
    p.mesh.scale.setScalar(size); scene.add(p.mesh); FX.parts.push(p);
  }
}
export const discGeo = new THREE.CircleGeometry(1, 40), ringGeo = new THREE.RingGeometry(0.88, 1, 48), cylGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
export function decal(kind, x, z, r0, r1, color, life, opacity = 0.55, delay = 0, y = 0.06) {
  const geo = kind === 'disc' ? discGeo : kind === 'ring' ? ringGeo : cylGeo;
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
  if (kind !== 'beam') mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, kind === 'beam' ? 8 : y, z); scene.add(mesh);
  const d = { mesh, kind, r0, r1, t: -delay, life, opacity }; FX.decals.push(d); return d;
}
export function floater(x, y, z, text, color, big) { FX.floaters.push({ x: x + rnd(-0.3, 0.3), y, z, text, color, t: 0, big }); }

export function updateFx(dt) {
  for (let i = FX.parts.length - 1; i >= 0; i--) {
    const p = FX.parts[i]; p.t += dt; p.vy -= 12 * dt;
    p.mesh.position.x += p.vx * dt; p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt); p.mesh.position.z += p.vz * dt;
    const k = 1 - p.t / p.life; p.mesh.material.opacity = Math.max(0, k); p.mesh.scale.setScalar(p.size * (0.4 + k * 0.6));
    if (p.t >= p.life) { scene.remove(p.mesh); partPool.push(p); FX.parts.splice(i, 1); }
  }
  for (let i = FX.decals.length - 1; i >= 0; i--) {
    const d = FX.decals[i]; d.t += dt;
    if (d.t < 0) { d.mesh.visible = false; continue; } d.mesh.visible = true;
    const k = clamp(d.t / d.life, 0, 1), r = d.r0 + (d.r1 - d.r0) * (d.kind === 'disc' && d.r0 === d.r1 ? 1 : k);
    if (d.kind === 'beam') { d.mesh.scale.set(r, 16, r); d.mesh.material.opacity = d.opacity * (1 - k); }
    else { d.mesh.scale.set(r, r, 1); d.mesh.material.opacity = d.opacity * (d.kind === 'disc' && d.r0 === d.r1 ? 0.6 + 0.4 * k : 1 - k); }
    if (d.t >= d.life) { scene.remove(d.mesh); d.mesh.material.dispose(); FX.decals.splice(i, 1); }
  }
  for (let i = FX.floaters.length - 1; i >= 0; i--) { const f = FX.floaters[i]; f.t += dt; if (f.t > 0.9) FX.floaters.splice(i, 1); }
}
