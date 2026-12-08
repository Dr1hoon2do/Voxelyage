import { clamp } from '../util/math.js';
import { skMana } from '../units/Hero.js';
import { enemyHeroDownT, laneSieged } from './LaneTree.js';
import { G } from '../core/state.js';

/* ==================================================================
   유틸리티 모드 계층 (Utility AI picks the MODE, BT executes inside it — Dota 봇 API 의 Mode GetDesire 방식)
   매 틱 라인전 모드별 욕구 U[m] ∈ [0,1] 을 계산하고 히스테리시스 argmax 로 B.um 을 고른다. 선택된 모드가 기존 BT 의
   불리언 게이트(s.lowHp / s.sustain / canTrade / harassOK)를 대신하고, 실행은 여전히 BT(생존/라인/전투 서브트리)가 한다.
   즉시 반응(사망·루트 교전·회피·치명타 Evade)은 root 상단 노드가 가로채므로 이 계층을 거치지 않는다.
   디버그: B.dbg = { scores, mode, fav, danger, t }  (window.__aos.G.heroes[i].bot.dbg)
   곡선: lin(x,a,b)=clamp((x-a)/(b-a),0,1)   sig(x)=1/(1+e^-x)
     hpLow  = 1-lin(hp,.3,.9)        manaLow = 1-lin(mp,.1,.4)        danger = clamp(dangerHere/hpAbs,0,1)
     fav    = sig(1.6*(.7*Δlevel + 1.4*(odds-1) + .5*(내 준비 스킬 - 적 준비 스킬)))   (적 없음 .5)  → 상대 레벨/킷 대비 교환 유리도
     tripV  = lin(gold/tripGold,.8,1.6)  sinceR = lin(now-lastRecall,15,45)
     farm    = .5 + .1*(사거리 내 적 미니언) - .1*(1-fav)                              (기본 모드: CS/XP)
     trade   = (.4 확정킬) + 1.1*fav*lin(hp,.4,.8)*(1-1.6*danger)*(미니언 어그로 중 .7)*(.7+.3*D.harass)   (적 안전 위치일 때만)
     sustain = (1-retreat)*(lv<10)*(.85*hpLow + .15*manaLow*(1-lin(hp,.5,.9)) + .3*danger(hp<.7))   → hp≈55% 에서 farm 을 역전, ≈65% 에서 복귀
     retreat = max(1-lin(hp,r0,r1), 치명 위협, 마나 고갈)  r0,r1 = (.16+.04*tripV, .32+.06*tripV)*(D.retreat/.34)*(.7+.3*sinceR) + 눌림(적 12 이내 .04, 적이 더 건강하면 .1) + 적 부재/원거리 .1
               (귀환 골드가 있으면 문턱이 올라가고, 방금 귀환했으면 내려간다 → 40% 대 반복 귀환 방지)
     push    = .9*lin(적 영웅 부재 초,3,9)*lin(hp,.4,.7)      defend = .8*lin(hp,.35,.6) (웨이브 공세/구조물 공략 중)
   선택: argmax(U[m] + (m==현재 ? .15 : 0)), 최소 유지 1.5초 (retreat>.85 는 하드 인터럽트로 즉시 전환)
   매핑: retreat→s.lowHp(귀환/후퇴 서브트리) · sustain→s.sustain(웨이브 뒤 회복) · trade→(기록/경쟁용: canTrade/harassOK 는 기존 술어가 이미 승산·체력·어그로를 보므로 게이트하지 않는다 — 벤치에서 게이트는 근접 마법사 승률을 깎았다) · push/defend→라인 Strat
   ================================================================== */
export const lin = (x, a, b) => clamp((x - a) / (b - a), 0, 1), sig = (x) => 1 / (1 + Math.exp(-x));
export function botUtility(S) {
  const { h, B, D, hpP, has, foe } = S, mpP = h.mp / h.maxmp, early = h.level < 10;
  const hpLow = 1 - lin(hpP, 0.3, 0.9), manaLow = 1 - lin(mpP, 0.1, 0.4);
  const danger = clamp(S.dangerHere / Math.max(1, S.hpAbs), 0, 1);
  let myReady = 0; for (let i = 0; i < 4; i++) if (h.rank[i] > 0 && h.cd[i] <= 0.5 && h.mp >= skMana(h, i)) myReady++;
  const fav = has ? sig(1.6 * (0.7 * (h.level - foe.level) + 1.4 * (S.odds - 1) + 0.5 * (myReady - S.foeReady))) : 0.5;
  const foeDownT = enemyHeroDownT(h.team), tripG = (foeDownT > 0 || (has && foe.recall)) ? 600 : 360 * 2.4;
  const tripV = lin(h.gold / tripG, 0.8, 1.6), sinceR = lin(G.t - B.lastRecall, 15, 45);
  const U = {};
  U.farm = 0.5 + (S.enemyMin ? 0.1 : 0) - 0.1 * (1 - fav);
  U.trade = has && S.foeSafe ? (S.killable ? 0.4 : 0) + 1.1 * fav * lin(hpP, 0.4, 0.8) * (1 - 1.6 * danger) * (S.enD > 0 ? 0.7 : 1) * (0.7 + 0.3 * D.harass) : 0;
  const rs = D.retreat / 0.34, k = 0.7 + 0.3 * sinceR, press = (has && S.fd < 12 ? (S.fp > hpP + 0.15 ? 0.1 : 0.04) : 0) + (has && S.fd < 28 ? 0 : 0.1);   // 눌리는 중이거나, 적이 멀어 안전히 귀환 가능하면 문턱 상승 (적과 대치 중엔 귀환 대신 sustain)
  const r0 = (0.16 + 0.04 * tripV) * rs * k + press, r1 = (0.32 + 0.06 * tripV) * rs * k + press;
  const lethalNear = has && S.lethal && S.fd < foe.range + 6 ? 1 - lin(hpP, 0.3, 0.55) : 0;
  U.retreat = Math.max(1 - lin(hpP, r0, r1), lethalNear, h.mp < 25 ? 0.9 * (1 - lin(hpP, 0.3, 0.6)) : 0);
  U.sustain = early ? (1 - U.retreat) * (0.85 * hpLow + 0.15 * manaLow * (1 - lin(hpP, 0.5, 0.9)) + (hpP < 0.7 ? 0.3 * danger : 0)) : 0;
  U.push = 0.9 * lin(foeDownT, 3, 9) * lin(hpP, 0.4, 0.7);
  U.defend = (S.W.assault || laneSieged(h.team)) ? 0.8 * lin(hpP, 0.35, 0.6) : 0;
  const cur = B.um || 'farm';
  let best = cur, bs = -1;
  for (const m in U) { const v = U[m] + (m === cur ? 0.15 : 0); if (v > bs) { bs = v; best = m; } }
  if (best !== cur && G.t - (B.umT || 0) < 1.5 && !(U.retreat > 0.85)) best = cur;
  if (best !== cur) { B.um = best; B.umT = G.t; }
  B.um = B.um || 'farm';
  S.U = U; S.um = B.um;
  S.sustain = early && B.um === 'sustain';
  B.dbg = { scores: U, mode: B.um, fav, danger, t: G.t };
}
