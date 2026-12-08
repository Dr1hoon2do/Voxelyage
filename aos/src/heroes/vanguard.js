import { proj } from '../render/UICanvas.js';
import { aim } from '../ui/InputController.js';
import { rk } from './common.js';
import { SND } from '../util/audio.js';
import { burst, decal } from '../render/Fx.js';
import { addProj, explode, lobShot } from '../combat/Projectiles.js';
import { G } from '../core/state.js';
import { canCast, castSkill } from './Skills.js';
import { AIM, AIMLOB, CastIf, NEVER, PEEL, wavePack } from '../ai/heroTreeKit.js';
import { Cond, FAIL, OK, Par, Run, Sel, Seq } from '../ai/bt.js';

export const vanguard = {
  id: 'vanguard', name: '뱅가드', title: '원거리 딜러 · 소총 사수', model: 'soldier', melee: false, pspeed: 20, proj: [0x9fe0ff, 0xffb0a0],
  base: { hp: 500, hpg: 85, mp: 300, mpg: 40, ad: 50, adg: 3.2, ap: 0, apg: 0, armor: 24, armorg: 3.4, mr: 30, mrg: 1.25, as: 0.7, asg: 0.025, ms: 335, range: 6.4, hr: 1.2 },
  lw: [3, 1.6, 1.8, 0], build: ['dsword', 'bAs', 'recurve', 'rapid', 'l_rage', 'l_vamp', 'chain', 'lastwhisper', 'l_edge', 'giant'],
  passive: {
    name: '집중 사격', ic: '🎯', desc: '기본 공격 시 7초간 공격력 +2% (최대 10중첩, 공격할 때마다 지속시간 갱신)',
    tick(h, dt) { const P = h.pst; if (P.t > 0) { P.t -= dt; if (P.t <= 0) P.n = 0; } h.adMul = 1 + 0.02 * P.n; },
    onAttack(h) { const P = h.pst; P.n = Math.min(10, P.n + 1); P.t = 7; },
    text(h) { return h.pst.n ? '공격력 +' + h.pst.n * 2 + '% (' + h.pst.n + ')' : ''; },
  },
  sk: [
    { name: '과열 사격', ic: '⏩', max: 5, cd: [15, 14, 13, 12, 11], mana: [40, 45, 50, 55, 60], aim: 'self', cast: 0.08, rec: 0.3, pose: 'q',
      desc: '6초 동안 공격 속도 +30/35/40/45/50%.',
      fire(h, c) { h.asbT = 6; h.asbAmt = rk([0.3, 0.35, 0.4, 0.45, 0.5], c.r); SND.shield(h.x); decal('ring', h.x, h.z, 0.5, 2.6, 0xffd070, 0.5, 0.7); burst(h.x, 1.2, h.z, 0xffd070, 10, 4, 0.5); } },
    { name: '파쇄 유탄', ic: '💣', max: 5, cd: [10, 10, 10, 10, 10], mana: [60, 65, 70, 75, 80], aim: 'ground', range: 8, radius: 2.6, cast: 0.25, rec: 0.35, pose: 'w',
      desc: '지정한 위치로 폭발 구체를 던진다. 도착하면 폭발해 주변 적에게 물리 피해 (70~230 + 공격력 60%).',
      fire(h, c) { lobShot(h, c.tx, c.tz, { speed: 11, radius: 2.6, dmg: rk([70, 110, 150, 190, 230], c.r) + 0.6 * h.ad, color: 0xffa040 }); } },
    { name: '도약', ic: '⚡', max: 5, cd: [12, 11, 10, 9, 8], mana: [40, 40, 40, 40, 40], aim: 'dash', range: 4.2, cast: 0.04, rec: 0.25, pose: 'e', mv: true,
      desc: '바라보는 방향으로 짧게 도약한다. (드래그로 거리 조절)',
      fire(h, c) { h.dash = { dx: c.dx, dz: c.dz, t: 0, dur: 0.22, sp: c.dist / 0.22 }; SND.dash(h.x); burst(h.x, 0.6, h.z, 0xcfefff, 10, 4, 0.5); decal('ring', h.x, h.z, 0.4, 2, 0xcfefff, 0.4, 0.6); } },
    { name: '궤도 미사일', ic: '🚀', max: 3, cd: [90, 90, 90], mana: [100, 120, 140], aim: 'line', range: 22, w: 1.3, cast: 0.45, rec: 0.5, pose: 'r',
      desc: '강력한 미사일을 직선으로 발사한다. 날아가는 중 R을 다시 누르면 그 자리에서 폭파. 적 영웅에 닿거나 끝까지 가면 자동 폭발 (물리 피해 200/300/400 + 공격력 100%).',
      recast(h) { const p = h.missile; if (p && !p.finished) { p.det = true; return true; } return false; },
      fire(h, c) {
        const dmg = rk([200, 300, 400], c.r) + 1.0 * h.ad, boom = (p) => explode(p.owner, p.x, p.z, 3.2, dmg, { structs: true });
        h.missile = addProj({ line: true, heroOnly: true, len: 1.7, rad: 0.34, x: h.x + c.dx * 0.9, y: 1.5, z: h.z + c.dz * 0.9, dx: c.dx, dz: c.dz, speed: 14, range: 22, width: 0.9, team: h.team, owner: h, color: 0xff8a3a,
          onHit: (p) => { boom(p); return true; }, onEnd: boom });
        SND.q(h.x); burst(h.x + c.dx, 1.4, h.z + c.dz, 0xffa040, 10, 4, 0.4);
      } },
  ],
  bot(h, c) {
    const { foe, fd, fp, roll, ang } = c, dx = Math.sin(ang), dz = Math.cos(ang);
    if (h.missile && !h.missile.finished) { const m = h.missile; for (const e of G.heroes) if (e.team !== h.team && !e.dead && Math.hypot(e.x - m.x, e.z - m.z) < 2.7) { castSkill(h, 3, null, null, null); break; } return; }
    if (roll && fd < 16 && canCast(h, 3) && (fp < 0.65 || foe.hp < 380)) castSkill(h, 3, dx, dz, 1);
    else if (roll && fd < 9.5 && canCast(h, 1)) castSkill(h, 1, dx, dz, Math.min(1, fd / 8));
    if (roll && fd < h.range + 1 && canCast(h, 0)) castSkill(h, 0);
    if (fd < 3.2 && canCast(h, 2) && roll) castSkill(h, 2, -dx, -dz, 1);
  },
  esc(h, foe, dir) { if (canCast(h, 2)) castSkill(h, 2, dir, -h.z * 0.1, 1); },
};
vanguard.tree = {
  override: NEVER,
  skills: Sel(
    // 날아가는 미사일: 적 영웅이 폭발 범위에 들면 재시전으로 기폭 (매 틱 실행)
    Seq(Cond((s) => s.missileLive), Run((s) => {
      const m = s.h.missile; for (const e of G.heroes) if (e.team !== s.h.team && !e.dead && Math.hypot(e.x - m.x, e.z - m.z) < 2.7) { castSkill(s.h, 3, null, null, null); break; }
      return OK; })),
    Par(
      Sel(
        CastIf(3, (s) => s.roll && s.fd < 16 && (s.fp < 0.65 || s.foe.hp < 380 || s.killable), AIM(1)),        // Execute/Poke: 미사일
        CastIf(1, (s) => s.roll && s.fd < 9.5 && s.fd > 1.2, AIMLOB)),                                       // 유탄: 이동 예측 + 접근하는 근접 견제(zoning)
      CastIf(0, (s) => s.roll && s.fd < s.h.range + 1),                                                       // 공속 버프
      CastIf(2, (s) => s.roll && s.fd < 3.2 && !s.killable, PEEL))),                                         // Peel: 근접이 붙으면 도약 (구석이면 옆으로)
  push: Seq(     // 웨이브 푸시: 적 영웅이 멀고 마나가 넉넉하면 뭉친 미니언 위에 유탄
    Cond((s) => canCast(s.h, 1) && s.pushStance && !s.underTower && s.hpP > 0.6 && s.h.mp > s.h.maxmp * 0.45 && (!s.has || s.fd > 14)),
    Run((s) => { const w = wavePack(s.h, 2.4); if (w.n < 3) return FAIL; const d = Math.hypot(w.u.x - s.h.x, w.u.z - s.h.z) || 1;
      castSkill(s.h, 1, (w.u.x - s.h.x) / d, (w.u.z - s.h.z) / d, Math.min(1, d / 8)); return OK; })),
  escape: CastIf(2, null, (s) => [s.dir, -s.h.z * 0.1, 1]),
};
