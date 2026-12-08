import { G } from '../core/state.js';
import { clamp, dist, rnd } from '../util/math.js';
import { Act, Cond, Mode, Sel, Seq } from './bt.js';
import { threatAt, towerThreat } from './ThreatMap.js';
import { HALF_W } from '../util/constants.js';
import { LaneAttack, LaneMove } from './LaneTree.js';

/* ==================================================================
   전투 행동 트리 (Combat BT)  -  이동 우선순위:  Kite > Evade > Strafe > Engage(Trade/Chase) > Fallback > LaneMove
   공격 우선순위:  Retaliate > Harass(견제) > LaneAttack
   읽는 블랙보드: has foe fd fp hpP hpAbs melee foeRanged foeSafe foeBeyondWave odds danger dangerHere underTower early ready
                  LH retaliate minHeat lethal foeReady foeWindow  +  closeRate foeFleeing foeCC myBurst killable wallZ backRoom cornered
   ================================================================== */
// ---- 공용 술어 ----
export const kiteRadius = (s) => Math.min(4.2, s.h.range * 0.66);
export const tooClose = (s) => s.has && !s.melee && !s.underTower && s.fd < kiteRadius(s);                      // 원거리: 적이 너무 붙음
export const lethalThreat = (s) => s.has && s.lethal && s.fd < s.foe.range + 3.5 && !s.LH.kill && !(s.fp < 0.25 && !s.foeCC) && !(s.killable && s.odds > 1.3 && s.hpP > 0.6);   // 내가 먼저 잡을 수 있으면 도망 대신 맞교환
export const foeHeroDanger = (s) => s.danger(s.foe.x, s.foe.z);
export const trading = (s) => s.B.mode === 'engage';
/* 교전 가능 판단: 위치(안전/웨이브 앞쪽 아님) + 승산(odds/스킬 쿨 추적) + 체력. 확정 킬이면 승산 문턱을 낮춘다 */
export const oddsOK = (s) => {
  const need = 0.9 + 0.12 * Math.max(0, s.foeReady - 1) - (s.foeReady === 0 ? 0.3 : 0) - (s.foeWindow ? 0.25 : 0) - (s.foeAtOwnTower ? 0.35 : 0);
  return s.odds > need || s.fp < 0.35 || (s.killable && s.odds > 0.55);
};
/* 어그로 판단: 적 미니언이 가까울 때 영웅을 때리면 그 미니언들이 약 2.2초간 나를 때린다. 확정 킬이거나 압도적 승산일 때만 감수한다 */
export const drawOK = (s) => s.enD === 0 || !(s.disadv || s.hpP < 0.65) || s.killable || (s.odds > 1.6 && s.hpP > 0.7 && s.foeReady === 0);
export const canTrade = (s) => s.has && s.foeSafe && drawOK(s) && !(s.disadv && !s.retaliate) && (!s.foeBeyondWave || (s.killable && s.hpP > 0.6))
  && foeHeroDanger(s) < s.hpAbs * (s.melee ? 0.25 : 0.35) * (s.h.level <= 4 ? 0.6 : 1)
  && (s.melee
    ? s.fd < (s.foeFleeing || s.killable ? 11 : 10) && s.hpP > (s.killable ? 0.4 : 0.55) && (!s.early || s.foeAtOwnTower || (s.ready && (s.retaliate || (s.hpP > 0.8 && s.fp < 0.6 && s.h.level >= 3)))) && (s.ready || s.fp < 0.5) && oddsOK(s)
    : s.fd < 15 && s.hpP > 0.5 && (s.fp < 0.55 || (s.B.aggr && s.hpP >= s.fp - 0.1) || (s.killable && s.hpP > 0.4)));
export const keepTrade = (s) => s.has && s.foeSafe && (s.enD < 2 || s.killable || s.odds > 1.2) && !(s.foeBeyondWave && s.hpP < 0.8 && !s.killable) && s.fd < 16 && s.hpP > (s.killable ? 0.25 : s.foeAtOwnTower ? 0.28 : 0.35)
  && foeHeroDanger(s) < s.hpAbs * 0.45 && s.dangerHere < s.hpAbs * 0.45
  && (s.melee ? s.odds > 0.7 || s.killable || s.foeFleeing : s.fp < 0.6 || s.hpP >= s.fp - 0.25 || s.killable);
export const mustFallBack = (s) => s.has && s.melee && s.foeRanged && s.inFoeRange && !s.underTower && !s.LH.kill && !s.killable && !(s.foeAtOwnTower && s.hpP > 0.4) && (s.hpP < 0.6 || !s.ready || s.early);
export const keepFallBack = (s) => s.has && s.melee && s.foeRanged && (s.fd < s.foe.range + 2.2) && (s.hpP < 0.9 || !s.ready || s.early) && !s.killable && !(s.foeAtOwnTower && s.hpP > 0.4);
export const strafeOK = (s) => s.has && !s.melee && !s.underTower && s.fd < s.h.range + 0.5 && s.fd > kiteRadius(s) && s.h.atkCd > 0 && s.danger(s.h.x, s.h.z) < s.hpAbs * 0.2;
// 사람 같은 반응 지연: 조건이 처음 참이 된 뒤 D.react*(lo~hi)초가 지나야 true (난이도가 낮을수록 굼뜸). Mode enter에서 사용
export const reacted = (key, lo, hi) => (s) => { const B = s.B; s.seen[key] = 1; let d = B.dly[key]; if (!d) d = B.dly[key] = { at: G.t + s.D.react * rnd(lo, hi) }; return G.t >= d.at; };
export const reactEvade = reacted('rEvade', 0.2, 0.7), reactTrade = reacted('rTrade', 0.15, 0.6);
// ---- 서브트리 ----
/* Kite: 원거리가 근접에게 붙잡히면 뒤로 빠진다. 벽/기지에 몰리면 후퇴 대신 중앙 쪽으로 비껴 빠져나온다 */
export const Kite = Seq(Cond(tooClose), Act((s) => {
  const { h, foe, fd } = s; let ax = (h.x - foe.x) / fd, az = (h.z - foe.z) / fd;
  if (s.cornered) {   // 구석: 뒤로 더 물러나지 않고 중앙 쪽으로 옆으로 비껴 빠진다
    const px = -(foe.z - h.z) / fd, pz = (foe.x - h.x) / fd, sg = pz * -h.z >= 0 ? 1 : -1;
    ax = px * sg + ax * 0.3; az = pz * sg + az * 0.3;
  }
  else if (s.wallZ < 3.2 && az * h.z > 0) az = -Math.sign(h.z) * 0.4;                 // 벽 쪽으로 도망치지 않는다
  { let l = Math.hypot(ax, az) || 1, best = threatAt(h.team, h.x + ax / l * 5, h.z + az / l * 5) - 10, ba = 0;   // 위협 지도: 더 안전한 쪽으로 비껴 빠진다
    for (const a of [-0.7, 0.7]) { const c = Math.cos(a), sn = Math.sin(a), vx = ax * c - az * sn, vz = ax * sn + az * c, q = threatAt(h.team, h.x + vx / l * 5, clamp(h.z + vz / l * 5, -HALF_W + 1, HALF_W - 1)); if (q < best) { best = q; ba = a; } }
    if (ba) { const c = Math.cos(ba), sn = Math.sin(ba), vx = ax * c - az * sn; az = ax * sn + az * c; ax = vx; }
    l = Math.hypot(ax, az) || 1; s.tx = h.x + ax / l * 5; s.tz = h.z + az / l * 5; }
}));
/* Evade(Mode): 치명 피해 예측 → 사거리에 들어가기 전부터 간격을 벌린다 (체력 30% 도주가 아님). 반응 지연 적용 */
export const Evade = Mode('evade', (s) => lethalThreat(s) && reactEvade(s), (s) => s.has && s.lethal && s.fd < s.foe.range + 5, 1.0, 0.6,
  (s) => { s.tx = s.h.x - s.dir * 4; s.tz = s.B.lane * 0.4; if (s.fd < s.foe.range + 1.5) s.esc = true; });
/* Strafe: 원거리가 평타 후딜 중 적 진행 방향과 수직으로 움직여 투사체·평타를 흘린다 */
export const Strafe = Seq(Cond(strafeOK), Act((s) => {
  const B = s.B; if (G.t >= (B.strT || 0)) { B.strT = G.t + rnd(0.7, 1.4); B.strS = Math.random() < 0.5 ? 1 : -1; } if (Math.abs(s.h.z) > 6) B.strS = s.h.z > 0 ? -1 : 1;
  const px = -(s.foe.z - s.h.z) / s.fd, pz = (s.foe.x - s.h.x) / s.fd; s.tx = s.h.x + px * B.strS * 3; s.tz = s.h.z + pz * B.strS * 3;
}));
/* Engage(Mode) = Trade / All-in / Chase: canTrade 이면 붙는다. 확정 킬(killable)·도망가는 저체력 적은 승산이 낮아도 끝까지 추격 */
export const Engage = Mode('engage', (s) => canTrade(s) && (s.killable || s.foeFleeing || s.retaliate || s.D.react < 0.3 ? true : reactTrade(s)), keepTrade, 1.8, 1.2, (s) => {
  const k = s.h.range * 0.85, f = s.foe; s.tx = f.x + (s.h.x - f.x) / s.fd * k; s.tz = f.z + (s.h.z - f.z) / s.fd * k;
  if (s.foeFleeing && s.killable) { s.tx = f.x + (f.vx || 0) * 0.35; s.tz = f.z + (f.vz || 0) * 0.35; }     // 도망 방향 앞을 겨냥해 따라잡는다
});
/* Fallback(Mode): 근접이 원거리에게 사거리 안에서 계속 맞는 상황 → 사거리 밖으로 완전히 빠져서 회복/재진입 대기 */
export const Fallback = Mode('fallback', mustFallBack, keepFallBack, 1.5, 0.8, (s) => { s.tx = s.h.x - s.dir * 4; s.tz = s.B.lane * 0.4; });
export const botCombatMove = Sel(Kite, Evade, Strafe, Engage, Fallback);
/* 이동 트리: 전투 이동 → 없으면 라인 관리 */
export const botMoveTree = Sel(
  botCombatMove,
  Act((s) => { LaneMove(s); }),   // LANE-WIRE
);
/* 공격 서브트리 술어 */
export const canHitFoe = (s) => s.has && s.fd - s.foe.r * 0.6 <= s.h.range && !towerThreat(s.h.x, s.h.z, s.h.team, 0.3);
export const harassRetaliate = (s) => s.retaliate && (s.enD === 0 || s.odds > 0.9 || s.killable);                                                          // 영웅에게 맞으면 반격이 최우선
export const harassOK = (s) => !s.early && !s.minHeat && drawOK(s) && !(s.sustain && !s.killable && s.enD > 0) && s.dangerHere < s.hpAbs * (s.melee ? 0.35 : 0.15)       // 미니언에게 맞는 중엔 영웅 견제로 어그로를 더 끌지 않는다
  && (s.fp < s.hpP + 0.25 || s.B.hr || trading(s) || s.killable)
  && !(s.LH.kill && s.fp > 0.3 && !(s.foe.atkCd > 0.3 || dist(s.foe, s.LH.kill) < s.foe.range + 1));   // 적이 막타를 먹으러 접근하면 미니언 대신 적을 견제
export const AttackFoe = Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.foe; });
/* 공격 대상 트리 */
export const botAttackTree = Sel(
  // 적 영웅 반격(Retaliate) / 견제(Harass)
  Seq(Cond(canHitFoe), Sel(Seq(Cond(harassRetaliate), AttackFoe), Seq(Cond(harassOK), AttackFoe))),
  // 미니언/구조물 공격 (막타/웨이브 정리/타워 철거)  // LANE-WIRE
  (s) => LaneAttack(s),
  // 교착 방지: 막타 대기 등으로 3초 넘게 아무 공격도 못 했고 위험이 낮으면 사거리 안 적 미니언을 그냥 친다
  Seq(Cond((s) => s.idle > 3 && s.enemyMin && s.dangerHere < s.hpAbs * 0.3), Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.enemyMin; })),
);
