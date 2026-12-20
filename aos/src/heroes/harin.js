import { HeroDef } from './HeroDef.js';
import { SL_MAX, addSlime, endLink, harinTick, landSwamp, pullToFront, startLink } from './harinKit.js';
import { G } from '../core/state.js';
import { MAGIC, rk } from './common.js';
import { targetable } from '../world/Queries.js';
import { damage } from '../combat/Combat.js';
import { burst, decal, floater } from '../render/Fx.js';
import { SND } from '../util/audio.js';
import { skMana } from '../units/Hero.js';
import { addProj } from '../combat/Projectiles.js';
import { canCast, castSkill } from './Skills.js';
import { AIM, CastIf, NEVER } from '../ai/heroTreeKit.js';
import { Act, Cond, Par, Sel, Seq } from '../ai/bt.js';
import { waveClearSkills } from '../ai/waveClear.js';

export const harin = new HeroDef({
  id: 'harin', name: '하린', title: '점액 마녀 · 근접 탱커 메이지', model: 'girl', melee: true, pspeed: 0, proj: [0x6fe8b0, 0x4fd8c8],
  base: { hp: 580, hpg: 92, mp: 380, mpg: 52, ad: 48, adg: 2.8, ap: 0, apg: 0, armor: 30, armorg: 2.8, mr: 36, mrg: 1.5, as: 0.62, asg: 0.02, ms: 345, range: 2.7, hr: 1.6 },
  lw: [1.5, 2, 2, 0], build: ['dshield', 'bArm', 'heart', 'herbal', 'l_guardrune', 'hide', 'sage', 'l_runeshield', 'mantle', 'l_undying'],
  passive: {
    name: '점액 코팅', ic: '🫧',
    desc: '기본 공격(2회 적중마다 +1)과 스킬이 적 영웅에게 점액 중첩(최대 25)을 쌓는다. 하린이 영향을 주지 않은 지 4초(하린과 3.5 이내이면 계속 갱신)가 지나면 0.2초에 1중첩씩 줄어든다. '
      + '중첩에 비례해 주는 피해가 줄고(중첩당 -1%, 25중첩 -25%, 모든 피해에 곱연산 하나) 이동 속도도 완만하게 느려진다(25중첩 -32%). '
      + '하린이 쌓은 중첩에 비례해 하린이 그 적에게 주는 피해가 늘어난다(중첩당 +6%, 25중첩 +150%). '
      + '25중첩이면 이동 스킬(돌진·도약·점멸) 사용 불가(중첩이 유지되는 동안). 하린이 25중첩 적 영웅 4 이내에 있으면 초당 최대 체력의 (0.2% + 0.01%×레벨) 회복. '
      + '또한 하린이 둔화시킨 적 하나당 (둔화율 × 초당 최대 체력 0.2%)를 회복한다(미니언도 같은 비율로 계산, 합계 상한 1.2 = 둔화율 40% 영웅 3명 분). 기본 주문력 0, 레벨당 성장 없음.',
    tick(h, dt) {},
    onHit(h, t) { if (t.type === 'hero' && !t.dead && (h.pst.n = (h.pst.n || 0) + 1) % 2 === 0) addSlime(t, h, 1); },
    text(h) {
      let b = null; for (const e of G.heroes) if (e.team !== h.team && !e.dead && e.sl > 0 && e.slSrc === h && (!b || e.sl > b.sl)) b = e;
      return (b ? '🟢' + b.sl + '/' + SL_MAX + ' ' : '') + (h.slRegen > 0.001 ? '💚+' + (h.slRegen * 100).toFixed(1) + '%/s' : '');
    },
  },
  sk: [
    { name: '점액 낚아채기', ic: '🪱', max: 5, cd: [11, 10, 9, 8.5, 8], mana: [50, 52, 54, 56, 58], aim: 'line', range: 5.5, w: 4, auto: 6.5, cast: 0.2, rec: 0.3, pose: 'q',
      desc: '전방 부채꼴(5.5, 좌우 약 35°)의 모든 적(미니언 포함)에게 마법 피해(22/34/46/58/70 + 최대 체력 4% + 주문력 20%, 미니언에겐 70%)를 주고 하린 앞 약 2 거리까지 끌어당긴다(0.3초 기절). 적 영웅은 점액 +2. 라인: 원거리 미니언을 끌어와 막타·웨이브 위치 조절.',
      fire(h, c) {
        const dmg = rk([22, 34, 46, 58, 70], c.r) + 0.04 * h.maxhp + 0.2 * h.ap;
        for (const u of G.units) {
          if (u.dead || u.team === h.team || u.structure || !targetable(u)) continue;
          const rx = u.x - h.x, rz = u.z - h.z, d = Math.hypot(rx, rz) || 1;
          if (d - u.r * 0.5 > 5.5 || (rx * c.dx + rz * c.dz) / d < 0.82) continue;
          damage(h, u, u.type === 'hero' ? dmg : dmg * 0.7, MAGIC);
          if (!u.dead) { pullToFront(h, u); addSlime(u, h, 2); burst(u.x, 1.2, u.z, 0x6fe8b0, 8, 4, 0.5); }
        }
        decal('disc', h.x + c.dx * 3, h.z + c.dz * 3, 3.2, 3.2, 0x6fe8b0, 0.3, 0.3); SND.q(h.x);
      } },
    { name: '점액 포옹', ic: '🍯', max: 5, cd: [9, 8.5, 7.5, 6.5, 6], mana: [60, 62, 64, 66, 68], aim: 'line', range: 4, w: 1.4, auto: 5, cast: 0.1, rec: 0.2, pose: 'w', mv: true,
      desc: '4 이내의 적(영웅 우선, 미니언 가능)에게 짧게 달려가 달라붙는다: 대상은 0.6/0.9/1.2/1.5/1.8초 동안 속박되고, 매초 마법 지속 피해(10/14/18/22/26 + 최대 체력 2% + 주문력 15%)를 받으며 하린은 입힌 피해의 40%(미니언 30%)를 회복한다. 적 영웅은 점액 +1, 이후 1초마다 +1. 붙어 있는 동안 하린도 이동·돌진·도약(E)을 할 수 없지만 공격과 다른 스킬(Q 등)은 가능. 하린이 기절·속박·끌려감·공중 상태가 되거나 대상이 죽을 때만 일찍 풀린다. 점액 도약(E)으로 늪을 깐 뒤 그 안에서 붙는 것이 기본 콤보. 대상이 없으면 마나를 돌려받는다.',
      fire(h, c) {
        let tg = null, bs = 1e9;
        for (const u of G.units) {
          if (u.dead || u.team === h.team || u.structure || !targetable(u)) continue;
          const rx = u.x - h.x, rz = u.z - h.z, l = Math.hypot(rx, rz) || 1, d = l - u.r * 0.5; if (d > 4) continue;
          const sc = (u.type === 'hero' ? 0 : 100) + d - 2 * (rx * c.dx + rz * c.dz) / l; if (sc < bs) { bs = sc; tg = u; }
        }
        if (!tg) { h.cd[1] = 1; h.mp += skMana(h, 1); return; }
        const rx = tg.x - h.x, rz = tg.z - h.z, l = Math.hypot(rx, rz) || 1, stop = h.r + tg.r * 0.6 + 0.3;
        if (l > stop + 0.2) { const tr = l - stop, dd = Math.max(0.08, tr / 16); h.dash = { t: 0, dur: dd, dx: rx / l, dz: rz / l, sp: tr / dd }; }
        h.att = { tgt: tg, t: 0, dur: rk([0.6, 0.9, 1.2, 1.5, 1.8], c.r), tick: 0, sec: 0, r: c.r };
        addSlime(tg, h, 1); decal('ring', tg.x, tg.z, 0.4, 1.8, 0x6fe8b0, 0.5, 0.7); floater(tg.x, tg.h + 0.9, tg.z, '점액 포옹!', '#9ff0c8', false); SND.shield(h.x);
      } },
    { name: '점액 도약', ic: '🟢', max: 5, cd: [18, 17, 16, 15, 14], mana: [70, 74, 78, 82, 86], aim: 'ground', range: 6.5, radius: 3, cast: 0.1, rec: 0.2, pose: 'e', mv: true,
      desc: '지정한 지점(6.5)으로 짧게 도약해(0.35초) 착지 시 주변 2.4의 적에게 마법 피해(20/30/40/50/60 + 최대 체력 3% + 주문력 15%)를 주고 반지름 3의 점액 늪을 4초 동안 만든다. 늪 안의 적은 25/30/35/40/45% 둔화되고 적 영웅은 0.8초마다 점액 +1. 늪 안의 미니언은 초당 마법 지속 피해(12/17/22/27/32 + 최대 체력 1.5% + 주문력 10%)를 받고, 하린은 미니언 1마리당(최대 6) 초당 마나 1.5와 최대 체력 0.15%를 얻는다.',
      fire(h, c) {
        const d = Math.hypot(c.tx - h.x, c.tz - h.z), dur = 0.35; decal('ring', c.tx, c.tz, 0.5, 3, 0x6fe8b0, dur + 0.1, 0.6);
        if (d < 0.3) { landSwamp(h, h.x, h.z, c.r); return; }
        h.dash = { t: 0, dur, dx: c.dx, dz: c.dz, sp: d / dur, leap: true, land: (hh) => landSwamp(hh, hh.x, hh.z, c.r) }; SND.q(h.x);
      } },
    { name: '점액 연결', ic: '🔗', max: 3, cd: [100, 90, 80], mana: [90, 100, 110], aim: 'line', range: 8.5, w: 1.2, auto: 9.5, cast: 0.4, rec: 0.4, pose: 'r',
      recast(h) { if (h.link) { endLink(h, true); return true; } return false; },
      desc: '8.5 거리의 직선상 첫 적 영웅에게 점액 밧줄을 건다. 연결된 동안 대상이 3보다 멀어지면 거리에 비례해 하린 쪽으로 끌려온다(초당 (거리-3)×1.1/1.4/1.7). 시간 제한은 없고, 대상이 11 이상 멀어지거나 한쪽이 죽거나 하린이 1초 넘게 기절·공중·끌려가거나 R을 다시 누르거나 마나(유지비 초당 14/12/10)가 바닥나면 끊어진다. 마법 피해는 아주 낮고(초당 5/7/9 + 최대 체력 0.8% + 주문력 5%), 대상은 0.8초마다 점액 +1, 하린은 초당 최대 체력의 1.0/1.3/1.6%를 회복한다. 쿨타임은 연결이 끊긴 뒤부터 흐른다. 5중첩이면 대상은 이동 스킬을 못 쓰므로, 중첩이 쌓이기 전에 긴 돌진으로 거리를 벌려야 한다.',
      fire(h, c) {
        addProj({ line: true, heroOnly: true, len: 1.8, rad: 0.25, x: h.x + c.dx * 0.8, y: 1.5, z: h.z + c.dz * 0.8, dx: c.dx, dz: c.dz, speed: 24, range: 8.5, width: 0.9, team: h.team, owner: h, color: 0x6fe8b0,
          onHit: (p, u) => { startLink(h, u, c.r); return true; } });
        SND.q(h.x);
      } },
  ],
  ready(h) { return canCast(h, 0) || canCast(h, 1) || canCast(h, 2); },
  /** 봇 교리: 내가 쌓은 점액 중첩 비율(0~1). 중첩이 쌓인 적은 약해지고 도망도 못 가므로 쿨타임 중에도 붙어서 평타로 중첩을 유지한다 */
  grip(h, foe) { return foe.slSrc === h && foe.sl > 0 ? foe.sl / SL_MAX : 0; },
  bot(h, c) {
    const { fd, roll, ang } = c, dx = Math.sin(ang), dz = Math.cos(ang);
    if (roll && fd > 2.8 && fd < 5.4 && canCast(h, 0)) castSkill(h, 0, dx, dz, 1);
    else if (roll && fd < 4 && canCast(h, 1)) castSkill(h, 1, dx, dz, 1);
    if (roll && fd < 6 && canCast(h, 2)) castSkill(h, 2, dx, dz, Math.min(1, fd / 6.5));
  },
  esc(h, foe, dir) { if (canCast(h, 2)) castSkill(h, 2, h.x - foe.x, h.z - foe.z, 1); },
  gtick(h, dt) { harinTick(h, dt); },
});
{
  const dangerAt = (s) => s.danger(s.foe.x, s.foe.z);
  const inSwamp = (s) => s.h.swamps.some((w) => Math.hypot(s.foe.x - w.x, s.foe.z - w.z) < w.r + 0.5);
  const safe = (s) => !s.underTower && dangerAt(s) < s.hpAbs * 0.45;   // 탱커: 위험 지대가 아니면 붙는다
  const toFoe = (s) => { const a = Math.atan2(s.foe.x - s.h.x, s.foe.z - s.h.z); return [Math.sin(a), Math.cos(a)]; };
  harin.tree = {
    override: NEVER,
    skills: Par(
      // R 해제: 위험하거나(타워 밑) 치명적인 상황에서 적이 아직 건재하면 밧줄을 놓는다
      Seq(Cond((s) => s.h.link && (s.underTower || (s.lethal && s.fp > 0.5))), Act((s) => castSkill(s.h, 3, null, null, null))),
      Sel(
        // R: 도망/확킬 상황이나 교전 개시에서 연결(마나 여유 필요: 유지비)
        CastIf(3, (s) => s.roll && !s.h.link && s.fd < 8.3 && s.h.mp > 150 && s.foe.sl < SL_MAX && safe(s) && s.hpP > 0.4
          && (s.foeFleeing || s.killable || s.fp < 0.4 || (s.grip >= 0.3 && s.fd > 3.6)), AIM(1)),
        // Q: 원거리 적을 끌어와 근접전으로 (위험하지 않을 때 견제 겸용)
        CastIf(0, (s) => s.roll && s.fd > 3.2 && s.fd < 5.4 && safe(s) && s.hpP > 0.45 && !s.lethal, AIM(1)),
        // E: 먼저 적 위로 도약해 늪을 깐다 (이후 W를 늪 안에서)
        CastIf(2, (s) => s.roll && s.fd > 1.5 && s.fd < 6.2 && s.hpP > 0.4 && safe(s) && (s.foeFleeing || s.killable || s.foe.sl >= 1 || s.engaging || s.fd < 5), (s) => [...toFoe(s), Math.min(1, s.fd / 6.5)]),
        // W: 붙어서 속박 + 흡혈 (끌려온 직후 / 도망 방지 / 교전 중)
        CastIf(1, (s) => s.roll && s.fd < 4 && safe(s) && s.hpP > 0.35 && (inSwamp(s) || s.h.cd[2] > 3 || s.h.rank[2] === 0) && (s.engaging || s.foe.sl >= 2 || s.foeFleeing || s.killable || s.retaliate), AIM(1))),
      Cond(() => false)),
    push: NEVER,
    escape: CastIf(2, (s) => s.has && s.fd < 6.5, (s) => { const [x, z] = toFoe(s); return [-x, -z, 1]; }),   // 후퇴 중 E: 뒤로 도약해 늪으로 추격 둔화
  };
}
harin.tree.clear = waveClearSkills;
