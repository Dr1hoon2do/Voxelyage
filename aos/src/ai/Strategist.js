import { G } from '../core/state.js';
import { clamp, rnd } from '../util/math.js';
import { allyMinionsNear } from '../world/Queries.js';
import { canTrade, fightNumbers, gripFight, keepTrade } from './Combat.js';
import { Jungle } from './Jungle.js';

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
const DWELL = { farm: 0, trade: 1.8, fight: 1.8, push: 2, defend: 1.5, jungle: 3, buff: 3, boss: 5, recall: 0, retreat: 1.5, siege: 2.5, base: 0 };
const EAGER = new Set(['trade', 'fight', 'jungle', 'buff', 'boss', 'siege', 'push']);   // 바꿀 때 반응 지연이 붙는 (공격적/자발적) 목표
export class Strategist {
  constructor(bot) { this.bot = bot; this.noise = {}; this.noiseT = 0; this.pend = null; }
  /** 이번 틱 목표를 고른다 (bot.goal 갱신). 점수는 s.U 에 남긴다 */
  decide(s) {
    const { h, bot, D, I, W } = s, cur = bot.goal, U = {}, B = bot;
    if (G.arena) { s.fightLabel = 'fight'; this.commit(s, 'fight', U); return; }   // 아레나: 항상 상대와 교전 (후퇴/귀환/상점/파밍 없음)
    const hpL = 1 - lin(s.hpP, 0.3, 0.9), danger = clamp(s.dangerHere / Math.max(1, s.hpAbs), 0, 1);
    const fav = s.has ? sig(1.6 * (0.7 * (h.level - s.foe.level) + 1.4 * (s.odds - 1) + 0.5 * (s.myReady - s.foeReady))) : 0.5;
    const foeDownT = I.foeDownT, mpP = s.mpP;
    // ---- 상점 여행 가치 ----
    const tripG = Math.max(450, s.planPrice), tripV = lin(h.gold / tripG, 0.8, 1.6), sinceR = lin(G.t - B.lastRecall, 15, 45);
    const tripWant = s.canBuy && h.gold >= tripG && (!s.has || s.fd > 18) && G.t - B.lastRecall > 45 && s.baseD > 14 && !(foeDownT > 8 && s.hpP > 0.5 && h.gold < 1500) && !(s.has && s.foe.recall);
    const laneBusy = W.eAtE >= 2 || W.eNear14 >= 4 || cur === 'defend';
    const recallGood = W.crashed || W.eNear14 === 0 || h.gold >= tripG * 1.8;
    // ---- 후퇴 ----
    const rs = D.retreat / 0.34, k = 0.7 + 0.3 * sinceR, press = (s.has && s.fd < 12 ? (s.fp > s.hpP + 0.15 ? 0.1 : 0.04) : 0) + (s.has && s.fd < 28 ? 0 : 0.1);
    const r0 = (0.16 + 0.04 * tripV) * rs * k + press, r1 = (0.32 + 0.06 * tripV) * rs * k + press;
    const lethalNear = s.has && s.lethal && s.fd < s.foe.range + 6 ? 1 - lin(s.hpP, 0.3, 0.55) : 0;
    U.retreat = Math.max(1 - lin(s.hpP, r0, r1), lethalNear, h.mp < 25 ? 0.9 * (1 - lin(s.hpP, 0.3, 0.6)) : 0);
    // 적 영웅이 한참 못 돌아오고 위험이 낮으면 웬만하면 라인 유지 (푸시 창)
    if (foeDownT > 5 && s.dangerHere < s.hpAbs * 0.4 && s.hpP > D.retreat * 0.6) U.retreat *= 0.6;
    // ---- 구조물 압박/방어 ----
    const sg = W.sieged, tgt = I.target, nexusOpen = !G.nexus[1 - h.team].dead && !G.nexus[1 - h.team].protected;
    const assault = W.eNear >= 3 && W.eNear >= W.aNear + 2;
    const sgUrgent = sg && (sg.q.type === 'nexus' || sg.n >= 3) && allyMinionsNear(h.team, sg.q, sg.q.range + 2) < sg.n;
    U.defend = (sgUrgent ? 0.9 : assault ? 0.8 : 0) * lin(s.hpP, 0.3, 0.5);
    // ---- 교전 ----
    const num = fightNumbers(s);
    const grip = gripFight(s);   // 상대를 붙잡아 둔 상태(하린 점액 중첩)면 쿨타임·승산 문턱 없이 교전 유지
    const tradeOK = s.has && num.a >= num.e && (grip || (cur === 'trade' || cur === 'fight' ? keepTrade(s) : canTrade(s)));
    U.trade = tradeOK ? 0.85 + (s.killable || grip ? 0.12 : 0) : 0;
    s.fightLabel = num.a + num.e > 2 ? 'fight' : 'trade';
    // ---- 파밍 ----
    U.farm = 0.35 + 0.15 * Math.min(1, (W.aN + W.eN) / 4) + (s.enemyMin ? 0.1 : 0) - 0.1 * (1 - fav);   // 라인에 미니언이 없으면 파밍 가치도 낮다
    // ---- 정글: 웨이브를 안전하게 비울 수 있을 때만 (곧 우리 타워에 박힐 웨이브가 있으면 가지 않는다) ----
    const leaveOK = (W.eNear14 === 0 || W.aN > W.eN + 2) && W.eNear < 3 && !(W.eAtE >= 1) && !assault;
    let jg = null; s.leaveOK = leaveOK;
    const inJg = (cur === 'jungle' || cur === 'buff' || cur === 'boss') && !!B.camp;
    if ((s.hpP > 0.5 || (inJg && s.hpP > 0.25)) && U.retreat < (inJg ? 0.6 : 0.3) && !(s.has && s.fd < 14 && !s.foeCC && s.fp > 0.3) && s.level >= 2) jg = Jungle.pick(s);
    if (jg && !jg.c.alive) jg = null;
    s.jg = jg;
    if (jg && leaveOK) U[jg.kind] = Jungle.utility(jg) * lin(s.hpP, 0.35, 0.6) * (G.t - B.jgDoneT < 4 ? 0.9 : 1);
    if (jg && B.camp === jg.c && inJg && !assault && !sgUrgent) U[jg.kind] = Math.max(U[jg.kind] || 0, 0.8 * lin(s.hpP, 0.25, 0.4));   // 이미 싸우는 캠프는 위급하지 않으면 끝낸다
    // ---- 푸시/동행 ----
    const behind = (W.adv <= -2.5 && W.aFront !== null && W.eFront !== null && W.eFront - W.aFront > -6) || (s.has && s.foe.level >= h.level + 2);
    let push = 0.9 * lin(foeDownT, 3, 9) * lin(s.hpP, 0.4, 0.7);
    if (W.aN >= 3 && W.adv >= (s.cau ? 2 : -0.5) && s.hpP > 0.6 && !behind && !s.sustain) push = Math.max(push, 0.66 + 0.02 * clamp(W.adv, 0, 8));   // 웨이브와 함께 전진 (우세할수록 더)
    if (!leaveOK && jg && W.aN >= 3 && s.hpP > 0.6) push = Math.max(push, 0.7);                                       // 정글 가기 전 웨이브를 적 타워에 박아 둔다
    if (tripWant && !W.crashed && W.aN >= 3 && s.hpP > 0.6 && !behind) push = Math.max(push, 0.7);                   // 귀환 전 웨이브 박기(crash)
    U.push = push * lin(s.hpP, 0.3, 0.5);
    // ---- 공성 ----
    U.siege = 0;
    if (tgt) {
      const cover = allyMinionsNear(h.team, tgt, tgt.range + 3) + I.allies.filter((a) => a !== h && Math.hypot(a.x - tgt.x, a.z - tgt.z) < tgt.range + 6).length;
      const stale = I.stale, late = G.t > 480 && stale > 45, need = late ? 1 : 2;
      const quick = tgt.hp < tgt.maxhp * 0.3 && s.hpP > 0.5;
      let v = 0;
      if (tgt.type === 'inhib') v = 0.9;   // 억제기는 공격하지 않아 엄호 없이도 친다
      else if (tgt.type === 'nexus') v = cover >= 1 || foeDownT > 4 || stale > 40 ? 1.05 : 0;
      else if (cover >= need || quick || (foeDownT > 8 && cover >= 1)) v = 0.9;
      if (late && cover >= 1) v = Math.max(v, 0.92);   // 교착 해소: 오래 압박이 없으면 미니언 한 기만 있어도 들어간다
      U.siege = v * lin(s.hpP, 0.35, 0.6) * (s.has && s.fd < 12 && s.foeDanger > s.hpAbs * 0.4 ? 0.7 : 1);
      s.siegeTgt = tgt; s.cover = cover; s.late = late;
    }
    // 교착 해소: 오래 압박이 없으면 정글/파밍보다 공성·푸시를 우선한다
    if (I.stale > 75 && G.t > 480) { U.farm -= 0.12; for (const j of ['jungle', 'buff', 'boss']) if (U[j]) U[j] -= 0.2; U.push = Math.max(U.push, 0.66 * lin(s.hpP, 0.4, 0.6)); }
    // ---- 귀환 ----
    U.recall = tripWant && !laneBusy && recallGood ? (0.55 + 0.35 * lin(h.gold / tripG, 1, 2)) : 0;
    s.tripWant = tripWant;
    // ---- 분수(기지): 구매·회복 ----
    const leaveEarly = (sg && s.hpP > 0.6 && mpP > 0.3 && sgUrgent) || (foeDownT > 6 && s.hpP > 0.7 && mpP > 0.4) || (sg && sg.q.type === 'nexus' && s.hpP > 0.5);
    if (s.inB && (cur === 'base' ? (s.hpP < 0.93 || mpP < 0.75 || s.canBuy && h.gold >= 300) : (s.hpP < 0.93 || mpP < 0.75 || s.canBuy)) && !leaveEarly) {
      this.commit(s, 'base', U); return;
    }
    // ---- 선택: 점수 + 현재 목표 가산점 + 난이도 잡음 ----
    if (G.t >= this.noiseT) { this.noiseT = G.t + 1.5; for (const g in DWELL) this.noise[g] = rnd(-1, 1) * D.noise; }
    const curK = cur === 'fight' ? 'trade' : cur;
    if (curK === 'retreat' && !s.inB && s.hpP < 0.5) U.retreat = Math.max(U.retreat, 0.7);                              // 후퇴는 어느 정도 회복될 때까지 이어간다
    if ((curK === 'recall' || curK === 'retreat') && h.recall) U[curK] = Math.max(U[curK], 1.1);                         // 귀환 채널 중엔 유지
    if (curK === 'recall' && !s.inB && s.canBuy && !(s.has && s.fd < 10 && s.fp > 0.4)) U.recall = Math.max(U.recall, 0.75);   // 상점 여행은 분수에 닿을 때까지
    let want = 'farm', bs = -9;
    for (const g in U) { const v = U[g] + (g === curK ? 0.15 : 0) + (this.noise[g] || 0); if (v > bs) { bs = v; want = g; } }
    if (bs < 0.2) want = 'farm';
    let best = want;
    const urgent = want === 'retreat' || want === 'recall' || want === 'defend' || cur === 'base';
    if (want === curK || urgent || !EAGER.has(want)) this.pend = null;
    if (want !== curK && !urgent) {
      if (G.t - B.goalT < (DWELL[cur] || 0) && !s.abort) best = curK;
      else if (EAGER.has(want) && !EAGER.has(curK)) {   // 반응 지연: 새 공격적 목표가 한동안 계속 최선이어야 전환
        if (!this.pend || this.pend.goal !== want) this.pend = { goal: want, at: G.t + D.react * rnd(0.2, 0.7) };
        if (G.t < this.pend.at) best = curK;
      }
    }
    if (best === 'trade') best = s.has ? s.fightLabel : 'farm';
    if (best === 'jungle' || best === 'buff' || best === 'boss') { if (!jg || !(best in U)) best = 'farm'; else { B.camp = jg.c; best = jg.kind; } }
    this.commit(s, best, U);
  }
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
