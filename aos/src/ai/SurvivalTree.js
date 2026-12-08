import { Act, Cooldown, Mode, Sel, Seq } from './bt.js';
import { inFountain, startRecall } from '../heroes/Skills.js';
import { baseX } from '../util/constants.js';
import { enemyHeroDownT, laneSieged } from './LaneTree.js';
import { G } from '../core/state.js';
import { botBuy, botMove, botPlan } from './BotActions.js';
import { retreatPoint } from './ThreatMap.js';

/* ============ 생존 서브트리 (Survival BT) ============
   숨은 상태기계 없이 Mode 노드로만 구성한다. 우선순위: 상점(분수) > 귀환(채널) > 후퇴 > (FAIL → 라인 브랜치)
   블랙보드 (survPrep 이 매 틱 계산)   R: h B D has foe fd fp hpP lethal underTower dangerHere hpAbs
     W: inB mpP baseD foeDownT recentHit hunted trip lowHp wantHome needHeal siegeQ sieged canBuy
   B.state ('lane'|'retreat'|'base') 는 B.mode 에서 파생한다(테스트/외부 읽기용): shop→base, recall·retreat→retreat, 그 외 lane */
export const SURV_STATE = { shop: 'base', recall: 'retreat', retreat: 'retreat' };
export const survTripGold = (s) => ((s.foeDownT > 0 || (s.has && s.foe.recall)) ? 600 : 360 * 2.4);
export const survPrep = Act((s) => {
  const { h, B, D, foe, fd, hpP } = s;
  s.inB = inFountain(h, h.team); s.mpP = h.mp / h.maxmp;
  s.baseD = Math.abs(h.x - baseX(h.team));
  s.foeDownT = enemyHeroDownT(h.team);
  s.recentHit = G.t - h.lastDmgT < 2.5;
  s.hunted = s.has && fd < 15 && !foe.recall;
  // 상점 방문 사유: 골드가 쌓였고 안전하며, 푸시 창(적 영웅 오래 사망)이 아니고, 직전 방문 후 시간이 지났다
  // 라인 전략 연동: 전환(convert)/요격(intercept) 중이거나 적 웨이브가 타워에 붙었으면 귀환하지 않는다. 크래시(웨이브가 적 타워에 박힘) 또는 안전할 때가 귀환 적기
  const laneBusy = B.lm === 'convert' || B.lm === 'intercept' || s.W.eAtE >= 2 || s.W.eNear14 >= 4;
  const recallGood = s.W.crashed || s.W.eNear14 === 0 || h.gold >= survTripGold(s) * 1.8;
  s.tripWant = h.gold >= survTripGold(s) && (!s.has || fd > 18) && G.t - B.lastRecall > 45 && s.baseD > 14 && !(s.foeDownT > 8 && hpP > 0.5 && h.gold < 1500);   // 귀환 의사 (라인 전략 'crash' 가 읽는다)
  s.trip = s.tripWant && !laneBusy && recallGood;
  const pushWin = s.foeDownT > 5 && s.dangerHere < s.hpAbs * 0.4;   // 적 영웅이 한참 못 돌아옴 → 웬만하면 라인 유지
  s.lowHp = s.um === 'retreat' && !(pushWin && hpP > D.retreat * 0.6);   // 유틸리티 retreat 모드 (botUtility)
  s.wantHome = (s.lowHp && !s.finish) || s.trip;
  if (B.dbg) B.dbg.home = s.lowHp ? (s.trip ? 'low+trip' : 'low') : s.trip ? 'trip' : '';   // 넥서스를 먼저 부술 수 있으면(finish) 저체력이어도 귀환하지 않는다
  s.needHeal = hpP < 0.7 || s.mpP < 0.3;
  s.siegeQ = laneSieged(h.team);
  s.sieged = !!s.siegeQ && hpP > 0.45 && !(s.has && s.lethal);     // 우리 구조물이 공략받는 중 → 회복보다 방어
  s.canBuy = !!botPlan(h);   // 다음 빌드 아이템(또는 그 재료)을 살 수 있다
});
// (1) 상점: 분수 안에서 구매하며 회복. 웨이브 공략/푸시 창이면 일찍 나간다
export const survLeaveEarly = (s) => (s.sieged && s.hpP > 0.6 && s.mpP > 0.3) || (s.foeDownT > 6 && s.hpP > 0.7 && s.mpP > 0.4) || (!!s.siegeQ && s.siegeQ.type === 'nexus' && s.hpP > 0.5);
export const survShop = Mode('shop',
  (s) => s.inB && (s.hpP < 0.93 || s.mpP < 0.75 || s.canBuy) && !survLeaveEarly(s),
  (s) => s.inB && (s.hpP < 0.93 || s.mpP < 0.75) && !survLeaveEarly(s),
  0, 3,
  (s) => { const { h, dir } = s; botBuy(h); h.bot.lastRecall = G.t; botMove(h, baseX(h.team) + dir * 6, 0, 0.5); });
// (2) 귀환 채널: 안전할 때만 시작, 맞으면 취소되고 한동안 재시도하지 않는다. 채널 중엔 제자리 고정
export const survSafeRecall = (s) => !s.hunted && !s.recentHit && !s.underTower && s.dangerHere < 20 && (!s.has || s.fd > 12);
export const survRecall = Mode('recall',
  (s) => !s.inB && s.baseD > 20 && (s.wantHome || s.B.mode === 'retreat') && survSafeRecall(s) && (!s.has || s.fd > 18),
  (s) => !!s.h.recall && survSafeRecall(s),
  0, 5,
  (s) => { const h = s.h; h.in.mx = h.in.mz = 0; if (!h.recall) startRecall(h); });
// (3) 후퇴: 아군 타워/기지 쪽으로 걷고, 위험하면 탈출기, 사거리 안 적에겐 반격
export const survEscape = Cooldown('esc', 0.5, Act((s) => botEscape(s)));
export const survRetreat = Mode('retreat',
  (s) => !s.inB && s.wantHome && !s.sieged,
  (s) => !s.inB && (s.um === 'retreat' || s.trip) && !s.sieged && !(s.foeDownT > 8 && s.hpP > 0.55 && s.mpP > 0.3 && !s.trip),
  0, 1.5,
  (s) => {
    const { h, dir, foe, fd } = s, I = h.in;
    let tx = baseX(h.team) + dir * 6, tz = 0;
    if (s.hunted) { // 추격당하면 귀환 방향의 가장 가까운 아군 타워 뒤로 붙는다
      let bt = null; for (const t of G.towers[h.team]) if (!t.dead && (t.x - h.x) * dir < 0 && (!bt || Math.abs(t.x - h.x) < Math.abs(bt.x - h.x))) bt = t;
      if (bt && Math.abs(bt.x - h.x) > 3) { tx = bt.x - dir * 2.5; tz = bt.z * 0.5; }
    }
    if (!s.hunted && s.baseD > 12) tz = retreatPoint(h.team, h, h.x, h.z).z;   // 귀환 길목 중 위협이 낮은 쪽 줄로
    botMove(h, tx, tz, 0.5);
    if (s.has && fd < 9 && (s.hpP < 0.5 || s.lethal)) survEscape(s);
    if (s.has && fd < h.range + 0.5 && (!h.def.melee || s.fp < 0.35 || fd < 3)) { I.atk = true; I.prefer = foe; }
  });
export const nodeSurvival = Seq(survPrep, Sel(survShop, survRecall, survRetreat));
export function botEscape(s) { const t = s.h.def.tree; if (t && t.escape) t.escape(s); else if (s.foe && s.h.def.esc) s.h.def.esc(s.h, s.foe, s.dir); }
/* 라인 전투 채널 */
