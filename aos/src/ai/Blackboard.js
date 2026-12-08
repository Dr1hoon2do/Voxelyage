import { DIFF } from './difficulty.js';
import { G } from '../core/state.js';
import { HALF_W, baseX, teamDir } from '../util/constants.js';
import { clamp, dist } from '../util/math.js';
import { threatAt, towerThreat } from './ThreatMap.js';
import { botLastHit, engageOdds, heroDps } from './BotActions.js';
import { skMana } from '../units/Hero.js';
import { isRooted } from '../units/StatusEffects.js';
import { laneFinish, laneQuickKill, laneWaveEval } from './LaneTree.js';
import { botUtility } from './UtilityLayer.js';

export function botSense(h, foe, fd, hpP) {
  const B = h.bot, D = DIFF[G.diff], dir = teamDir(h.team), melee = !!h.def.melee;
  const has = !!foe && !foe.dead;
  let front = null;
  for (const u of G.units) { if (u.dead || u.type !== 'minion' || u.team !== h.team) continue; if (front === null || u.x * dir > front * dir) front = u.x; }
  const ot = G.towers[h.team][0];
  const stand = front !== null ? front - dir * (melee ? (h.level < 3 ? 2.0 : 0.8) : 2.6) : (ot.dead ? baseX(h.team) + dir * 14 : ot.x + dir * 3);
  let enemyMin = null, bms = 1e9, anyEnemyMin = null, mind = 1e9, enN = 0, alN = 0, enD = 0;
  for (const u of G.units) {
    if (u.dead || u.type !== 'minion') continue;
    const d = dist(h, u);
    if (d < 9) { if (u.team === h.team) alN++; else enN++; }
    if (u.team !== h.team && d < 7.5) enD++;   // 어그로 반경 안의 적 미니언 (영웅을 때리면 이들이 나를 노린다)
    if (u.team === h.team) continue;
    const sc = u.hp + d * 8; if (d - u.r * 0.6 <= h.range && sc < bms) { bms = sc; enemyMin = u; }
    if (d < mind) { mind = d; anyEnemyMin = u; }
  }
  if (G.t >= (B.hrT || 0)) { B.hrT = G.t + 1; B.hr = Math.random() < D.harass * 0.9 + 0.1; }   // 견제 의지: 매 프레임이 아니라 1초 단위로 갱신
  const S = { h, B, D, dir, foe, fd, hpP, melee, has, front, stand, enemyMin, anyEnemyMin, enN, alN, enD, tx: stand, tz: B.lane * 0.4, ran: null, abort: false, seen: {} };
  S.underTower = towerThreat(h.x, h.z, h.team, 0.5);
  S.LH = botLastHit(h);
  S.pushStance = hpP > 0.45 && (!has || fd > 20 || !!foe.recall);
  S.pushing = hpP > 0.5 && (!has || fd > 22);
  S.ready = melee ? !!h.def.ready(h) : true;
  // 근접 초반 교리: 진입 스킬이 없거나 레벨이 낮으면(<4) 사거리 긴 적에게 얻어맞기만 하므로 몸을 사리며 미니언 뒤에서 파밍한다
  S.idle = G.t - (B.actT || 0);   // 아무것도 안 하고(이동·공격 없이) 버틴 시간
  S.early = melee && (h.level < 3 || (h.level < 5 && !S.ready)) && S.idle < 5;   // 5초 이상 교착되면 몸사리기 해제 (라인 정지 방지)
  // 초반 체력 관리(sustain): 55% 이하로 떨어지면 70% 회복할 때까지 귀환 대신 웨이브 뒤/타워 쪽에서 버틴다 (히스테리시스)
  S.sustain = false;   // 유틸리티 계층(botUtility)이 botSense 끝에서 결정한다
  if (has) {
    S.fp = foe.hp / foe.maxhp;
    S.foeSafe = !towerThreat(foe.x, foe.z, h.team, 0.8) && !S.underTower;
    S.foeRanged = !foe.def.melee;
    S.inFoeRange = fd < foe.range + (S.early && !foe.def.melee ? 1.6 : 0.8);
    S.foeBeyondWave = front === null ? (G.t > 30) : (foe.x - front) * dir > 5.5;   // 적이 우리 웨이브 앞쪽 깊숙이 있음 → 쫓아가면 적 웨이브에 노출
    S.odds = engageOdds(h, foe);
    S.foeNearMin = 0; for (const u of G.units) if (!u.dead && u.type === 'minion' && u.team !== h.team && Math.hypot(u.x - foe.x, u.z - foe.z) < 7.5) S.foeNearMin++;
    S.foeReady = 0; for (let i = 0; i < 4; i++) if (foe.rank[i] > 0 && foe.cd[i] <= 0.5 && foe.mp >= skMana(foe, i)) S.foeReady++;   // 적의 사용 가능한 스킬 수 (상대 쿨타임 추적)
    if (B.pReady !== undefined && S.foeReady < B.pReady) B.foeCastT = G.t;                                                       // 적이 스킬을 방금 썼다 → 그 직후가 파고들 틈
    B.pReady = S.foeReady;
    S.foeWindow = G.t - (B.foeCastT || -99) < 2.5 && S.foeReady <= 1;
    // 치명 피해 예측: 적의 3초 평타 + 보유 스킬 폭딜 추정이 내 체력(보호막 포함)의 1/1.2 이상이면 사거리에 들기 전부터 간격을 벌린다
    S.burst = heroDps(foe, h) * 3 + S.foeReady * (45 + foe.level * 14);
    S.lethal = h.hp + h.shield <= S.burst * 1.2;
    // ---- 전투 블랙보드 (콤뱃 서브트리가 읽는다) ----
    // 접근/이탈 속도: 적과의 거리 변화율(+ = 다가옴), 틱 잡음을 줄이려고 지수 평활
    { const dtt = Math.max(1e-3, G.t - (B.pfdT === undefined ? G.t - 0.033 : B.pfdT)); let raw = B.pfd === undefined ? 0 : (B.pfd - fd) / dtt; raw = clamp(raw, -15, 15); B.cr = (B.cr || 0) * 0.8 + raw * 0.2; B.pfd = fd; B.pfdT = G.t; }
    S.closeRate = B.cr;
    S.foeFleeing = S.fp < 0.45 && B.cr < -1.2 && fd > 2.2 && (D.skillProb >= 0.7 || !!B.aggr);                       // 체력 낮은 적이 멀어지는 중 → 추격 후보
    S.foeCC = isRooted(foe) || foe.stunT > 0;
    // 내 즉발 폭딜 추정: 평타 2초 + 쓸 수 있는 스킬(레벨/랭크 기반 대략치) × 방어력 보정
    { const mult = 100 / (100 + Math.max(0, h.defKey === 'harin' ? foe.mr : foe.armor)); let sk = 0;   // 하린 스킬은 마법 피해
      for (let i = 0; i < 4; i++) if (h.rank[i] > 0 && h.cd[i] <= 0.4 && h.mp >= skMana(h, i)) sk += i === 3 ? 100 + 100 * h.rank[3] + h.ad * 0.8 : 40 + h.level * 12 + h.ad * 0.3;
      S.myBurst = heroDps(h, foe) * 2 + sk * mult; }
    S.killable = foe.hp + foe.shield <= S.myBurst * 0.9 && (D.skillProb >= 0.7 || !!B.aggr);   // 쉬움 난이도는 콤보 킬 판단을 공격성 롤이 켜진 때만 한다                           // 지금 콤보로 잡을 수 있다
    // 열세 판단: 적이 레벨/승산/스킬 준비에서 앞서면 무리한 교환 대신 안전하게 파밍한다
    { let my = 0; for (let i = 0; i < 4; i++) if (h.rank[i] > 0 && h.cd[i] <= 0.5 && h.mp >= skMana(h, i)) my++;
      S.disadv = h.level < 8 && !S.killable && (foe.level > h.level || S.odds < 0.8 || S.foeReady > my + 1); }
    // 후퇴 공간: 내 기지 쪽/측면 벽까지의 여유 → 카이팅 중 구석에 몰리는지 판단
    S.wallZ = HALF_W - Math.abs(h.z); S.backRoom = Math.abs(h.x - baseX(h.team)) - 6;
    S.cornered = S.wallZ < 2.2 || S.backRoom < 5;
    // 아군 타워 방어: 적 영웅이 우리 타워 사거리 안(= 타워가 같이 때려 준다)이면 근접도 과감히 붙을 수 있다
    S.foeAtOwnTower = false; for (const tw of G.towers[h.team]) if (!tw.dead && Math.hypot(foe.x - tw.x, foe.z - tw.z) < tw.range + 1.2) { S.foeAtOwnTower = true; break; }
  }
  // 주변 위협 평가: 지점 (x,z)에서 3초간 적 미니언·포탑에게 받을 예상 피해
  S.danger = (x, z) => {
    let dps = 0;
    for (const u of G.units) { if (u.dead || u.team === h.team || u.type !== 'minion') continue; const dd = Math.hypot(u.x - x, u.z - z), rr = u.range + 1.0, w = dd < rr ? 1 : dd < rr + 4 ? 0.4 : 0; if (w) dps += w * u.dmg * u.as * 100 / (100 + Math.max(0, h.armor)); }   // 곧 도착할 미니언(진행 중)도 위험에 반영
    if (towerThreat(x, z, h.team, 0.3)) dps += 110;
    return dps * 3;
  };
  S.hpAbs = h.hp + h.shield;
  S.dangerHere = S.danger(h.x, h.z);
  S.threatHere = threatAt(h.team, h.x, h.z) * 3;   // 위협 지도 기준 3초 예상 피해 (영웅 도달범위·타워 어그로·아군 엄호 반영)
  S.W = laneWaveEval(S);                                                     // 웨이브 상태 (라인 전략 계층이 읽는다)
  S.quick = laneQuickKill(S);                                                 // 거의 부서진 적 타워 (미니언 없이 달려가 마무리)
  S.finish = laneFinish(S);                                                  // 적 넥서스를 곧 부술 수 있다 (라인 관리 트리의 마무리 판단, 후퇴 억제)
  S.retaliate = G.t - (h.lastHeroHitT || -99) < 2.5;                      // 최근 적 영웅에게 맞았다
  S.minHeat = !S.retaliate && G.t - (h.lastMinHitT || -99) < 1.5;           // 미니언/포탑에게만 맞고 있다
  S.abort = !has || (S.underTower && hpP < 0.5) || S.dangerHere > S.hpAbs * 0.55;        // 위급하면 의지를 끊는다 (타워 밑 + 저체력)
  botUtility(S);
  S.cau = h.level < 9 && (S.sustain || !!S.disadv || hpP < 0.7);   // 신중 모드: 체력이 깎였거나 열세일 때만 라인 피해 회피 규칙을 켠다 (평소엔 공세 유지)
  return S;
}
