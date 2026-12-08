import { G } from '../core/state.js';
import { clamp, dist } from '../util/math.js';
import { campList } from '../world/Lane.js';
import { heroDps } from './BotActions.js';

/* ======================================================================
   정글 평가(Jungle): 캠프를 '지금 잡을 수 있는가 / 잡을 가치가 있는가'로 점수화한다.
   캠프 몬스터는 자기를 때린 영웅만 쫓으므로(Monster.js) 예상 피해 = 처치 순서대로 누적한 몬스터 DPS × 걸리는 시간.
   영웅 DPS 는 평타 + 스킬 보정(×1.25), 보스는 근처 아군 영웅 수만큼 피해가 분산되고 딜이 합쳐진다.
   반환 후보: { c(캠프), kind('jungle'|'buff'|'boss'), val(초당 보상 가치), dmg(예상 피해), ttk(처치 시간), travel(이동 시간) }
   ====================================================================== */
const JG_GOALS = new Set(['jungle', 'buff', 'boss']);
const BUFF_VALUE = { mana: 40, power: 55, team: 250 };   // 처치 버프의 골드 환산 가치
export class Jungle {
  /** 캠프 c 평가 (null = 지금은 부적합). lenient: 이미 교전 중이라 문턱을 완화 */
  static assess(s, c, lenient = false) {
    const h = s.h, ms = c.members.filter((m) => !m.dead);
    if (!c.alive || !ms.length) return null;
    const boss = c.kind === 'boss', buff = !!c.buff && !boss, own = c.side === (h.team === 0 ? -1 : 1) || boss;
    // 적 영웅이 캠프 근처에 있으면 건드리지 않는다 (교전 위험). 적 반쪽 정글은 적이 오래 죽어 있거나 멀 때만
    for (const e of s.I.foes) if (dist(e, c) < 24) return null;
    if (!own && !(s.I.foeDownT > 8 || (s.level >= 7 && !s.has) || s.fd > 45)) return null;
    let allies = 0; for (const a of s.I.allies) if (a !== h && dist(a, c) < 30) allies++;
    const armor = ms.reduce((a, m) => a + m.armor, 0) / ms.length, myDps = (heroDps(h, { armor }) * 1.25) * (1 + allies * 0.8);
    ms.sort((a, b) => a.hp - b.hp);
    let cum = 0, dmg = 0, gold = 0, xp = 0;
    for (const m of ms) { cum += m.hp / Math.max(1, myDps); dmg += m.dmg * m.as * 100 / (100 + Math.max(0, h.armor)) * cum; gold += m.gold; xp += m.xp; }
    dmg /= 1 + allies;
    const ttk = cum, frac = (boss ? 0.55 : buff ? 0.6 : 0.65) + (lenient ? 0.25 : 0);
    if (dmg > s.hpAbs * frac || (boss && h.level < 6 && allies === 0)) return null;
    if (ttk > 70) return null;
    const travel = dist(h, c) / (h.baseMs || 6);
    if (travel > 22) return null;
    const bonus = (c.buff ? BUFF_VALUE[c.buff] || 0 : 0) + (boss ? 100 : 0);
    return { c, kind: boss ? 'boss' : buff ? 'buff' : 'jungle', val: (gold + xp * 0.6 + bonus) / (travel + ttk + 4) * (own ? 1 : 0.7), dmg, ttk, travel };
  }
  /** 가장 가치가 큰 후보 (현재 캠프에는 가산점으로 갈아타기 방지) */
  static pick(s) {
    const bot = s.bot; if (G.t < (bot.jgT || 0) && bot.jgBest !== undefined) return bot.jgBest;
    bot.jgT = G.t + 0.4; let best = null, bv = 0;
    // 교전 중인 캠프는 끝까지 (캠프를 갈아타면 먼저 건드린 몬스터가 쫓아오거나 회복해 버린다)
    if (bot.camp && bot.camp.alive && JG_GOALS.has(bot.goal)) { const r = Jungle.assess(s, bot.camp, true); if (r) return (bot.jgBest = r); }
    for (const c of campList()) {
      const cur = bot.camp === c, r = Jungle.assess(s, c, cur && JG_GOALS.has(bot.goal));
      if (!r) continue; const v = r.val * (cur ? 1.35 : 1);
      if (v > bv) { bv = v; best = r; }
    }
    return (bot.jgBest = best);
  }
  /** 가치 → 효용 (0.4 ~ 0.9) */
  static utility(r) { return 0.4 + 0.5 * clamp(r.val / 7, 0, 1); }
}
