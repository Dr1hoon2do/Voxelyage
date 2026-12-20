import { G } from '../core/state.js';
import { clamp, rnd } from '../util/math.js';
import { allyMinionsNear } from '../world/Queries.js';
import { canTrade, fightNumbers, gripFight, keepTrade } from './Combat.js';
import { Jungle } from './Jungle.js';
import { DWELL, EAGER, lin, sig } from './Strategist.js';
import { gankUpdate, partnerOf } from './Roles.js';

/* ======================================================================
   GoalPolicy: '이 모드에서 봇이 어떤 목표를 어떻게 고르는가'. 맵/모드(MAP_SPECS[..].policy 키)가 정책을 고르고, Strategist.decide 는 s.policy.decide 에 위임한다.
     CanyonPolicy  협곡: 효용(utility) 점수로 farm/trade/fight/push/defend/jungle/buff/boss/recall/retreat/siege/base 중 선택 (곡선·안정화 설명은 Strategist.js 머리말)
     DuelPolicy    결투(아레나): 항상 fight (후퇴/귀환/상점/파밍 없음). 상점 없음, 죽거나 게임이 끝나면 가만히
   새 모드(예: ARAM) = MAP_SPECS 에 맵 한 줄 + 여기에 GoalPolicy 하위 클래스 하나 + POLICIES 등록. 맵이 제공하지 않는 목표는 available() 로 후보에서 빠진다.
   ====================================================================== */
export class GoalPolicy {
  constructor() { this.shop = true; }   // shop: 봇이 상점을 쓰는가 (false 면 주어진 아이템만)
  /** 목표 g 를 이 맵에서 고를 수 있는가 (맵 능력으로 판단) */
  available(g, map) {
    if (g === 'jungle' || g === 'buff' || g === 'boss') return map.has.camps;
    if (g === 'siege' || g === 'defend') return map.has.structures;
    if (g === 'recall' || g === 'base') return map.has.fountain;
    return true;
  }
  /** 봇 입력을 완전히 멈추는가 (예: 결투가 끝났다) */
  frozen(_h) { return false; }
  decide(_st, _s) { throw new Error('GoalPolicy.decide 구현 필요'); }
}
export class CanyonPolicy extends GoalPolicy {
  decide(st, s) {
    const { h, bot, D, I, W } = s, cur = bot.goal, U = {}, B = bot;
    const jgr = h.role === 'jungle', sup = h.role === 'support', gl = jgr ? gankUpdate(s) : null;   // 정글러(라인 없음, 갱킹)/서포터(원딜 동행) 역할 (5v5): 역할이 없으면 두 값 모두 false
    const hpL = 1 - lin(s.hpP, 0.3, 0.9), danger = clamp(s.dangerHere / Math.max(1, s.hpAbs), 0, 1);
    const fav = s.has ? sig(1.6 * (0.7 * (h.level - s.foe.level) + 1.4 * (s.odds - 1) + 0.5 * (s.myReady - s.foeReady))) : 0.5;
    const foeDownT = I.foeDownT, mpP = s.mpP;
    // ---- 상점 여행 가치 ----
    const tripG = Math.max(450, s.planPrice), tripV = lin(h.gold / tripG, 0.8, 1.6), sinceR = lin(G.t - B.lastRecall, 15, 45);
    const decisive = !!I.target && (I.target.twin || I.target.type === 'nexus');   // 쌍둥이/넥서스가 열렸다: 상점·정글·버프로 시간을 쓰지 않는다 (이 구간에 웨이브가 박혀 있어도 영웅이 자리를 비워 열린 채 수백 초를 흘려보냈다)
    const tripWant = !decisive && s.canBuy && h.gold >= tripG && (!s.has || s.fd > 18) && G.t - B.lastRecall > 45 && s.baseD > 14 && !(foeDownT > 8 && s.hpP > 0.5 && h.gold < 1500) && !(s.has && s.foe.recall);
    const laneBusy = !jgr && (W.eAtE >= 2 || W.eNear14 >= 4 || cur === 'defend');
    const recallGood = jgr || W.crashed || W.eNear14 === 0 || h.gold >= tripG * 1.8;
    // ---- 후퇴 ----
    const rs = D.retreat / 0.34, k = 0.7 + 0.3 * sinceR, press = (s.has && s.fd < 12 ? (s.fp > s.hpP + 0.15 ? 0.1 : 0.04) : 0) + (s.has && s.fd < 28 ? 0 : 0.1);
    const r0 = (0.16 + 0.04 * tripV) * rs * k + press, r1 = (0.32 + 0.06 * tripV) * rs * k + press;
    const lethalNear = s.has && s.lethal && s.fd < s.foe.range + 6 ? 1 - lin(s.hpP, 0.3, 0.55) : 0;
    U.retreat = Math.max(1 - lin(s.hpP, r0, r1), lethalNear, h.mp < 25 ? 0.9 * (1 - lin(s.hpP, 0.3, 0.6)) : 0);
    // 적 영웅이 한참 못 돌아오고 위험이 낮으면 웬만하면 라인 유지 (푸시 창)
    if (foeDownT > 5 && s.dangerHere < s.hpAbs * 0.4 && s.hpP > D.retreat * 0.6) U.retreat *= 0.6;
    // ---- 구조물 압박/방어 ----
    const sg = W.sieged, tgt = I.target;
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
    U.farm = jgr ? 0.12 : 0.35 + 0.15 * Math.min(1, (W.aN + W.eN) / 4) + (s.enemyMin ? 0.1 : 0) - 0.1 * (1 - fav);   // 라인에 미니언이 없으면 파밍 가치도 낮다
    // ---- 정글: 웨이브를 안전하게 비울 수 있을 때만 (곧 우리 타워에 박힐 웨이브가 있으면 가지 않는다) ----
    const leaveOK = jgr || (W.eNear14 === 0 || W.aN > W.eN + 2) && W.eNear < 3 && !(W.eAtE >= 1) && !assault;
    let jg = null; s.leaveOK = leaveOK;
    const inJg = (cur === 'jungle' || cur === 'buff' || cur === 'boss') && !!B.camp;
    if ((s.hpP > 0.5 || (inJg && s.hpP > 0.25)) && U.retreat < (inJg ? 0.6 : 0.3) && !(s.has && s.fd < 14 && !s.foeCC && s.fp > 0.3) && s.level >= (jgr ? 1 : 2) && (jgr || !h.role)) jg = Jungle.pick(s);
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
      const cover = allyMinionsNear(h.team, tgt, tgt.range + 1) + I.allies.filter((a) => a !== h && Math.hypot(a.x - tgt.x, a.z - tgt.z) < tgt.range + 6).length;
      const stale = I.stale, late = G.t > 480 && stale > 45, need = late ? 1 : 2;
      const quick = tgt.hp < tgt.maxhp * 0.3 && s.hpP > 0.5;
      let v = 0;
      if (tgt.type === 'inhib') v = 0.9;   // 억제기는 공격하지 않아 엄호 없이도 친다
      else if (tgt.type === 'nexus') v = cover >= 1 || foeDownT > 4 || stale > 40 ? 1.05 : 0;
      else if (cover >= need || quick || (foeDownT > 8 && cover >= 1) || (late && foeDownT > 4 && s.hpP > 0.8)) v = 0.9;   // 후반: 적 영웅이 죽어 있는 동안은 엄호 없이도 밀어붙인다
      if (decisive && stale > 40 && G.t > 480 && s.hpP > 0.75) v = Math.max(v, 0.92);   // 웨이브가 쌍둥이/넥서스에 닿지 못해 엄호가 영영 없으면: 구조물 체력은 회복되지 않으므로 체력이 가득할 때 홀로 들어가 깎고(후퇴 문턱까지) 나온다
      if (late && cover >= 1) v = Math.max(v, 0.92);   // 교착 해소: 오래 압박이 없으면 미니언 한 기만 있어도 들어간다
      const fin = tgt.hp < 400 && s.hpP > 0.3;   // 마무리: 몇 초면 부서지는 구조물은 체력이 낮아도 끝낸다 (도망쳐 봐야 구조물 체력은 회복되지 않아 다음 왕복이 필요해진다)
      U.siege = v * (fin ? 1 : cover >= 3 ? lin(s.hpP, 0.25, 0.45) : lin(s.hpP, 0.35, 0.6)) * (s.has && s.fd < 12 && s.foeDanger > s.hpAbs * 0.4 ? 0.7 : 1);
      s.siegeTgt = tgt; s.cover = cover; s.late = late;
    }
    // 교착 해소: 오래 압박이 없으면 정글/파밍보다 공성·푸시를 우선한다
    if (I.stale > 75 && G.t > 480) { U.farm -= 0.12; for (const j of ['jungle', 'buff', 'boss']) if (U[j]) U[j] -= 0.2; U.push = Math.max(U.push, 0.66 * lin(s.hpP, 0.4, 0.6)); }
    // 만렙(경험치 무의미)인 후반에는 캠프 사냥보다 라인 압박: 이기는 쪽이 보스/버프/파밍에 시간을 쓰다 게임이 늘어지던 문제
    if (G.t > 600 && h.level >= 12 && tgt) { U.farm -= 0.1; for (const j of ['jungle', 'buff', 'boss']) if (U[j]) U[j] -= 0.25; }
    if (jgr) {   // 정글러: 갱킹 중(gl)에만 라인 목표(푸시/방어/공성)를 쓴다. 평소엔 캠프, 캠프가 없으면 대기(farm → 정글 대기 트리)
      if (gl === null) U.push = U.defend = U.siege = 0;
      else U.gank = s.has && s.fd < 16 ? 0 : 0.95 * lin(s.hpP, 0.35, 0.55);
    }
    // ---- 귀환 ----
    U.recall = tripWant && !laneBusy && recallGood ? (0.55 + 0.35 * lin(h.gold / tripG, 1, 2)) : 0;
    if (sup) {   // 서포터: 원딜이 귀환/후퇴/상점이면 같이 간다
      const p = partnerOf(h);
      if (p && !p.dead && !s.inB && p.bot && (p.bot.goal === 'recall' || p.bot.goal === 'retreat' || p.bot.goal === 'base') && !(s.has && s.fd < 10)) U.recall = Math.max(U.recall, 0.8);
    }
    if (decisive) { U.farm -= 0.15; for (const j of ['jungle', 'buff', 'boss']) delete U[j]; }
    if (decisive && !jgr && s.hpP < 0.6 && !(s.cover >= 2) && (!s.has || s.fd > 16) && !s.underTower && s.baseD > 25 && G.t - B.lastRecall > 20 && !(s.has && s.foe.recall)) U.recall = Math.max(U.recall, 0.95);   // 열린 쌍둥이 앞에서 체력 40~60%로 서성이지 않고 귀환해 채운다
    s.tripWant = tripWant;
    // ---- 분수(기지): 구매·회복 ----
    const leaveEarly = (sg && s.hpP > 0.6 && mpP > 0.3 && sgUrgent) || (foeDownT > 6 && s.hpP > 0.7 && mpP > 0.4) || (sg && sg.q.type === 'nexus' && s.hpP > 0.5);
    if (s.inB && (cur === 'base' ? (s.hpP < 0.93 || mpP < 0.75 || s.canBuy && h.gold >= 300) : (s.hpP < 0.93 || mpP < 0.75 || s.canBuy)) && !leaveEarly) {
      st.commit(s, 'base', U); return;
    }
    // ---- 선택: 점수 + 현재 목표 가산점 + 난이도 잡음 ----
    if (G.t >= st.noiseT) { st.noiseT = G.t + 1.5; for (const g in DWELL) st.noise[g] = rnd(-1, 1) * D.noise; }
    const curK = cur === 'fight' ? 'trade' : cur;
    if (curK === 'retreat' && !s.inB && s.hpP < 0.5) U.retreat = Math.max(U.retreat, 0.7);                              // 후퇴는 어느 정도 회복될 때까지 이어간다
    if ((curK === 'recall' || curK === 'retreat') && h.recall) U[curK] = Math.max(U[curK], 1.1);                         // 귀환 채널 중엔 유지
    if (curK === 'recall' && !s.inB && s.canBuy && !(s.has && s.fd < 10 && s.fp > 0.4)) U.recall = Math.max(U.recall, 0.75);   // 상점 여행은 분수에 닿을 때까지
    for (const g in U) if (!this.available(g, s.map)) delete U[g];   // 이 맵이 제공하지 않는 목표(정글/공성/귀환...)는 후보에서 뺀다
    let want = 'farm', bs = -9;
    for (const g in U) { const v = U[g] + (g === curK ? 0.15 : 0) + (st.noise[g] || 0); if (v > bs) { bs = v; want = g; } }
    if (bs < 0.2) want = 'farm';
    let best = want;
    const urgent = want === 'retreat' || want === 'recall' || want === 'defend' || cur === 'base';
    if (want === curK || urgent || !EAGER.has(want)) st.pend = null;
    if (want !== curK && !urgent) {
      if (G.t - B.goalT < (DWELL[cur] || 0) && !s.abort) best = curK;
      else if (EAGER.has(want) && !EAGER.has(curK)) {   // 반응 지연: 새 공격적 목표가 한동안 계속 최선이어야 전환
        if (!st.pend || st.pend.goal !== want) st.pend = { goal: want, at: G.t + D.react * rnd(0.2, 0.7) };
        if (G.t < st.pend.at) best = curK;
      }
    }
    if (best === 'trade') best = s.has ? s.fightLabel : 'farm';
    if (best === 'jungle' || best === 'buff' || best === 'boss') { if (!jg || !(best in U)) best = 'farm'; else { if (B.camp && B.camp !== jg.c && !B.camp.alive) { B.stats.camps++; B.jgDoneT = G.t; } B.camp = jg.c; best = jg.kind; } }
    st.commit(s, best, U);
  }
}
export class DuelPolicy extends GoalPolicy {
  constructor() { super(); this.shop = false; }
  available(g) { return g === 'fight' || g === 'trade'; }
  frozen(h) { return h.dead || G.over; }
  decide(st, s) { s.fightLabel = 'fight'; st.commit(s, 'fight', {}); }
}
export const POLICIES = { canyon: new CanyonPolicy(), duel: new DuelPolicy() };
export const policyOf = (map) => POLICIES[map.spec.policy];
