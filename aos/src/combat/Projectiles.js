import * as THREE from 'three';
import { scene } from '../render/Renderer.js';
import { ST, ref } from '../core/state.js';
import { burst, decal } from '../render/Fx.js';
import { SND } from '../util/audio.js';
import { applySlow } from '../units/StatusEffects.js';
import { MAP_R } from '../util/constants.js';

/* ---- 투사체 (state.projs) ----
   Combat 이 소유(combat.proj). add: 메시 생성 + 등록, lob: 포물선 폭발탄, explode: 범위 피해, update: 이동/충돌/폭발. */
export class Projectiles {
  constructor(game, combat) { this.game = game; this.combat = combat; }
  get list() { return this.game.state.projs; }
  add(p) {
    if (p.line) {
      const g = new THREE.Group(), m = new THREE.Mesh(new THREE.CylinderGeometry(p.rad || 0.22, p.rad || 0.22, p.len || 2.4, 8), new THREE.MeshBasicMaterial({ color: p.color }));
      m.rotation.z = Math.PI / 2; g.add(m); g.rotation.y = Math.atan2(-p.dz, p.dx); p.mesh = g;
    } else p.mesh = new THREE.Mesh(new THREE.SphereGeometry(p.size || 0.2, 8, 6), new THREE.MeshBasicMaterial({ color: p.color }));
    p.mesh.position.set(p.x, p.y, p.z); scene.add(p.mesh);
    p.hit = new Set(); p.travelled = 0; this.list.push(p); return p;
  }
  lob(h, tx, tz, o) {
    const sx = h.x + Math.sin(h.face) * 0.6, sz = h.z + Math.cos(h.face) * 0.6, d = Math.hypot(tx - sx, tz - sz), dur = Math.max(0.25, d / o.speed);
    decal('ring', tx, tz, o.radius, o.radius, 0xff8a3a, dur + 0.1, 0.8); decal('disc', tx, tz, o.radius, o.radius, 0xff8a3a, dur + 0.1, 0.25);
    this.add({ lob: true, size: 0.4, x: sx, y: 1.5, z: sz, sx, sz, tx, tz, dur, tt: 0, team: h.team, owner: h, color: o.color, radius: o.radius, dmg: o.dmg });
    SND.q(h.x);
  }
  explode(owner, x, z, radius, dmg, opt = {}) {
    const world = this.game.world, G = this.game.state;
    for (const u of G.units) {
      if (u.dead || u.team === owner.team || !world.targetable(u) || (u.structure && !opt.structs)) continue;
      if (Math.hypot(u.x - x, u.z - z) < radius + u.r * 0.6) { this.combat.damage(owner, u, dmg, opt); if (opt.slow) applySlow(u, opt.slow[0], opt.slow[1]); }
    }
    decal('beam', x, z, 1.2, radius * 1.2, 0xff9a4a, 0.5, 0.7); decal('ring', x, z, 1, radius * 1.3, 0xffffff, 0.5, 0.9); decal('disc', x, z, radius, radius, 0xff7a3a, 0.35, 0.4);
    burst(x, 1, z, 0xffa050, 26, 8, 0.8, 1.3); SND.boom(x); G.shake = Math.max(G.shake, 0.3);
  }
  update(dt) {
    const G = this.game.state, world = this.game.world, C = this.combat;
    for (let i = G.projs.length - 1; i >= 0; i--) {
      const p = G.projs[i]; let done = false;
      if (p.lob) {
        p.tt += dt; const k = Math.min(1, p.tt / p.dur);
        p.x = p.sx + (p.tx - p.sx) * k; p.z = p.sz + (p.tz - p.sz) * k; p.y = 1.5 * (1 - k) + 0.3 * k + 3.4 * 4 * k * (1 - k);
        if (k >= 1) { this.explode(p.owner, p.tx, p.tz, p.radius, p.dmg, { structs: true }); done = true; }
      } else if (!p.line) {
        const t = p.target;
        if (!t || t.dead) done = true;
        else {
          const ty = t.structure ? 2.2 : 1.3, dx = t.x - p.x, dz = t.z - p.z, dy = ty - p.y, d = Math.hypot(dx, dz, dy), step = p.speed * dt;
          if (d <= step + t.r * 0.5) {
            let dm = p.dmg;
            if (p.owner && p.owner.type === 'tower') { const o = p.owner; if (t.type === 'hero' && o.tlast === t && G.t - o.tT < 3) o.tstack = Math.min(o.tstack + 1, 6); else { o.tlast = t; o.tstack = 0; } o.tT = G.t; dm *= 1 + 0.25 * o.tstack; }   // 롤식: 같은 영웅 연속 적중 +25%/타(최대 +150%), 3초 끊기거나 대상 변경·미니언이면 초기화
            ST.statBasic = true; C.damage(p.owner, t, dm, { type: p.dtype }); ST.statBasic = false; burst(t.x, 1.2, t.z, p.color, 4, 3, 0.3, 0.8);
            if (p.owner && p.owner.type === 'hero') { SND.hit(t.x); const P = p.owner.def.passive; if (P.onHit) P.onHit(p.owner, t); }
            done = true;
          } else { p.x += dx / d * step; p.z += dz / d * step; p.y += dy / d * step; }
        }
      } else {
        if (p.det) done = true;
        else {
          const step = p.speed * dt; p.x += p.dx * step; p.z += p.dz * step; p.travelled += step;
          for (const u of G.units) {
            if (u.dead || u.structure || u.team === p.team || p.hit.has(u.id) || (p.heroOnly && u.type !== 'hero') || !world.targetable(u)) continue;
            if (Math.hypot(u.x - p.x, u.z - p.z) < p.width + u.r * 0.8) { p.hit.add(u.id); if (p.onHit && p.onHit(p, u)) { done = true; break; } }
          }
          if (p.travelled >= p.range || Math.abs(p.z) + Math.abs(p.x) > MAP_R + 4) done = true;
        }
        if (done && p.onEnd) p.onEnd(p);
      }
      if (done) { p.finished = true; if (p.owner && p.owner.missile === p) p.owner.missile = null; scene.remove(p.mesh); p.mesh.traverse((o) => { if (o.material) o.material.dispose(); if (o.geometry && (p.line)) o.geometry.dispose(); }); G.projs.splice(i, 1); }
      else p.mesh.position.set(p.x, p.y, p.z);
    }
  }
}
/* 호환 래퍼 (영웅 스킬 모듈이 함수형으로 호출) */
export const addProj = (p) => ref.game.combat.proj.add(p);
export const lobShot = (h, tx, tz, o) => ref.game.combat.proj.lob(h, tx, tz, o);
export const explode = (owner, x, z, radius, dmg, opt) => ref.game.combat.proj.explode(owner, x, z, radius, dmg, opt);
