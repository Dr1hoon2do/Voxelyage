import { HeroDef } from './HeroDef.js';
import { G } from '../core/state.js';
import { canCast, castSkill } from './Skills.js';
import { LUM, P_CDR, P_MS, castSanctum, castStrike, castWard, castWave, lumPassive, lumTick } from './luminaKit.js';
import { NEVER, wavePack } from '../ai/heroTreeKit.js';
import { OK, FAIL } from '../ai/bt.js';
import { rand } from '../util/math.js';

export const lumina = new HeroDef({
  id: 'lumina', name: '루미나', title: '서포터 · 빛의 여사제', model: 'xbot', tint: 0xffe9a8, melee: false, pspeed: 16, proj: [LUM, 0xfff2c0],
  base: { hp: 480, hpg: 80, mp: 420, mpg: 55, ad: 40, adg: 2.4, ap: 0, apg: 0, armor: 22, armorg: 2.4, mr: 30, mrg: 1.3, as: 0.65, asg: 0.02, ms: 330, range: 5.5, hr: 1.2 },
  lw: [2, 2, 1.5, 0], build: ['dring', 'bMag', 'herbal', 'witchring', 'l_moon', 'clockglove', 'sage', 'l_guardrune', 'l_hat', 'l_runeshield'],
  passive: {
    name: '기도의 걸음', ic: '🙏', desc: '최근 4초 동안 피해를 주지도 받지도 않았다면 이동 속도 +20%. 전투 중에는 이동 속도 대신 스킬 가속 +12.',
    tick(h) { lumPassive(h); },
    text(h) { return G.t - Math.max(h.lastDmgT, h.lastDealT) < 4 ? '⏱ 스킬 가속 +' + P_CDR : '🏃 이동 속도 +' + P_MS * 100 + '%'; },
  },
  sk: [
    { name: '천벌', ic: '⚡', max: 5, cd: [9, 8.5, 8, 7.5, 7], mana: [55, 58, 61, 64, 67], aim: 'ground', range: 7.5, radius: 2.2, cast: 0.25, rec: 0.3, pose: 'q',
      desc: '지정한 지점(7.5)에 경고 원이 생기고 1초 뒤 하늘에서 빛줄기가 내려와 반지름 2.2의 적에게 마법 피해(60/95/130/165/200 + 주문력 50%)를 주고 1.5초 동안 35% 둔화시킨다.',
      fire: castStrike },
    { name: '성스러운 가호', ic: '🕊', max: 5, cd: [14, 13, 12, 11, 10], mana: [60, 62, 64, 66, 68], aim: 'ground', range: 7, radius: 1.2, ally: true, cast: 0.2, rec: 0.3, pose: 'w',
      desc: '조준점에 가장 가까운 아군 하나(자신 포함, 탭하면 체력 비율이 가장 낮은 아군)에게 4초 동안 보호막(70/100/130/160/190 + 주문력 50%)을 씌우고 다음 기본 공격 또는 스킬을 강화한다. 강화된 공격에 맞은 적은 최대 체력의 4/5/6/7/8% + 25/40/55/70/85(+ 주문력 30%)의 마법 피해를 추가로 받는다. 보호막 지속 시간 안에 쓰지 않으면 강화도 사라진다.',
      fire: castWard },
    { name: '축복의 성역', ic: '✨', max: 5, cd: [16, 15, 14, 13, 12], mana: [70, 72, 74, 76, 78], aim: 'ground', range: 6.5, radius: 3.2, cast: 0.25, rec: 0.3, pose: 'e',
      desc: '지정한 지점에 반지름 3.2의 성역을 4.5초 동안 펼친다. 위의 아군은 이동 속도 +20%와 초당 최대 체력 1.2~2% 회복, 적은 20~40% 둔화와 초당 마법 피해(14/20/26/32/38 + 주문력 12%)를 받는다.',
      fire: castSanctum },
    { name: '심판의 파동', ic: '🔔', max: 3, cd: [95, 85, 75], mana: [110, 120, 130], aim: 'ground', range: 7, radius: 5, ally: true, cast: 0.4, rec: 0.4, pose: 'r',
      desc: '아군 하나(자신 포함)를 중심으로 전방위 파동을 일으켜 반지름 5의 적에게 마법 피해(120/190/260 + 주문력 60%)를 주고 3.5만큼 밀어낸다. 밀려난 적은 2.4초 동안 40% 둔화된다.',
      fire: castWave },
  ],
  gtick(h, dt) { lumTick(h, dt); },
});

{
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const aimAt = (h, p, rng) => { const d = dist(h, p); return d < 0.3 ? [0, 0, 0.15] : [(p.x - h.x) / d, (p.z - h.z) / d, Math.min(1, d / rng)]; };
  const cast = (s, k, p, rng) => { castSkill(s.h, k, ...aimAt(s.h, p, rng)); return OK; };
  const minionsAt = (h, p, r) => G.units.filter((u) => !u.dead && u.team !== h.team && u.type === 'minion' && dist(u, p) < r).length;
  // 한 판단: R(아군 위기/적 밀집) > W(교전·피격 아군) > E(교전 장판) > Q(영웅/웨이브 견제). 아군이 없으면 자신이 대상
  const support = (s) => {
    const { h, B, D } = s; if (h.dead || h.cast || h.dash || h.stunT > 0 || G.t < (B.supT || 0)) return FAIL;
    B.supT = G.t + 0.3; if (rand() >= D.skillProb) return FAIL;
    const al = s.I.allies, foes = s.I.foes, foesAt = (p, r) => foes.filter((e) => dist(e, p) < r).length;
    if (canCast(h, 3)) {
      let best = null, bs = 0;
      for (const a of al) { if (dist(h, a) > 7.5) continue; const fh = foesAt(a, 5), sc = fh ? fh * 2 + Math.min(6, minionsAt(h, a, 5)) * 0.5 + (a.hp / a.maxhp < 0.4 ? 3 : 0) : 0; if (sc > bs) { bs = sc; best = a; } }
      if (best && bs >= 3) return cast(s, 3, best, 7);
    }
    if (canCast(h, 1)) {
      let best = null, bp = 2;
      for (const a of al) {
        if (dist(h, a) > 7 || (a.wBuf && G.t < a.wBuf.until)) continue; const p = a.hp / a.maxhp;
        if ((foesAt(a, 9) || G.t - a.lastDmgT < 2 || (p < 0.6 && minionsAt(h, a, 6))) && p < bp) { bp = p; best = a; }
      }
      if (best) return cast(s, 1, best, 7);
    }
    if (s.has && s.fd < 8.5 && canCast(h, 2) && s.hpP > 0.3) return cast(s, 2, { x: s.foe.x + (s.foe.vx || 0) * 0.4, z: s.foe.z + (s.foe.vz || 0) * 0.4 }, 6.5);
    if (canCast(h, 0)) {
      if (s.has && s.fd < 7.5 && !s.underTower) { const lt = 0.9 * D.lead; return cast(s, 0, { x: s.foe.x + (s.foe.vx || 0) * lt, z: s.foe.z + (s.foe.vz || 0) * lt }, 7.5); }
      const w = wavePack(h, 2.2);
      if (w.n >= 3 && h.mp > h.maxmp * 0.4 && (!s.has || s.fd > 9)) return cast(s, 0, w.u, 7.5);
    }
    return FAIL;
  };
  lumina.tree = {
    override: NEVER, skills: support, clear: support, push: NEVER,
    escape: (s) => (s.has && s.fd < 5 && canCast(s.h, 3) ? cast(s, 3, s.h, 7) : FAIL),
  };
}
