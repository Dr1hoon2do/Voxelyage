import { proj } from '../render/UICanvas.js';
import { G } from '../core/state.js';
import { regenPct, rk } from './common.js';
import { aim } from '../ui/InputController.js';
import { SND } from '../util/audio.js';
import { burst, decal } from '../render/Fx.js';
import { foesRect, targetable } from '../world/Queries.js';
import { damage } from '../combat/Combat.js';
import { applyStun } from '../units/StatusEffects.js';
import { canCast, castSkill } from './Skills.js';
import { boundsClamp } from '../units/Unit.js';
import { clamp } from '../util/math.js';
import { HALF_W } from '../util/constants.js';
import { AIM, CastIf, NEVER } from '../ai/heroTreeKit.js';
import { Par, Sel } from '../ai/bt.js';
import { foeHeroDanger } from '../ai/CombatTree.js';
import { waveClearSkills } from '../ai/waveClear.js';

export const beta = {
  id: 'beta', name: '베타', title: '근거리 전사 · 돌격', model: 'xbot', melee: true, pspeed: 0, proj: [0x9fe0ff, 0xffb0a0],
  base: { hp: 600, hpg: 95, mp: 250, mpg: 30, ad: 60, adg: 3.5, ap: 0, apg: 0, armor: 30, armorg: 3.8, mr: 32, mrg: 1.25, as: 0.65, asg: 0.02, ms: 345, range: 2.7, hr: 1.8 },
  lw: [2, 1.5, 2, 0], build: ['dshield', 'bArm', 'dshield2', 'chain', 'l_thorn', 'giant', 'l_guard', 'bruiser', 'l_titan'],
  passive: {
    name: '재생의 의지', ic: '💚', desc: '전투 중 매초 최대 체력의 0.2%(레벨 12에는 0.5%)를 회복한다. 피해를 입을 때마다 회복량이 25%씩 증가 (최대 20중첩, 6초간 피해가 없으면 초기화)',
    tick(h, dt) {
      const P = h.pst; if (P.t > 0) { P.t -= dt; if (P.t <= 0) P.n = 0; }
      if (G.t - Math.max(h.lastDmgT, h.lastDealT) < 3.5) h.hp = Math.min(h.maxhp, h.hp + h.maxhp * regenPct(h) * (1 + 0.25 * P.n) * dt);
    },
    onHurt(h, src) { const P = h.pst; if (G.t - P.last > 0.3) { P.last = G.t; P.n = Math.min(20, P.n + 1); P.t = 6; } },
    text(h) { return h.pst.n ? '재생 ×' + (1 + 0.25 * h.pst.n).toFixed(2) + ' (' + h.pst.n + ')' : ''; },
  },
  sk: [
    { name: '돌진 강타', ic: '🐗', max: 5, cd: [13, 12, 11, 10, 9], mana: [40, 40, 45, 45, 50], aim: 'line', range: 6.5, w: 1.9, auto: 9, cast: 0.1, rec: 0.3, pose: 'q', mv: true,
      desc: '앞으로 돌진하며 피해를 준다. 부딪힌 적은 돌진이 끝날 때까지 밀려난다 (물리 피해 60~220 + 공격력 50%).',
      fire(h, c) { h.dash = { dx: c.dx, dz: c.dz, t: 0, dur: 0.36, sp: 6.5 / 0.36, push: true, hit: new Set(), pushed: [], dmg: rk([60, 100, 140, 180, 220], c.r) + 0.5 * h.ad }; SND.dash(h.x); burst(h.x, 0.8, h.z, 0xffffff, 10, 4, 0.4); } },
    { name: '철벽 태세', ic: '🛡', max: 5, cd: [18, 17, 16, 15, 14], mana: [50, 50, 55, 55, 60], aim: 'self', cast: 0.08, rec: 0.3, pose: 'w',
      desc: '4초 동안 받는 피해 30/40/50/60/70% 감소.',
      fire(h, c) { h.dr = rk([0.3, 0.4, 0.5, 0.6, 0.7], c.r); h.drT = 4; SND.shield(h.x); decal('ring', h.x, h.z, 0.5, 3, 0x9fe0ff, 0.5, 0.7); burst(h.x, 1.2, h.z, 0x9fe0ff, 12, 4, 0.5); } },
    { name: '대지 강타', ic: '💥', max: 5, cd: [12, 11, 10, 9, 8], mana: [45, 45, 50, 50, 55], aim: 'line', range: 3.8, w: 3.4, auto: 5, cast: 0.35, rec: 0.35, pose: 'e',
      desc: '전방의 적들을 띄워 올리며 물리 피해 (70~230 + 공격력 60%, 0.8~1.2초 공중).',
      fire(h, c) {
        const dmg = rk([70, 110, 150, 190, 230], c.r) + 0.6 * h.ad, air = rk([0.8, 0.9, 1.0, 1.1, 1.2], c.r);
        for (const { u } of foesRect(h, c.dx, c.dz, 3.8, 1.7)) { damage(h, u, dmg); if (!u.dead) applyStun(u, air, true); burst(u.x, 1, u.z, 0xffe0a0, 8, 4, 0.5); }
        const px = h.x + c.dx * 2, pz = h.z + c.dz * 2; decal('disc', px, pz, 2, 2, 0xffc070, 0.35, 0.4); decal('ring', px, pz, 0.8, 2.6, 0xffffff, 0.45, 0.8); SND.boom(px); G.shake = Math.max(G.shake, 0.2);
      } },
    { name: '강제 소환', ic: '🪝', max: 3, cd: [100, 90, 80], mana: [100, 110, 120], aim: 'line', range: 10, w: 4.2, auto: 11, cast: 0.5, rec: 0.5, pose: 'r',
      desc: '전방의 적들을 자신의 앞으로 끌어당기며 큰 물리 피해 (200/300/400 + 공격력 100%).',
      fire(h, c) {
        const dmg = rk([200, 300, 400], c.r) + 1.0 * h.ad, hits = foesRect(h, c.dx, c.dz, 10, 2.1).sort((a, b) => a.along - b.along);
        hits.forEach(({ u }, k) => {
          damage(h, u, dmg); if (u.dead) return; const off = ((k % 3) - 1) * 0.9, d0 = 1.9 + Math.floor(k / 3) * 0.9;
          u.pull = { sx: u.x, sz: u.z, tx: h.x + c.dx * d0 - c.dz * off, tz: h.z + c.dz * d0 + c.dx * off, t: 0, dur: 0.4 }; applyStun(u, 0.55, false); u.airDur = 0; burst(u.x, 1, u.z, 0xffffff, 8, 4, 0.4);
        });
        decal('beam', h.x + c.dx * 5, h.z + c.dz * 5, 2, 2, 0x9fe0ff, 0.35, 0.5); SND.boom(h.x); G.shake = Math.max(G.shake, 0.25);
      } },
  ],
  bot(h, c) {
    const { foe, fd, fp, roll, ang } = c, dx = Math.sin(ang), dz = Math.cos(ang);
    if (roll && fd < 9.5 && canCast(h, 3) && fp < 0.75) castSkill(h, 3, dx, dz, 1);
    else if (roll && fd > 3.4 && fd < 7 && canCast(h, 0)) castSkill(h, 0, dx, dz, 1);
    if (roll && fd < 3.4 && canCast(h, 2)) castSkill(h, 2, dx, dz, 1);
    if (roll && G.t - h.lastHeroHitT < 1.2 && fd < 5 && canCast(h, 1)) castSkill(h, 1);
  },
  ready(h) { return canCast(h, 0) || canCast(h, 3) || canCast(h, 2); },
  esc(h, foe, dir) { if (canCast(h, 1)) castSkill(h, 1); },
};
export function dashPush(h, d, mx, mz) {   // 베타 Q: 돌진하며 피해 + 충돌한 적을 끝까지 밀어냄
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.structure || !targetable(u) || d.hit.has(u.id)) continue;
    const rx = u.x - h.x, rz = u.z - h.z, along = rx * d.dx + rz * d.dz, perp = Math.abs(rx * -d.dz + rz * d.dx);
    if (along > -0.5 && along < 1.5 + u.r && perp < 1.0 + u.r * 0.6) { d.hit.add(u.id); if (d.pushed) d.pushed.push(u); damage(h, u, d.dmg); if (d.onHit && !u.dead) d.onHit(u); burst(u.x, 1.1, u.z, 0xffffff, 7, 4, 0.4); SND.hit(u.x); }
  }
  for (const u of d.pushed || []) { if (u.dead) continue; u.x += mx; u.z += mz; u.stunT = Math.max(u.stunT, 0.12); if (u.type === 'hero') boundsClamp(u); else u.z = clamp(u.z, -HALF_W, HALF_W); }
}

/* ---- 미니언/타워 ---- */
beta.tree = {
  override: NEVER,
  skills: Par(
    Sel(
      CastIf(3, (s) => s.roll && s.fd < 9.5 && (s.fp < 0.75 || s.killable) && !(s.foeRanged && s.fd < 3), AIM(1)),   // R: 끌어당김
      CastIf(0, (s) => s.roll && s.fd > 3.4 && s.fd < (s.foeFleeing || s.killable ? 8 : 7) && foeHeroDanger(s) < s.hpAbs * 0.5, AIM(1))),   // Q: 간격 좁히기 (도망/확정킬이면 더 멀리)
    CastIf(2, (s) => s.roll && s.fd < 3.4, AIM(1)),                                                          // E: 근접 타격
    CastIf(1, (s) => s.roll && G.t - s.h.lastHeroHitT < 1.2 && s.fd < 5)),                                   // W: 맞는 중 방어
  push: NEVER,
  escape: CastIf(1),
};
beta.tree.clear = waveClearSkills;
