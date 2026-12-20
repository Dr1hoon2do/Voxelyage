import { G } from '../core/state.js';
import { clamp } from '../util/math.js';

/* ======================================================================
   전략 계층(Strategist): 효용(utility) 점수로 '지금 무엇을 할지(goal)'를 고른다. 실행은 Tactics 의 목표별 행동 트리.
   goal: farm(막타/라인 관리) trade(견제·소규모 교전) fight(팀 교전) push(웨이브와 전진) defend(구조물 방어/웨이브 요격)
         jungle(캠프) buff(버프 캠프) boss(보스) recall(귀환 채널·상점 여행) retreat(후퇴·회복) siege(구조물 철거) base(분수: 구매·회복)
   안정화: 현재 목표 가산점(+0.15) · 목표별 최소 유지시간(DWELL, 위급(s.abort)·긴급 목표는 예외) · 공격적 목표로 바꿀 때 난이도별 반응 지연
           · 난이도별 점수 잡음(D.noise: 약한 난이도일수록 판단이 흔들린다)
   곡선: lin(x,a,b)=clamp((x-a)/(b-a),0,1)   sig(x)=1/(1+e^-x)
     farm   = .5 + .1(사거리 내 적 미니언) - .1(1-fav)                fav = sig(1.6(.7Δlevel + 1.4(odds-1) + .5(내 준비 스킬-적 준비 스킬)))
     trade  = canTrade/keepTrade 통과 시 .85 (확정 킬 +.12)             수적 열세(반경 20 내 적 > 아군)면 0
     retreat= max(1-lin(hp,r0,r1), 치명 위협, 마나 고갈)  r0,r1 = (.16+.04 tripV, .32+.06 tripV)(D.retreat/.34)(.7+.3 sinceR) + 눌림
     recall = 상점 여행: 살 수 있고(golden ≥ tripG) 웨이브가 박혔거나 안전할 때 .55~.9
     push   = max(.9 lin(적 영웅 부재,3,9) lin(hp,.4,.7), 웨이브 우세 동행 .62, 귀환·정글 전 웨이브 밀어넣기 .7)
     defend = (구조물 공략 중 .9 / 공세 .8) lin(hp,.3,.5)   siege = 아군 미니언 엄호 ≥ need 이거나 마무리일 때 .9~1.05
     jungle/buff/boss = Jungle.utility (.35~.85) × lin(hp,.35,.6) — 웨이브가 안전하게 비울 수 있을 때(leaveOK)만
   ====================================================================== */
export const lin = (x, a, b) => clamp((x - a) / (b - a), 0, 1), sig = (x) => 1 / (1 + Math.exp(-x));
export const DWELL = { farm: 0, trade: 1.8, fight: 1.8, push: 2, defend: 1.5, jungle: 3, buff: 3, boss: 5, recall: 0, retreat: 1.5, siege: 2.5, base: 0, gank: 1.5 };
export const EAGER = new Set(['trade', 'fight', 'jungle', 'buff', 'boss', 'siege', 'push']);   // 바꿀 때 반응 지연이 붙는 (공격적/자발적) 목표
export class Strategist {
  constructor(bot) { this.bot = bot; this.noise = {}; this.noiseT = 0; this.pend = null; }
  /** 이번 틱 목표를 고른다 (bot.goal 갱신): 맵/모드의 GoalPolicy 에 맡긴다. 점수는 s.U 에 남긴다 */
  decide(s) { s.policy.decide(this, s); }
  commit(s, g, U) {
    const B = this.bot;
    if (g !== B.goal) {
      if ((B.goal === 'jungle' || B.goal === 'buff' || B.goal === 'boss') && B.camp && !B.camp.alive) { B.stats.camps++; B.jgDoneT = G.t; }
      B.stats.switches++; B.goal = g; B.goalT = G.t;
    }
    if (g !== 'jungle' && g !== 'buff' && g !== 'boss') B.camp = null;
    s.U = U; s.goal = g; const { W, I } = s, tgt = I.target; B.dbg = { goal: g, U, t: G.t, jg: s.jg && { k: s.jg.kind, v: s.jg.val, dmg: s.jg.dmg }, leaveOK: s.leaveOK, W: { aN: W.aN, eN: W.eN, aAtE: W.aAtE, eAtE: W.eAtE, adv: +W.adv.toFixed(1) }, stale: Math.round(I.stale), cover: s.cover, tgt: tgt && tgt.key };
  }
}
