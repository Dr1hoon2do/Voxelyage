import { HeroDef } from './HeroDef.js';
import { G } from '../core/state.js';
import { canCast, castSkill } from './Skills.js';
import { AZ, Q_RANGE, azOf, azPassive, azTick, castAura, castBind, castBlast, castBolt, hasAura } from './azureKit.js';
import { NEVER, wavePack } from '../ai/heroTreeKit.js';
import { OK, FAIL } from '../ai/bt.js';
import { rand } from '../util/math.js';

export const azure = new HeroDef({
  id: 'azure', name: '아즈린', title: '마법사 · 푸른 마법사', model: 'xbot', tint: AZ, melee: false, pspeed: 18, proj: [AZ, 0x9fd8ff],
  base: { hp: 520, hpg: 84, mp: 400, mpg: 50, ad: 44, adg: 2.2, ap: 0, apg: 0, armor: 22, armorg: 2.4, mr: 30, mrg: 1.3, as: 0.66, asg: 0.02, ms: 330, range: 6.5, hr: 1.2 },
  lw: [2, 2, 1.5, 0], build: ['dring', 'bMag', 'herbal', 'witchring', 'l_thunder', 'clockglove', 'sage', 'l_hat', 'l_moon', 'l_fuse'],
  passive: {
    name: '푸른 여운', ic: '🔷', desc: '스킬을 쓴 뒤 첫 기본 공격이 대상 주변 반경 2의 적에게 기본 공격 피해(대상 제외)와 추가 마법 피해(14 + 레벨×3 + 주문력 40%)를 준다. 마법의 기운 중이면 피해를 입은 적이 1.2초 동안 30% 둔화된다.',
    tick() {}, onHit(h, t) { azPassive(h, t); },
    text(h) { const A = azOf(h); return (A.aura > 0 ? '🔵 기운 ' + A.aura.toFixed(1) + 's ' : '') + (A.p ? '✦ 강화 평타' : ''); },
  },
  sk: [
    { name: '푸른 탄', ic: '🔹', max: 5, cd: [7, 6.5, 6, 5.5, 5], mana: [45, 48, 51, 54, 57], aim: 'line', range: Q_RANGE, w: 1.6, auto: 9.5, cast: 0.2, rec: 0.3, pose: 'q',
      desc: '푸른 마법 투사체를 직선으로 쏴 최대 3명에게 마법 피해(55/85/115/145/175 + 주문력 55%)를 준다. 첫 대상에게는 기본 공격 적중 효과가 적용된다. 마법의 기운 중에는 사거리가 2배(8→16).',
      fire: castBolt },
    { name: '푸른 폭발', ic: '💠', max: 5, cd: [10, 9.5, 9, 8.5, 8], mana: [60, 63, 66, 69, 72], aim: 'ground', range: 7.5, radius: 2.4, cast: 0.2, rec: 0.3, pose: 'w',
      desc: '지정한 지점(7.5)에 경고 원이 생기고 1초 뒤 반지름 2.4의 적에게 마법 피해(70/110/150/190/230 + 주문력 60%)와 1.5초 동안 30% 둔화를 준다. 마법의 기운 중에는 0.25초 만에 폭발한다.',
      fire: castBlast },
    { name: '푸른 속박', ic: '🔮', max: 5, cd: [12, 11.5, 11, 10.5, 10], mana: [55, 58, 61, 64, 67], aim: 'ground', range: 7, radius: 1.2, cast: 0.15, rec: 0.25, pose: 'e',
      desc: '조준점에 가장 가까운 적(영웅 우선, 사거리 7) 하나에게 마법 피해(60/90/120/150/180 + 주문력 50%)를 주고 2초 동안 35~55% 둔화시킨다. 마법의 기운 중에는 둔화 대신 1~1.4초 동안 속박한다.',
      fire: castBind },
    { name: '마법의 기운', ic: '🌀', max: 3, cd: [14, 12.5, 11], mana: [30, 32, 34], aim: 'self', cast: 0.1, rec: 0.2, pose: 'r',
      desc: '2초 동안 마법의 기운을 얻는다. 이동 속도 +50/60/70%로 시작해 지속 시간 동안 천천히 0으로 줄어든다. 기운 중: Q 사거리 2배, W 0.25초 폭발, E 속박, 패시브 둔화.',
      fire: castAura },
  ],
  gtick(h, dt) { azTick(h, dt); },
});

{
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const cast = (s, k, p, rng) => { const h = s.h, d = dist(h, p); castSkill(h, k, d < 0.3 ? 0 : (p.x - h.x) / d, d < 0.3 ? 0 : (p.z - h.z) / d, Math.min(1, Math.max(0.15, d / rng))); return OK; };
  // 평소 Q/W 견제 → 근접하면 R→E(속박) → 기운 중엔 Q 장거리/W 즉발 폭발
  const mage = (s) => {
    const { h, D } = s; if (h.dead || h.cast || h.dash || h.stunT > 0 || !s.has) return FAIL;
    if (rand() >= D.skillProb) return FAIL;
    const f = s.foe, fd = s.fd, aura = hasAura(h), lt = aura ? 0.25 : 1 * D.lead, at = { x: f.x + (f.vx || 0) * lt, z: f.z + (f.vz || 0) * lt };
    if (fd < 4.5 && !aura && canCast(h, 3) && (!canCast(h, 2) || fd < 3)) return cast(s, 3, h, 1);
    if (fd < 6.5 && canCast(h, 2)) return cast(s, 2, f, 7);
    if (aura) {
      if (fd < 7.5 && canCast(h, 1)) return cast(s, 1, at, 7.5);
      if (fd < Q_RANGE * 2 - 1 && canCast(h, 0)) return cast(s, 0, at, 1);
    }
    if (fd < 7 && canCast(h, 0)) return cast(s, 0, at, 1);
    if (fd < 7.5 && !s.underTower && canCast(h, 1)) return cast(s, 1, at, 7.5);
    return FAIL;
  };
  const clear = (s) => {
    const h = s.h; if (h.dead || h.cast || h.dash || h.stunT > 0 || rand() >= s.D.skillProb) return FAIL;
    if (s.has && s.fd < 8) return mage(s);
    const w = wavePack(h, 2.4);
    if (w.n >= 3 && h.mp > h.maxmp * 0.4 && canCast(h, 1)) return cast(s, 1, w.u, 7.5);
    if (w.n >= 2 && h.mp > h.maxmp * 0.6 && canCast(h, 0)) return cast(s, 0, w.u, 1);
    return FAIL;
  };
  azure.tree = {
    override: NEVER, skills: mage, clear, push: NEVER,
    escape: (s) => (s.has && s.fd < 5 && !hasAura(s.h) && canCast(s.h, 3) ? cast(s, 3, s.h, 1) : FAIL),
  };
}
