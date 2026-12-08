import { G } from '../core/state.js';
import { heroDps } from './BotActions.js';
import { allyMinionsNear } from '../world/Queries.js';
import { clamp, dist } from '../util/math.js';
import { Act, Cond, FAIL, OK, Par, RUN, Run, Sel, Seq } from './bt.js';
import { safestPoint, threatAt, towerThreat } from './ThreatMap.js';
import { HALF_W, baseX } from '../util/constants.js';
import { openStructs, outerStruct } from '../world/Lane.js';

/* ======================================================================
   라인 관리 행동 트리 (Lane Management BT)  -  LaneMove / TowerSafety / LaneAttack
   블랙보드 필드 (R = 읽기, W = 쓰기)
     LaneMove    R: h foe fd has melee dir front stand hpP hpAbs LH anyEnemyMin enN alN pushStance pushing underTower
                    dangerHere minHeat early ready foeRanged B        W: tx tz, laneGo(푸시/방어 중), pushT(적 영웅 복귀까지 초), nexusOpen(적 타워 전멸), defending/sieged(방어), B.backT
     TowerSafety R: h dir pushing underTower tx tz laneGo                          W: tx tz
     LaneAttack  R: h melee pushing pushT pushStance LH enemyMin                  W: h.in.atk h.in.prefer, st(공격할 구조물)
     라인 전략 계층(Strat)  R: W(웨이브 상태, laneWaveEval 참고) pushT finish quick nexusOpen hpP has foe tripWant(생존 쪽)   W: lstrat(이번 틱 전략), B.lm/B.lmT(전략 슬롯), tx tz laneGo
     트리:  Sel( Siege/Finish > Defend(laneDefend: 공략당하는 구조물) > Intercept(밀려오는 웨이브 선제 요격) > Convert(적 영웅 부재 창에서 웨이브 밀기·타워 철거)
              > Crash(귀환 전 웨이브를 적 타워에 박기) > Ride(웨이브와 동행 전진) > Push(기존 푸시 창) > Par(Freeze, Farm) )  →  Par(Backoff, Hold, FreezeClamp)
     생존 연동(survPrep): Convert/Intercept 중이거나 적 웨이브가 타워에 붙었으면 상점 귀환 금지, 웨이브가 박혔거나(crashed) 안전할 때만 귀환
   ====================================================================== */
export const laneEnemyStruct = (team) => { const o = openStructs(1 - team); return o.find((q) => q.type !== 'inhib') || o[0]; };   // 지금 부술 수 있는 구조물 (부활한 억제기보다 넥서스/쌍둥이 우선)
const isLastLine = (q) => q.type === 'nexus' || q.twin;   // 마지막 방어선: 쌍둥이 포탑/넥서스   // 지금 부술 수 있는 가장 가까운 적 구조물
/* 적 영웅(들)이 전선에 돌아오기까지 남은 시간(초). 살아있는 적이 있으면 0. 부활 + 기지에서 라인까지 이동 시간 포함 */
export function enemyHeroDownT(team) {
  let t = 1e9;
  for (const e of G.heroes) { if (e.team === team) continue; if (!e.dead) return 0; t = Math.min(t, Math.max(0, e.respawn) + 7); }
  return t === 1e9 ? 0 : t;
}
/* 마무리 판단: 적 타워가 모두 무너졌고 넥서스를 부수는 데 걸리는 시간(이동+공격)이 내가 버틸 시간보다 짧으면 후퇴하지 않고 끝낸다 */
export function laneFinish(s) {
  const h = s.h, n = G.nexus[1 - h.team];
  if (n.dead || n.protected) return false;
  const dps = heroDps(h, n) + allyMinionsNear(h.team, n, n.range + 2) * 12 + 1;
  const ttk = Math.max(0, dist(h, n) - n.r - h.range) / (h.baseMs || 6) + n.hp / dps;
  const foeDps = s.has ? heroDps(s.foe, h) * 1.4 : 0, surv = s.hpAbs / (foeDps + s.dangerHere / 3 + 1);
  return ttk < Math.max(30, enemyHeroDownT(h.team) * 0.9) && ttk < surv * 0.85 && ttk < s.W.tLose * 0.8;     // 적 영웅 부재 시간이 길면 그 동안은 더 오래 매달린다
}
/* 거의 부서진 적 타워: 몇 초 안에 부술 수 있고 그 시간 동안 버틸 수 있으면 미니언 없이도 달려들어 끝낸다 (타워가 웨이브를 계속 갉아먹는 교착 방지) */
export function laneQuickKill(s) {
  const h = s.h, down = enemyHeroDownT(h.team), tmax = down > 0 ? clamp(down * 0.85, 7, 30) : 7;   // 적 영웅이 죽어 있으면 그 시간만큼 매달려 타워를 끝낸다 (전환 계획)
  for (const q of G.chain[1 - h.team]) {
    if (q.type === 'nexus' || q.dead || q.protected || (q.hp > q.maxhp * 0.4 && down <= 0)) continue;
    const dps = heroDps(h, q) + allyMinionsNear(h.team, q, q.range + 1) * 8 + 1;
    const ttk = Math.max(0, dist(h, q) - q.r - h.range) / (h.baseMs || 6) + q.hp / dps;
    const incoming = 100 + (s.has && dist(s.foe, q) < q.range + 8 ? heroDps(s.foe, h) * 1.4 : 0);
    if (ttk < tmax && s.hpAbs > ttk * incoming * 1.5 + 200) return q;
  }
  return null;
}
/* ---- 웨이브 상태 평가 (라인 전략 계층의 입력) ----
   좌표는 모두 '팀 상대 x' (rx = x*dir):  자기 넥서스 -56 … 적 넥서스 +56, 자기 타워 -21/-39, 적 타워 +21/+39.
   S.W = { aN eN        : 아군/적 미니언 수          aHp eHp : 체력 가중 규모(시즈=2.5, 체력비율 반영)   adv = aHp-eHp
           aFront eFront: 가장 전진한 아군 rx / 가장 전진한(= rx 최소) 적 rx (없으면 null)    clash: 웨이브 충돌 지점 rx
           oTw eTw      : 가장 바깥의 살아 있는 아군/적 구조물(타워 → 넥서스)   oRx eRx : 그 rx
           eNear aNear  : 우리 타워 앞(rx < oRx+9, 타워 사거리 부근)의 적/아군 미니언 수 (= 타워를 압박하는 웨이브)   eNear14 aNear14: 같은 값, 경계 rx < oRx+14 (접근 중)
           aAtE eAtE    : 적 타워 근처(rx > eRx-9)의 아군 미니언 수 / 우리 타워 사거리 안의 적 미니언 수
           eAssault aAssault: 공세 구역(우리 첫 구조물 앞 26/넥서스면 40) 안 적/아군 규모  eDps: 그 적들의 구조물 DPS  eta: 적 선두 도착까지  tLose: 우리 구조물 전멸까지(대략)
           assault: 마지막 방어선(넥서스)에 적 공세가 압도적   heroTravel: 영웅이 방어선까지 돌아가는 시간
           foeRx        : 적 영웅 rx (없으면 null)   crashed: 아군 웨이브가 적 타워에 박혔다(≥3)  dEnemyTower: clash 에서 적 타워까지 거리 } */
export function laneWaveEval(s) {
  const h = s.h, dir = s.dir, t = h.team;
  const oTw = outerStruct(t), eTw = outerStruct(1 - t);
  const W = { aN: 0, eN: 0, aHp: 0, eHp: 0, aFront: null, eFront: null, eNear: 0, aNear: 0, eNear14: 0, aNear14: 0, aAtE: 0, eAtE: 0, oTw, eTw, oRx: oTw.x * dir, eRx: eTw.x * dir, foeRx: s.has ? s.foe.x * dir : null, eAssault: 0, aAssault: 0, eDps: 0 };
  W.zone = W.oRx + (isLastLine(oTw) ? 40 : 26);   // 우리 방어선 앞쪽 '공세 구역' (rx < zone 인 미니언이 곧 우리 구조물을 때린다)
  for (const u of G.units) {
    if (u.dead || u.type !== 'minion') continue;
    const rx = u.x * dir, v = (u.siege ? 2.5 : 1) * u.hp / u.maxhp;
    if (u.team === t) { W.aN++; W.aHp += v; if (W.aFront === null || rx > W.aFront) W.aFront = rx; if (rx < W.zone) W.aAssault += v; if (rx < W.oRx + 9) W.aNear++; if (rx < W.oRx + 14) W.aNear14++; if (rx > W.eRx - 9) W.aAtE++; }
    else { W.eN++; W.eHp += v; if (W.eFront === null || rx < W.eFront) W.eFront = rx; if (rx < W.zone) { W.eAssault += v; W.eDps += u.dmg * u.as * (u.siege ? 2.4 : 1) * 100 / (100 + oTw.armor); } if (rx < W.oRx + 9) W.eNear++; if (rx < W.oRx + 14) W.eNear14++; if (Math.hypot(u.x - oTw.x, u.z - oTw.z) < oTw.range + 1) W.eAtE++; }
  }
  W.adv = W.aHp - W.eHp;
  const chain = G.chain[t].reduce((a, q) => a + (q.dead ? 0 : q.hp), 0);
  W.eta = W.eFront === null ? 99 : Math.max(0, W.eFront - W.oRx) / 3.1;                       // 적 선두가 우리 방어선에 닿기까지(초)
  W.tLose = W.eFront === null ? 999 : W.eta + chain / Math.max(5, W.eDps * 0.7);              // 적 공세가 우리 구조물을 모두 부수는 데 걸리는 대략 시간
  W.assault = isLastLine(oTw) && W.eAssault - W.aAssault >= 3;                     // 적 웨이브가 압도적으로 밀려온다 (선제 방어 필요)
  W.heroTravel = Math.max(0, h.x * dir - W.oRx) / (h.baseMs || 6);                           // 영웅이 방어선까지 돌아가는 시간
  W.clash = W.aFront !== null && W.eFront !== null ? (W.aFront + W.eFront) / 2 : (W.aFront !== null ? W.aFront : W.eFront !== null ? W.eFront : 0);
  W.dEnemyTower = W.eRx - W.clash; W.crashed = W.aAtE >= 3;
  return W;
}
/* Strat: Mode 와 같은 히스테리시스 노드(최소 유지시간/쿨다운)이지만 전투 Mode(B.mode)와 별개 슬롯(B.lm)을 쓴다.
   전투/생존 노드가 이동을 가져가도 라인 전략은 유지되어 교전 후 곧바로 복귀한다. act 가 FAIL 이면 실행되지 않은 것으로 본다. */
export const Strat = (name, enter, keep, minT, cool, act) => (s) => {
  const B = s.B, key = 'L' + name;
  if (B.lm === name) {
    if (((G.t - B.lmT < minT && !s.abort) || keep(s)) && act(s) !== FAIL) { s.lstrat = name; return RUN; }
    B.lm = null; B.cd[key] = G.t + cool; return FAIL;
  }
  if ((B.cd[key] || 0) <= G.t && enter(s) && act(s) !== FAIL) { B.lm = name; B.lmT = G.t; s.lstrat = name; return RUN; }
  return FAIL;
};
/* ---- LaneMove 하위 트리 ---- */
// (a) 푸시: 적 영웅이 죽었거나(리스폰 대기) 귀환 중/멀리 있을 때, 아군 웨이브와 함께 적 구조물까지 전진한다
export const laneNexusOpen = (team) => !G.nexus[1 - team].dead && !G.nexus[1 - team].protected;   // 적 타워가 모두 파괴 → 넥서스 직행 가능 (넥서스는 공격하지 않는다)
export const laneIsPushWindow = (s) => s.pushing || s.pushT > 0 || (s.has && s.foe.recall && s.hpP > 0.5) || (s.nexusOpen && s.hpP > 0.4) || s.finish || s.quick || (s.siege && s.hpP > 0.55);
/* 공성(siege) 판단: 적 타워가 모두 무너졌거나, 킬/레벨 우위이거나, 적 영웅이 오래 죽어 있으면 기지 공략에 전념한다. 아군 구조물이 위태로우면(방어 우선) 하지 않는다 */
export function laneSiegeEval(s) {
  const h = s.h, foe = s.foe, ownLow = G.towers[h.team].filter((t) => t.dead).length >= 3 || G.nexus[h.team].hp < G.nexus[h.team].maxhp * 0.7;
  const lead = foe ? (h.kills - h.deaths) - (foe.kills - foe.deaths) + (h.level - foe.level) * 0.7 : 0;
  return s.nexusOpen || (!ownLow && (lead >= 2 || s.pushT > 6));
}
/* 전진 동작(공용 리프): 타워/넥서스 철거 위치 → 앞을 막는 적 미니언 정리 → 웨이브 맨 앞 추종 */
export const laneAdvance = Run((s) => {
  const { h, dir } = s, st = laneEnemyStruct(h.team);
  s.laneGo = true;
  if (s.quick) { s.tx = s.quick.x - dir * (h.range - 0.8); s.tz = s.quick.z; return OK; }
  // 타워가 다 무너졌으면 주변 적 미니언만 정리하고 넥서스로 직행 (웨이브 교착에서 벗어나는 핵심)
  if (s.nexusOpen && st && (!s.anyEnemyMin || dist(h, s.anyEnemyMin) > 5 || s.hpP > 0.6 || s.finish)) { s.tx = st.x - dir * (h.range - 0.8); s.tz = st.z; return OK; }
  // 구조물이 아군 미니언 사거리 안에 있으면: 타워 앞에 서서 철거 (미니언이 탱킹)
  if (st && allyMinionsNear(h.team, st, st.range + 2) >= 1) { s.tx = st.x - dir * (h.range - 0.8); s.tz = st.z; return OK; }
  // 적 미니언이 앞을 막고 있으면: 가장 가까운 적 미니언을 정리하며 전진 (막타는 LaneAttack가 처리)
  const f = s.LH.kill || s.LH.soon || s.anyEnemyMin;
  if (f) { const dd = dist(h, f) || 1, k = Math.max(0.6, h.range - 0.9); s.tx = f.x + (h.x - f.x) / dd * k; s.tz = f.z + (h.z - f.z) / dd * k; return OK; }
  // 적 미니언이 없으면: 웨이브 맨 앞을 따라 전진 (미니언 없이 홀로 가지 않는다)
  if (s.front !== null) { s.tx = s.front + dir * 1.0; s.tz = s.B.lane * 0.4; return OK; }
  s.laneGo = false; return FAIL;
});
export const lanePush = Seq(Cond((s) => laneIsPushWindow(s) && s.hpP > 0.4), laneAdvance);
// (a2) 방어: 아군 구조물(특히 넥서스)을 적 미니언이 공략 중이면 뒤로 빠지지 않고 가까운 적 미니언부터 정리한다
export function laneSieged(team) {
  let best = null, bn = 0;
  for (const q of G.chain[team]) {
    if (q.dead) continue;
    let n = 0; for (const u of G.units) if (!u.dead && u.type === 'minion' && u.team !== team && Math.hypot(u.x - q.x, u.z - q.z) < q.range + 2) n++;
    if (n > bn) { bn = n; best = q; }
  }
  return best;
}
export const laneDefend = Seq(
  Cond((s) => { if (s.hpP < 0.45 || (s.nexusOpen && s.pushT > 12) || s.finish || s.quick) return false; const q = laneSieged(s.h.team); if (!q) return false; s.sieged = q; return q.type === 'nexus' || (q.hp < q.maxhp * 0.6 && allyMinionsNear(s.h.team, q, q.range + 2) < 2); }),
  Run((s) => {
    const { h, sieged: q } = s; let f = null, bd = 1e9;
    for (const u of G.units) { if (u.dead || u.type !== 'minion' || u.team === h.team) continue; const d = Math.hypot(u.x - q.x, u.z - q.z); if (d < q.range + 3 && d < bd) { bd = d; f = u; } }
    if (!f) return FAIL;
    s.defending = true; s.laneGo = true;
    const dd = dist(h, f) || 1, k = Math.max(0.6, h.range - 0.9); s.tx = f.x + (h.x - f.x) / dd * k; s.tz = f.z + (h.z - f.z) / dd * k; return OK;
  }));
// (b) 막타/파밍 위치: 사거리까지만 접근, 사거리 안이면 제자리
export const laneFarmPos = Act((s) => {
  const { h, foe, LH } = s;
  const focus = LH.kill || LH.soon || ((s.pushStance || s.melee) ? s.anyEnemyMin : null);
  if (!focus || s.underTower || (s.has && s.fd < 6 && !s.melee && s.hpP < 0.5)) return;
  const dd = dist(h, focus) || 1;
  // 아군 미니언 없이(또는 위험이 큰 곳으로) 적 웨이브 안에 혼자 들어가 맞지 않는다. 막타 직전 목표만 예외
  if (s.cau && !LH.kill && dd - focus.r * 0.6 > h.range - 0.6 && (allyMinionsNear(h.team, focus, 6) === 0 || s.danger(focus.x - (focus.x - h.x) / dd * (h.range - 0.9), focus.z - (focus.z - h.z) / dd * (h.range - 0.9)) > s.hpAbs * (s.early ? 0.12 : 0.2))) return;
  // 위협 지도: 목표를 칠 수 있는 칸(사거리 안) 중 위협이 가장 낮은 칸에 선다. 현 위치보다 확실히 안전할 때만 옮긴다
  const spot = (maxR) => {
    const T = h.team, cur = threatAt(T, h.x, h.z); if (cur < 12 || !s.cau) return null;
    let bx = 0, bz = 0, bc = cur - 6;
    for (let ix = -3; ix <= 3; ix++) for (let jz = -1; jz <= 1; jz++) {
      const x = h.x + ix, z = clamp(h.z + jz * 2.2, -HALF_W + 1, HALF_W - 1); if (Math.hypot(x - focus.x, z - focus.z) - focus.r * 0.6 > maxR) continue;
      const c = threatAt(T, x, z) + Math.hypot(ix, jz * 2.2) * 1.5; if (c < bc) { bc = c; bx = x; bz = z; }
    }
    return bc < cur - 6 ? { x: bx, z: bz } : null;
  };
  if (dd - focus.r * 0.6 <= h.range - 0.6) { const sp = spot(h.range - 0.6); if (sp) { s.tx = sp.x; s.tz = sp.z; } else { s.tx = h.x; s.tz = h.z; } return; }          // 이미 사거리 안: 제자리 (들락날락 방지)
  const k = Math.max(0.6, h.range - 0.9); let px = focus.x + (h.x - focus.x) / dd * k, pz = focus.z + (h.z - focus.z) / dd * k;
  { const T = h.team, base = threatAt(T, px, pz); if (base >= 12) for (const a of [-0.5, 0.5, -1, 1]) { const c = Math.cos(a), sn = Math.sin(a), ux = (h.x - focus.x) / dd, uz = (h.z - focus.z) / dd, qx = focus.x + (ux * c - uz * sn) * k, qz = clamp(focus.z + (ux * sn + uz * c) * k, -HALF_W + 1, HALF_W - 1); if (threatAt(T, qx, qz) < base - 8) { px = qx; pz = qz; break; } } }
  // 근접 영웅이 사거리 긴 적의 견제 범위 안으로 미니언을 따라 들어가지 않는다 (체력/진입기 충분할 때만 예외)
  const poked = s.has && s.melee && s.foeRanged && Math.hypot(px - foe.x, pz - foe.z) < foe.range + (s.early ? 1.6 : 0.8);
  if (!(poked && (s.early || !(s.hpP > 0.85 && s.ready)))) { s.tx = px; s.tz = pz; }
});
// (c) 후퇴: 미니언에게 맞는 중이거나 수적으로 밀리면 뒤로 빠진다. 일단 물러나면 0.8초 유지(전선 앞뒤 들락날락 방지)
export const laneBackoff = Act((s) => {
  const { h, B } = s;
  const hot = s.minHeat && s.dangerHere > s.hpAbs * (s.cau ? (s.melee ? 0.3 : 0.12) : (s.melee ? 0.5 : 0.2)) && B.mode !== 'engage' && !s.underTower;
  const out = s.enN >= s.alN + 2 && !s.pushStance && !s.underTower;
  if (hot || out) B.backT = G.t + 0.8;
  if (G.t < (B.backT || 0) && !s.laneGo && !s.underTower) { s.tx = h.x - s.dir * (out ? 5 : 4); s.tz = B.lane * 0.4; }
});
// (c2) 체력 관리(sustain): 초반 55% 이하 → 귀환하지 않고 아군 웨이브 뒤에서 미니언 사거리 밖으로 물러나 회복. 막타는 제자리에서 계속 먹는다
export const laneSustain = Act((s) => {
  if (!s.sustain || s.pushT > 0 || s.finish || s.quick || s.defending || s.lstrat === 'siege' || s.lstrat === 'convert' || s.B.mode === 'engage') return;
  if (s.front !== null) { const lim = s.front - s.dir * (s.melee ? 1.5 : 3); if ((s.tx - lim) * s.dir > 0) s.tx = lim; }
  if (s.enD > 0 && !s.LH.kill) { const bx = s.h.x - s.dir * 3; if ((s.tx - bx) * s.dir > 0) s.tx = bx; }
  if (threatAt(s.h.team, s.tx, s.tz) > 12 && !s.LH.kill) { const p = safestPoint(s.h.team, s.h, s.tx, s.tz, 4, baseX(s.h.team)); s.tx = p.x; s.tz = p.z; }   // 회복 중엔 위협이 가장 낮은 칸에서 버틴다
});
// (c3) 전선 제한: 초반 라인전엔 아군 웨이브 선두보다 크게 앞서 서 있지 않는다 (앞에서 적 미니언·타워에게 맞는 피해의 주원인). 막타/웨이브 밀기 창은 예외
export const laneFrontClamp = Act((s) => {
  if (!s.cau || s.front === null || s.laneGo || s.pushT > 0 || s.finish || s.quick || s.LH.kill) return;
  const lim = s.front + s.dir * (s.melee ? 1.3 : -0.3); if ((s.tx - lim) * s.dir > 0) s.tx = lim;
});
// (d) 웨이브 홀드: 적 영웅이 살아 있고 근접이 불리(초반/저체력)하면 아군 웨이브 앞으로 나서지 않는다
export const laneHold = Act((s) => {
  if (!s.has || !s.melee || !s.foeRanged || s.laneGo || !(s.early || s.hpP < 0.6)) return;
  if (s.front !== null && (s.tx - s.front) * s.dir > -0.2) s.tx = s.front - s.dir * 0.8;
});
/* ---- 라인 전략 계층 (Lane Strategy): 웨이브 상태 S.W + 적 영웅 부재 타이머(pushT)로 거시 모드를 고른다 ----
   Sel( Siege/Finish > Defend(구조물 공략 중) > Intercept(밀고 오는 웨이브 선제 정리) > Convert(킬/부재 창 전환) > Push > Freeze+Farm )
   B.lm = 현재 전략 모드(Strat 슬롯)  s.lstrat = 이번 틱 실행된 전략 이름 */
export const laneBehind = (s) => (s.W.adv <= -2.5 && s.W.clash < 6) || (s.has && s.foe.level >= s.h.level + 2);
export const stratSiege = Seq(Cond((s) => s.finish || (s.quick && !s.W.assault) || (s.nexusOpen && s.hpP > 0.4 && !s.W.assault)), laneAdvance, Act((s) => { s.lstrat = 'siege'; }));
// Intercept: 적 웨이브가 우리 타워 쪽으로 밀고 올 때(아군보다 많음) 도착 전에 타워 아래에서 맞아 정리한다. 이미 사거리 안이면 가장 가까운 적부터.
const stratIntercept = Strat('intercept',
  (s) => !s.finish && !s.quick && s.hpP >= 0.5 && !(s.nexusOpen && s.pushT > 12)
    && ((s.W.eNear >= 3 && s.W.eNear >= s.W.aNear + 2) || (s.W.eNear14 >= 4 && s.W.aNear14 <= 1) || (s.W.assault && s.W.heroTravel + 4 >= s.W.eta)),
  (s) => !s.finish && !s.quick && s.hpP > 0.4 && ((s.W.eNear14 >= 2 && s.W.aNear14 < s.W.eNear14 + 3) || (s.W.assault && s.W.heroTravel + 4 >= s.W.eta)),
  1.5, 1.0,
  (s) => {
    const { h, dir, W } = s, q = W.oTw; let f = null, bd = 1e9;
    for (const u of G.units) { if (u.dead || u.type !== 'minion' || u.team === h.team) continue; const d = Math.hypot(u.x - q.x, u.z - q.z); if (d < bd) { bd = d; f = u; } }
    if (!f) return FAIL;
    s.laneGo = true; s.defending = true;
    if (bd < q.range + 4) { const dd = dist(h, f) || 1, k = Math.max(0.6, h.range - 0.9); s.tx = f.x + (h.x - f.x) / dd * k; s.tz = f.z + (h.z - f.z) / dd * k; }
    else { s.tx = q.x + dir * 3.0; s.tz = s.B.lane * 0.4; }     // 도착 전: 타워 사거리 안쪽에서 대기
    return OK;
  });
// Convert: 적 영웅이 죽었거나 부재(부활 타이머 pushT)인 동안 웨이브를 밀어 타워를 철거한다. 타이머가 끝날 때까지 유지하고 그 사이 귀환하지 않는다(생존 쪽 trip 차단)
export const stratConvert = Strat('convert',
  (s) => s.pushT >= 4 && s.hpP > 0.45,
  (s) => s.pushT > 0 && s.hpP > 0.3,
  2.0, 0.5,
  (s) => laneAdvance(s));
// Ride: 웨이브 규모가 열세가 아니고 체력이 충분하면 웨이브와 함께 전진해 타워를 친다 (센터에서 멍하니 파밍하지 않는다)
export const stratRide = Strat('ride',
  (s) => s.hpP > 0.6 && s.W.aN >= 3 && s.W.adv >= (s.cau ? 2 : -0.5) && !laneBehind(s) && !s.sustain,   // 초반엔 웨이브가 확실히 앞설 때만 (타워·미니언 어그로를 홀로 떠안지 않는다)
  (s) => s.hpP > 0.45 && s.W.aN >= 2 && s.W.adv >= -2.5 && !laneBehind(s),
  3.0, 1.0, (s) => {
    const r = laneAdvance(s);
    // 적 영웅이 살아 있는 동안엔 아군 웨이브 선두보다 3 이상 앞서 나가지 않는다 (미니언 없이 홀로 전진/추격 금지)
    if (r !== FAIL && s.front !== null && s.has && s.pushT <= 0 && !s.nexusOpen && !s.quick && (s.tx - s.front) * s.dir > 3) s.tx = s.front + s.dir * (s.cau ? 1.5 : 3);
    return r;
  });
// Crash: 귀환(상점)할 골드가 모였는데 아직 웨이브가 적 타워에 박히지 않았다면, 웨이브를 타워까지 밀어 넣은 뒤(crashed) 귀환한다 (survPrep 의 recallGood)
export const stratCrash = Strat('crash',
  (s) => s.tripWant && !s.W.crashed && s.W.aN >= 3 && s.hpP > 0.6 && !laneBehind(s),
  (s) => s.tripWant && !s.W.crashed && s.W.aN >= 2 && s.hpP > 0.5,
  3.0, 5.0, (s) => laneAdvance(s));
export const stratPush = Seq(lanePush, Act((s) => { s.lstrat = 'push'; }));
// Freeze: 웨이브/영웅 열세일 때 웨이브 앞으로 나서지 않고 우리 타워 쪽에서 파밍 (laneFarmClamp 가 목표 위치를 제한)
export const stratFreeze = Strat('freeze', (s) => s.pushT <= 0 && laneBehind(s), (s) => s.pushT <= 0 && (s.W.adv <= -1 || laneBehind(s)), 4.0, 2.0, () => OK);
export const laneFreezeClamp = Act((s) => {
  if (s.B.lm !== 'freeze' || s.laneGo) return;
  const lim = (s.W.oRx + 7) * s.dir; if (s.tx * s.dir > lim * s.dir) s.tx = lim;
});
export const LaneMove = Seq(
  Act((s) => { s.laneGo = false; s.defending = false; s.lstrat = null; s.pushT = enemyHeroDownT(s.h.team); s.nexusOpen = laneNexusOpen(s.h.team); s.siege = laneSiegeEval(s); }),
  Sel(stratSiege, laneDefend, stratIntercept, stratConvert, stratCrash, stratRide, stratPush, Par(stratFreeze, laneFarmPos)),
  Par(laneBackoff, laneSustain, laneFrontClamp, laneHold, laneFreezeClamp),
);
/* ---- TowerSafety: 타워 접근 제한 (tx,tz 후처리 필터). 아군 미니언 없이 적 타워 사거리에 들어가지 않는다 ---- */
export const TowerSafety = Act((s) => {
  const { h, dir } = s, go = s.laneGo || s.pushing, need = go ? 1 : 2, th = towerThreat(s.tx, s.tz, h.team, 0.4);
  if (th && th !== s.quick && allyMinionsNear(h.team, th, th.range + 1) < need) s.tx = th.x - dir * (th.range + 1.2);
  if (s.underTower && s.underTower !== s.quick && allyMinionsNear(h.team, s.underTower, s.underTower.range + 1) < need) s.tx = h.x - dir * 4;
});
/* ---- LaneAttack: 미니언/구조물 공격 대상 선택 (영웅 대상은 다른 브랜치) ---- */
export const laneLastHit = Seq(Cond((s) => s.LH.kill), Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.LH.kill; }));
export const laneWaveClear = Seq(Cond((s) => s.enemyMin && (s.pushStance || s.melee || allyMinionsNear(s.h.team, s.enemyMin, 9) === 0)),
  Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.enemyMin; }));
export const laneTowerDemo = Seq(Cond((s) => { const h = s.h, need = s.pushing || s.pushT > 0 ? 1 : 2; s.st = G.units.find((q) => q.structure && q.team !== h.team && !q.dead && !q.protected && dist(h, q) - q.r * 0.6 <= h.range);
    return s.st && (s.st.type === 'nexus' || s.st === s.quick || allyMinionsNear(h.team, s.st, s.st.range + 1) >= need); }),
  Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.st; }));
export const laneNexusHit = Seq(Cond((s) => { const n = G.nexus[1 - s.h.team]; s.st = n; return !n.dead && !n.protected && dist(s.h, n) - n.r * 0.6 <= s.h.range; }),
  Act((s) => { s.h.in.atk = true; s.h.in.prefer = s.st; }));
export const LaneAttack = Sel(laneLastHit, laneNexusHit, laneWaveClear, laneTowerDemo);
/* ====================== / 라인 관리 BT ====================== */
