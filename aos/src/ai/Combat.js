import { G } from '../core/state.js';
import { dist, rnd, rand } from '../util/math.js';
import { Act, Cond, Mode, Sel, Seq } from './bt.js';
import { threatAt, towerThreat } from './ThreatMap.js';

/* ==================================================================
   영웅 대 영웅 전술(Combat): 어느 목표(goal)에서든 적 영웅이 가까우면 끼어드는 반응 이동·공격 판단.
   이동 우선순위:  Evade > Kite > Strafe > Fallback   (교전 목표 'trade'/'fight' 의 접근은 engageMove)
   공격 우선순위:  Retaliate(반격) > Harass(견제)
   위치 계산은 s.fx,s.fz(적 기지 쪽 라인 방향)로만 한다 (x 축 가정 없음).
   읽는 블랙보드: has foe fd fp hpP hpAbs melee foeRanged foeSafe foeBeyondWave odds danger dangerHere underTower early ready
                  LH retaliate minHeat lethal foeReady foeWindow closeRate foeFleeing foeCC myBurst killable wallZ backRoom cornered
   ================================================================== */
export const kiteRadius = (s) => Math.min(4.2, s.h.range * 0.66);
export const tooClose = (s) => s.has && !s.melee && !s.underTower && s.fd < kiteRadius(s);                      // 원거리: 적이 너무 붙음
export const lethalThreat = (s) => s.has && s.lethal && s.fd < s.foe.range + 3.5 && !s.LH.kill && !(s.fp < 0.25 && !s.foeCC) && !(s.killable && s.odds > 1.3 && s.hpP > 0.6);   // 내가 먼저 잡을 수 있으면 도망 대신 맞교환
/** 라인 방향 후방으로 k 만큼 물러난 점 */
export const backPoint = (s, k) => ({ x: s.h.x - s.fx * k, z: s.h.z - s.fz * k });
/** 교전 가능 판단: 승산(odds/스킬 쿨 추적) + 체력. 확정 킬이면 승산 문턱을 낮춘다 */
export const oddsOK = (s) => {
  const need = 0.9 + 0.12 * Math.max(0, s.foeReady - 1) - (s.foeReady === 0 ? 0.3 : 0) - (s.foeWindow ? 0.25 : 0) - (s.foeAtOwnTower ? 0.35 : 0);
  return s.odds > need || s.fp < 0.35 || (s.killable && s.odds > 0.55);
};
/** 어그로 판단: 적 미니언이 가까울 때 영웅을 때리면 그 미니언들이 약 2.2초간 나를 때린다. 확정 킬이거나 압도적 승산일 때만 감수한다 */
export const drawOK = (s) => s.enD === 0 || !(s.disadv || s.hpP < 0.65) || s.killable || (s.odds > 1.6 && s.hpP > 0.7 && s.foeReady === 0);
export const canTrade = (s) => s.has && s.foeSafe && drawOK(s) && !(s.disadv && !s.retaliate) && (!s.foeBeyondWave || (s.killable && s.hpP > 0.6))
  && s.foeDanger < s.hpAbs * (s.melee ? 0.25 : 0.35) * (s.h.level <= 4 ? 0.6 : 1)
  && (s.melee
    ? s.fd < (s.foeFleeing || s.killable ? 11 : 10) && s.hpP > (s.killable ? 0.4 : 0.55) && (!s.early || s.foeAtOwnTower || (s.ready && (s.retaliate || (s.hpP > 0.8 && s.fp < 0.6 && s.h.level >= 3)))) && (s.ready || s.fp < 0.5) && oddsOK(s)
    : s.fd < 15 && s.hpP > 0.5 && (s.fp < 0.55 || (s.bot.aggr && s.hpP >= s.fp - 0.1) || (s.killable && s.hpP > 0.4)));
export const keepTrade = (s) => s.has && s.foeSafe && (s.enD < 2 || s.killable || s.odds > 1.2) && !(s.foeBeyondWave && s.hpP < 0.8 && !s.killable) && s.fd < 16 && s.hpP > (s.killable ? 0.25 : s.foeAtOwnTower ? 0.28 : 0.35)
  && s.foeDanger < s.hpAbs * 0.45 && s.dangerHere < s.hpAbs * 0.45
  && (s.melee ? s.odds > 0.7 || s.killable || s.foeFleeing : s.fp < 0.6 || s.hpP >= s.fp - 0.25 || s.killable);
/** 붙잡기(grip) 교전: 내가 쌓은 디버프로 상대가 약해져 있으면(하린) 스킬이 쿨타임이어도 물러나지 않고 붙어서 평타로 디버프를 유지한다.
    체력·위험·치명타·포탑만 지키면 계속한다 (킬각/도망 판단과 별개). */
export const gripFight = (s) => s.has && s.grip >= 0.2 && s.foeSafe && s.hpP > 0.35 && !s.lethal && s.fd < 12
  && s.foeDanger < s.hpAbs * 0.45 && s.dangerHere < s.hpAbs * 0.45 && !(s.foeBeyondWave && s.hpP < 0.45) && (s.odds > 0.6 || s.grip >= 0.5);
export const mustFallBack = (s) => s.has && s.melee && s.foeRanged && s.inFoeRange && !s.underTower && !s.LH.kill && !s.killable && !(s.foeAtOwnTower && s.hpP > 0.4) && (s.hpP < 0.6 || !s.ready || s.early) && !gripFight(s);
export const keepFallBack = (s) => s.has && s.melee && s.foeRanged && (s.fd < s.foe.range + 2.2) && (s.hpP < 0.9 || !s.ready || s.early) && !s.killable && !(s.foeAtOwnTower && s.hpP > 0.4) && !gripFight(s);
export const strafeOK = (s) => s.has && !s.melee && !s.underTower && s.fd < s.h.range + 0.5 && s.fd > kiteRadius(s) && s.h.atkCd > 0 && s.danger(s.h.x, s.h.z) < s.hpAbs * 0.2;
/** 팀전 수적 판단: 반경 20 안의 아군/적 영웅 수 (나 포함). 숫자가 같거나 우세하면 교전 가능, 크게 밀리면 빠진다 */
export function fightNumbers(s) {
  const c = s.has ? s.foe : s.h; let a = 1, e = 0;
  for (const x of s.I.allies) if (x !== s.h && dist(x, c) < 20) a++;
  for (const x of s.I.foes) if (dist(x, c) < 20) e++;
  return { a, e };
}
// 사람 같은 반응 지연: 조건이 처음 참이 된 뒤 D.react*(lo~hi)초가 지나야 true (난이도가 낮을수록 굼뜸). Mode enter 에서 사용
export const reacted = (key, lo, hi) => (s) => { const B = s.bot; s.seen[key] = 1; let d = B.dly[key]; if (!d) d = B.dly[key] = { at: G.t + s.D.react * rnd(lo, hi) }; return G.t >= d.at; };
export const reactEvade = reacted('rEvade', 0.2, 0.7);
/* ---- 서브트리 ---- */
/* Kite: 원거리가 근접에게 붙잡히면 뒤로 빠진다. 벽/기지에 몰리면 후퇴 대신 비껴 빠져나온다 */
export const Kite = Seq(Cond(tooClose), Act((s) => {
  const { h, foe, fd } = s; let ax = (h.x - foe.x) / fd, az = (h.z - foe.z) / fd;
  if (s.cornered) {   // 구석: 뒤로 더 물러나지 않고 옆으로 비껴 빠진다 (라인 중앙 쪽)
    const px = -(foe.z - h.z) / fd, pz = (foe.x - h.x) / fd, sg = ((px * s.nx + pz * s.nz) * -s.off) >= 0 ? 1 : -1;
    ax = px * sg + ax * 0.3; az = pz * sg + az * 0.3;
  }
  { let l = Math.hypot(ax, az) || 1, best = threatAt(h.team, h.x + ax / l * 5, h.z + az / l * 5) - 10, ba = 0;   // 위협 지도: 더 안전한 쪽으로 비껴 빠진다
    for (const a of [-0.7, 0.7]) { const c = Math.cos(a), sn = Math.sin(a), vx = ax * c - az * sn, vz = ax * sn + az * c, q = threatAt(h.team, h.x + vx / l * 5, h.z + vz / l * 5); if (q < best) { best = q; ba = a; } }
    if (ba) { const c = Math.cos(ba), sn = Math.sin(ba), vx = ax * c - az * sn; az = ax * sn + az * c; ax = vx; }
    l = Math.hypot(ax, az) || 1; s.tx = h.x + ax / l * 5; s.tz = h.z + az / l * 5; }
}));
/* Evade(Mode): 치명 피해 예측 → 사거리에 들어가기 전부터 간격을 벌린다 (체력 30% 도주가 아님). 반응 지연 적용 */
export const Evade = Mode('evade', (s) => lethalThreat(s) && reactEvade(s), (s) => s.has && s.lethal && s.fd < s.foe.range + 5, 1.0, 0.6,
  (s) => { const p = backPoint(s, 4); s.tx = p.x; s.tz = p.z; if (s.fd < s.foe.range + 1.5) s.esc = true; });
/* Strafe: 원거리가 평타 후딜 중 적 진행 방향과 수직으로 움직여 투사체·평타를 흘린다 */
export const Strafe = Seq(Cond(strafeOK), Act((s) => {
  const B = s.bot; if (G.t >= (B.strT || 0)) { B.strT = G.t + rnd(0.7, 1.4); B.strS = rand() < 0.5 ? 1 : -1; } if (Math.abs(s.off) > 6) B.strS = s.off > 0 ? -1 : 1;
  const px = -(s.foe.z - s.h.z) / s.fd, pz = (s.foe.x - s.h.x) / s.fd; s.tx = s.h.x + px * B.strS * 3; s.tz = s.h.z + pz * B.strS * 3;
}));
/* Fallback(Mode): 근접이 원거리에게 사거리 안에서 계속 맞는 상황 → 사거리 밖으로 완전히 빠져서 회복/재진입 대기 */
export const Fallback = Mode('fallback', mustFallBack, keepFallBack, 1.5, 0.8, (s) => { const p = backPoint(s, 4); s.tx = p.x; s.tz = p.z; });
export const reactiveMove = Sel(Evade, Kite, Strafe, Fallback);
/* 교전 접근(goal 'trade'/'fight'): 사거리의 85% 까지 붙는다. 확정 킬·도망 중인 저체력 적은 도망 방향 앞을 겨냥해 끝까지 추격 */
export const engageMove = Act((s) => {
  const k = s.h.range * 0.85, f = s.foe; s.tx = f.x + (s.h.x - f.x) / s.fd * k; s.tz = f.z + (s.h.z - f.z) / s.fd * k;
  if (s.foeFleeing && s.killable) { s.tx = f.x + (f.vx || 0) * 0.35; s.tz = f.z + (f.vz || 0) * 0.35; }
});
/* ---- 공격 판단 ---- */
export const canHitFoe = (s) => s.has && s.fd - s.foe.r * 0.6 <= s.h.range && !towerThreat(s.h.x, s.h.z, s.h.team, 0.3);
export const harassRetaliate = (s) => s.retaliate && (s.enD === 0 || s.odds > 0.9 || s.killable);                                                          // 영웅에게 맞으면 반격이 최우선
export const harassOK = (s) => !s.early && !s.minHeat && drawOK(s) && !(s.sustain && !s.killable && s.enD > 0) && s.dangerHere < s.hpAbs * (s.melee ? 0.35 : 0.15)       // 미니언에게 맞는 중엔 영웅 견제로 어그로를 더 끌지 않는다
  && (s.fp < s.hpP + 0.25 || s.bot.hr || s.engaging || s.killable)
  && !(s.LH.kill && s.fp > 0.3 && !(s.foe.atkCd > 0.3 || dist(s.foe, s.LH.kill) < s.foe.range + 1));   // 적이 막타를 먹으러 접근하면 미니언 대신 적을 견제
export const AttackFoe = Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.foe; });
export const heroAttack = Seq(Cond(canHitFoe), Sel(Seq(Cond(harassRetaliate), AttackFoe), Seq(Cond(gripFight), AttackFoe), Seq(Cond(harassOK), AttackFoe)));
