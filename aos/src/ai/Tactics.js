import { G } from '../core/state.js';
import { dist, rnd, rand } from '../util/math.js';
import { Act, Cond, FAIL, OK, Par, Run, Sel, Seq } from './bt.js';
import { botBuy, botMove } from './BotActions.js';
import { heroAttack, backPoint, engageMove, reactiveMove, Evade, Kite, Strafe } from './Combat.js';
import { startRecall } from '../heroes/Skills.js';
import { allyMinionsNear } from '../world/Queries.js';
import { partnerOf } from './Roles.js';

/* ======================================================================
   전술 계층(Tactics): 목표(goal)별 행동 트리. 트리는 Par(이동 · 공격 · 스킬 · 마무리) 채널 병행 구조이고,
   이동 노드는 목표 지점 s.tx,s.tz 만 정하고 마지막 Finalize 가 안전 필터(포탑 어그로 회피 등) → botMove(Navigator 경로 + 단거리 유닛 조향)로 입력을 낸다.
   모든 라인 위치는 s.map.point(team, 진행거리, 법선오프셋) / s.map.prog 로 계산한다.
   트리: farm push defend siege (라인 전투 = 반응 이동 > 목표 이동, 라인 공격)  trade fight (교전 접근 + 스킬)
         jungle buff boss (캠프 접근·공격)  recall retreat (귀가·채널·탈출)  base (분수 구매·회복)
   ====================================================================== */
const escapeSkill = (s) => { const t = s.h.def.tree; if (t && t.escape) t.escape(s); else if (s.foe && s.h.def.esc) s.h.def.esc(s.h, s.foe, 1); };
/** 구조물 q 를 치기 좋은 자리: 라인 안쪽(내 기지 쪽)에서 사거리-0.8 */
const siegePoint = (s, q) => { const b = s.map.point(s.h.team, s.map.prog(s.h.team, q) - 1, 0), k = Math.max(0.6, s.h.range - 0.8); return { x: q.x - b.fx * k, z: q.z - b.fz * k }; };
const standAt = (s, f) => { const d = dist(s.h, f) || 1, k = Math.max(0.6, s.h.range - 0.9); return { x: f.x + (s.h.x - f.x) / d * k, z: f.z + (s.h.z - f.z) / d * k }; };
const aimAt = (s, p) => { s.tx = p.x; s.tz = p.z; };
const hold = (s) => { s.tx = s.h.x; s.tz = s.h.z; };
const cover = (s, q) => allyMinionsNear(s.h.team, q, q.range + 1);

/* ---------------- 공통 노드 ---------------- */
/** 스킬 회피(난이도 D.dodge): 직선형 스킬/투척 착탄 지점을 비껴 걷는다. OK 면 이번 틱 이동을 가져간다 */
export const nodeDodge = Run((s) => {
  const { h, bot: B, D, foe, fd } = s, I = h.in;
  if (D.dodge > 0 && B.dodgeT <= 0) {   // 직선형 스킬
    for (const p of G.projs) {
      if (!p.line || p.team === h.team) continue;
      const rx = h.x - p.x, rz = h.z - p.z, along = rx * p.dx + rz * p.dz, perp = rx * -p.dz + rz * p.dx;
      if (along > 0.5 && along < 9 && Math.abs(perp) < p.width + 0.8 && rand() < D.dodge) { B.dodgeT = 0.35; const sg = perp >= 0 ? 1 : -1; B.dodgeDir = [-p.dz * sg, p.dx * sg]; break; }
    }
  }
  if (D.dodge > 0 && B.dodgeT <= 0) {   // 투척형(유탄) 착탄 지점
    for (const p of G.projs) {
      if (!p.lob || p.team === h.team) continue;
      const dd = Math.hypot(h.x - p.tx, h.z - p.tz);
      if (dd < p.radius + 0.9 && p.dur - p.tt < 0.9 && rand() < D.dodge) { B.dodgeT = 0.5; const l = dd || 1; B.dodgeDir = dd < 0.05 ? [-s.fx, -s.fz] : [(h.x - p.tx) / l, (h.z - p.tz) / l]; break; }
    }
  }
  if (B.dodgeT > 0) { I.mx = B.dodgeDir[0]; I.mz = B.dodgeDir[1]; if (s.has && fd < h.range + 1) { I.atk = true; I.prefer = foe; } return OK; }
  return FAIL;
});
/** 영웅 스킬: 결정 주기마다(+사람 같은 반응 지연), 미사일 비행 중엔 매 틱 (영웅별 def.tree.skills 훅) */
export const nodeSkills = Run((s) => {
  const { h, bot: B, D, foe, fd } = s, t = h.def.tree;
  s.missileLive = !!(h.missile && !h.missile.finished);   // 재시전 가능한 스킬(미사일 기폭)은 매 틱 판단
  if (!s.has) return FAIL;
  const decide = B.think <= 0;
  if (!decide && !s.missileLive) return FAIL;
  s.roll = decide ? rand() < D.skillProb : true;
  const lead = fd / 26 * D.lead, px = foe.x + (foe.vx || 0) * lead, pz = foe.z + (foe.vz || 0) * lead;
  s.ang = decide ? Math.atan2(px - h.x, pz - h.z) + rnd(-D.aimErr, D.aimErr) : 0; s.dx = Math.sin(s.ang); s.dz = Math.cos(s.ang);
  if (decide) B.think = D.react + rnd(0.1, 0.3);
  if (decide && s.map.towerThreat(h.x, h.z, h.team, 0) && !h.def.melee) return FAIL;
  if (t && t.skills) return t.skills(s);
  h.def.bot(h, { foe, fd, fp: s.fp, roll: s.roll, ang: s.ang, hpP: s.hpP, S: s }); return OK;
});
/** 웨이브/정글 정리 스킬 (def.tree.clear, 없으면 def.tree.push) */
export const nodeClear = Run((s) => { const t = s.h.def.tree; if (t && t.clear && t.clear(s) === OK) return OK; if (s.h.in.atk) return FAIL; if (t && t.push) return t.push(s); return FAIL; });
/** 안전 필터: 아군 미니언 엄호 없이 적 포탑 사거리에 들어가지 않는다 + 근접의 금지 구역(사거리 긴 적 앞) */
export const nodeSafety = Act((s) => {
  const { h, bot, foe } = s; let { tx, tz } = s;
  const go = s.goal === 'siege' || s.goal === 'push' || s.goal === 'defend', need = go ? 1 : 2, ex = s.goal === 'siege' ? s.I.target : null;
  const th = s.map.towerThreat(tx, tz, h.team, 0.4);
  if (th && th !== ex && cover(s, th) < need) { const d = Math.hypot(tx - th.x, tz - th.z) || 1, r = th.range + 1.2; tx = th.x + (tx - th.x) / d * r; tz = th.z + (tz - th.z) / d * r; }
  if (s.underTower && s.underTower !== ex && cover(s, s.underTower) < need) { const p = backPoint(s, 4); tx = p.x; tz = p.z; }
  if (s.has && !s.engaging && s.goal !== 'jungle' && s.goal !== 'buff' && s.goal !== 'boss') {
    if (s.melee && s.foeRanged && (s.early || s.hpP < 0.6)) {   // 금지 구역
      const zr = foe.range + (s.early ? 1.4 : 0.8), zx = tx - foe.x, zz = tz - foe.z, zd = Math.hypot(zx, zz) || 1;
      if (zd < zr) { tx = foe.x + zx / zd * zr; tz = foe.z + zz / zd * zr; }
    }
    if (s.sustain && !s.killable) {   // 열세/저체력: 적 사거리(+스킬 사거리 여유) 안으로 들어가지 않는다
      const zr = foe.range + 1.0 + (s.foeReady > 0 ? 1.8 : 0.3), zx = tx - foe.x, zz = tz - foe.z, zd = Math.hypot(zx, zz) || 1;
      if (zd < zr) { tx = foe.x + zx / zd * zr; tz = foe.z + zz / zd * zr; }
    }
  }
  s.tx = tx; s.tz = tz;
});
export const nodeFinalize = Act((s) => { if (s.esc) escapeSkill(s); botMove(s.h, s.tx, s.tz, 0.7); });

/* ---------------- 공격 노드 (라인) ---------------- */
const attack = (u) => (s) => { s.h.in.atk = true; s.h.in.prefer = u(s); };
export const lastHit = Seq(Cond((s) => s.LH.kill), Act(attack((s) => s.LH.kill)));
export const waveClear = Seq(Cond((s) => s.enemyMin && (s.pushStance || s.melee || allyMinionsNear(s.h.team, s.enemyMin, 9) === 0)), Act(attack((s) => s.enemyMin)));
const structInRange = (s, onlyNexus) => G.units.find((q) => q.structure && q.team !== s.h.team && !q.dead && !q.protected && (!onlyNexus || q.type === 'nexus') && dist(s.h, q) - q.r * 0.6 <= s.h.range);
export const structAttack = (onlyNexus) => Seq(Cond((s) => { const q = s.st = structInRange(s, onlyNexus), need = s.goal === 'siege' || s.goal === 'push' ? 1 : 2; return q && (q.type === 'nexus' || q === s.I.target && s.goal === 'siege' || cover(s, q) >= need); }), Act(attack((s) => s.st)));
// 교착 방지: 막타 대기 등으로 3초 넘게 아무 공격도 못 했고 위험이 낮으면 사거리 안 적 미니언을 그냥 친다
const idleBreak = Seq(Cond((s) => s.idle > 3 && s.enemyMin && s.dangerHere < s.hpAbs * 0.3), Act(attack((s) => s.enemyMin)));
export const laneAttack = Sel(heroAttack, lastHit, structAttack(true), waveClear, structAttack(false), idleBreak);
export const siegeAttack = Sel(heroAttack, lastHit, structAttack(false), waveClear, idleBreak);

/* ---------------- 이동 노드 ---------------- */
/** 목표 미니언 쪽으로 접근 (이미 사거리 안이면 제자리: 들락날락 방지) */
const approachFocus = (s, focus) => {
  const h = s.h, dd = dist(h, focus) || 1;
  if (dd - focus.r * 0.6 <= h.range - 0.6) { hold(s); return true; }
  const ap = standAt(s, focus);
  // 아군 미니언 없이(또는 위험이 큰 곳으로) 적 웨이브 안에 혼자 들어가 맞지 않는다. 막타 직전 목표만 예외
  const lone = allyMinionsNear(h.team, focus, 6) === 0;
  if (s.cau && !s.LH.kill && (lone || s.danger(ap.x, ap.z) > s.hpAbs * (s.early ? 0.12 : 0.2))) return false;
  // 아군 미니언 없이 3기 이상의 적 웨이브로는 우리 포탑 사거리 밖에서 걸어 들어가지 않는다 (타워 밑에서 맞이한다)
  if (lone && s.W.eN >= 3 && !s.LH.kill && !s.map.nearOwnTower(h.team, ap, 1)) return false;
  // 근접 영웅이 사거리 긴 적의 견제 범위 안으로 미니언을 따라 들어가지 않는다 (체력/진입기 충분할 때만 예외)
  const poked = s.has && s.melee && s.foeRanged && Math.hypot(ap.x - s.foe.x, ap.z - s.foe.z) < s.foe.range + (s.early ? 1.6 : 0.8);
  if (poked && (s.early || !(s.hpP > 0.85 && s.ready))) return false;
  aimAt(s, ap); return true;
};
/** 서 있을 자리(웨이브 선두 뒤)로: 데드밴드를 둬서 앞뒤로 들락날락하지 않는다 */
const standMove = (s) => {
  const st = s.map.point(s.h.team, s.stand, s.bot.laneOff), dp = s.pr - s.stand;
  if (dp > (s.cau ? 0.6 : 2.5) || dp < -1.8 || Math.abs(s.off - s.bot.laneOff) > 2.5) aimAt(s, st); else hold(s);
};
export const farmMove = Act((s) => {
  const { h, bot } = s, focus = s.LH.kill || s.LH.soon || ((s.pushStance || s.melee) ? s.anyEnemyMin : null);
  const ok = focus && !s.underTower && !(s.has && s.fd < 6 && !s.melee && s.hpP < 0.5) && approachFocus(s, focus);
  if (!ok) standMove(s);
  // 미니언에게 맞는 중이거나 수적으로 밀리면 뒤로 빠진다. 일단 물러나면 0.8초 유지
  const hot = s.minHeat && s.dangerHere > s.hpAbs * (s.cau ? (s.melee ? 0.3 : 0.12) : (s.melee ? 0.5 : 0.2)) && !s.engaging && !s.underTower;
  if (hot || (s.enN >= s.alN + 2 && !s.pushStance && !s.underTower)) bot.backT = G.t + 0.8;
  if (G.t < (bot.backT || 0) && !s.underTower) aimAt(s, backPoint(s, 4));
  // 회복 중엔 미니언 사거리 밖에서 막타만. 경계(어그로 반경 7.5)에서 매 틱 앞/뒤로 뒤집히지 않도록, 물러난 뒤 1.2초는 제자리에서 기다린다
  if (s.sustain && !s.LH.kill) { if (s.enD > 0) { bot.susT = G.t + 1.2; aimAt(s, backPoint(s, 3)); } else if (G.t < (bot.susT || 0)) hold(s); }
});
export const pushMove = Act((s) => {
  const { h, W, I } = s, q = I.target;
  if (q && allyMinionsNear(h.team, q, q.range + 2) >= 1) { aimAt(s, siegePoint(s, q)); return; }   // 구조물이 아군 미니언 사거리 안: 앞에 서서 철거 (미니언이 탱킹)
  const f = s.LH.kill || s.LH.soon || s.anyEnemyMin;
  if (f && dist(h, f) < 14 && approachFocus(s, f)) return;                                           // 앞을 막는 적 미니언 정리하며 전진
  if (W.aFront !== null) aimAt(s, s.map.point(h.team, W.aFront + 1.0, s.bot.laneOff)); else standMove(s);   // 웨이브 맨 앞을 따라 (미니언 없이 홀로 가지 않는다)
  // 적 영웅이 살아 있는 동안엔 웨이브 선두보다 3 이상 앞서 나가지 않는다
  if (s.has && I.foeDownT <= 0 && W.aFront !== null && s.map.prog(h.team, { x: s.tx, z: s.tz }) > W.aFront + (s.cau ? 1.5 : 3)) aimAt(s, s.map.point(h.team, W.aFront + (s.cau ? 1.5 : 3), s.bot.laneOff));
});
export const siegeMove = Act((s) => { const q = s.I.target; if (q) aimAt(s, siegePoint(s, q)); else farmMove(s); });
export const defendMove = Act((s) => {
  const { h, W } = s, q = W.sieged ? W.sieged.q : W.oTw; let f = null, bd = 1e9;
  for (const u of G.units) { if (u.dead || u.type !== 'minion' || u.team === h.team) continue; const d = Math.hypot(u.x - q.x, u.z - q.z); if (d < bd) { bd = d; f = u; } }
  if (f && bd < q.range + 4 && approachFocus(s, f)) return;
  if (f && bd < q.range + 4 && Math.abs(s.off) < 25) { hold(s); return; }   // 라인 안에서만 제자리 대기 (정글 등 라인 밖에 있으면 아래처럼 구조물 쪽으로 복귀)
  aimAt(s, s.map.point(h.team, s.map.prog(h.team, q) + 3.0, s.bot.laneOff));   // 도착 전: 구조물 사거리 안쪽에서 대기
});
export const tradeMove = Sel(Evade, Kite, Strafe, engageMove);
/** 정글: 캠프 몬스터 중 가장 가까운 놈에게 접근, 사거리 안이면 제자리에서 약한 놈부터 */
export const jungleMove = Act((s) => {
  const c = s.bot.camp, h = s.h; const ms = c ? c.members.filter((m) => !m.dead) : [];
  if (!ms.length) { s.jt = null; hold(s); return; }
  let near = null, nd = 1e9, weak = null, wh = 1e9;
  for (const m of ms) { const d = dist(h, m); if (d < nd) { nd = d; near = m; } if (d - m.r * 0.6 <= h.range && m.hp < wh) { wh = m.hp; weak = m; } }
  s.jt = weak || near;
  if (weak) hold(s); else aimAt(s, standAt(s, near));
});
export const jungleAttack = Seq(Cond((s) => s.jt && dist(s.h, s.jt) - s.jt.r * 0.6 <= s.h.range), Act(attack((s) => s.jt)));
/** 귀가: 기지로 걷는다(추격당하면 뒤쪽 가까운 아군 타워 쪽으로). 안전하면 귀환 채널, 위험하면 탈출 스킬/반격 */
export const homeMove = Run((s) => {
  const { h, bot: B } = s, I = h.in;
  let p = s.map.home(h.team);
  if (s.hunted) {
    let bt = null, bp = -1;
    for (const t of s.map.chain(h.team)) if (t.type === 'tower' && !t.dead) { const tp = s.map.prog(h.team, t); if (tp < s.pr - 3 && tp > bp) { bp = tp; bt = t; } }
    if (bt) p = s.map.point(h.team, bp - 2.5, 0);
  }
  aimAt(s, p);
  const safe = !s.hunted && !s.recentHit && !s.underTower && s.dangerHere < 20 && (!s.has || s.fd > 12);
  if (!s.inB && s.baseD > 20 && safe && G.t >= (B.recallCd || 0) && !h.recall && !h.dash && !h.cast) { startRecall(h); B.recallT = G.t; }
  if (h.recall) hold(s);
  if (s.has && s.fd < 9 && (s.hpP < 0.5 || s.lethal) && G.t >= (B.escCd || 0)) { B.escCd = G.t + 0.5; escapeSkill(s); }
  if (s.has && s.fd < h.range + 0.5 && (!h.def.melee || s.fp < 0.35 || s.fd < 3)) { I.atk = true; I.prefer = s.foe; }
  return OK;
});
/** 분수: 구매 + 회복 */
export const baseMove = Act((s) => { const h = s.h; botBuy(h); s.bot.lastRecall = G.t; aimAt(s, s.map.home(h.team)); });

/* ---------------- 목표별 트리 ---------------- */
const laneTree = (move, att) => Par(Sel(reactiveMove, move), att, nodeSafety, nodeSkills, nodeClear, nodeFinalize);
export const TREES = {
  farm: laneTree(farmMove, laneAttack),
  push: laneTree(pushMove, laneAttack),
  defend: laneTree(defendMove, laneAttack),
  siege: laneTree(siegeMove, siegeAttack),
  trade: Par(tradeMove, Sel(heroAttack, lastHit, waveClear), nodeSafety, nodeSkills, nodeFinalize),
  jungle: Par(Sel(Evade, jungleMove), Sel(Seq(Cond((s) => s.retaliate && s.has), heroAttack), jungleAttack), nodeSafety, nodeClear, nodeFinalize),
  recall: Par(homeMove, nodeSafety, nodeFinalize),
  base: Par(baseMove, nodeFinalize),
};
TREES.fight = TREES.trade; TREES.buff = TREES.boss = TREES.jungle; TREES.retreat = TREES.recall;

/* ---------------- 역할 트리 (5v5: h.role) ---------------- */
/** 서포터: 원딜 곁(약 3~4)을 지킨다. 원딜이 없거나 죽었으면 일반 라인 이동. 미니언은 원딜에게 양보(막타 없음, 원딜이 없을 때만 웨이브 정리) */
const followMove = (move) => Act((s) => {
  const p = partnerOf(s.h); if (!p || p.dead) return move(s);
  if (dist(s.h, p) > 3.0) { const m = s.map; aimAt(s, m.point(s.h.team, m.prog(s.h.team, p) - 1.8, m.laneOff(p) + 1.4)); } else hold(s);
});
const supAttack = Sel(heroAttack, structAttack(true), Seq(Cond((s) => { const p = partnerOf(s.h); return !p || p.dead || dist(s.h, p) > 12; }), waveClear), structAttack(false));
/** 원딜과 7 이상 벌어졌고 가까운 적 영웅이 없으면 다른 이동보다 먼저 따라붙는다 */
const catchUp = Seq(Cond((s) => { const p = partnerOf(s.h); return p && !p.dead && dist(s.h, p) > 7 && !(s.has && s.fd < 9); }), followMove(hold));
const supTree = (move, att) => Par(Sel(catchUp, reactiveMove, followMove(move)), att, nodeSafety, nodeSkills, nodeClear, nodeFinalize);
const SUP = { farm: supTree(farmMove, supAttack), push: supTree(pushMove, supAttack), defend: supTree(defendMove, supAttack), siege: supTree(siegeMove, supAttack), trade: Par(Sel(catchUp, tradeMove), heroAttack, nodeSafety, nodeSkills, nodeFinalize) };
SUP.fight = SUP.trade;
/** 정글러: 캠프가 없으면 가장 빨리 부활하는 자기 진영 캠프 곁에서 대기, 갱킹은 대상(영웅/구조물 위치)으로 접근 */
const waitMove = Act((s) => {
  const h = s.h, side = h.team === 0 ? -1 : 1; let best = null, bt = 1e9;
  for (const c of s.map.camps()) { if (c.side !== side || c.kind === 'boss') continue; const t = c.alive ? 500 : Math.max(0, c.respawnAt - G.t); if (t < bt) { bt = t; best = c; } }
  if (best && dist(h, best) > 5) aimAt(s, standAt(s, best)); else hold(s);
});
const gankMove = Act((s) => { const B = s.bot, t = B.gt && !B.gt.dead ? B.gt : null, p = t || B.gp; if (!p) return hold(s); if (t) aimAt(s, standAt(s, t)); else if (dist(s.h, p) > 6) aimAt(s, p); else hold(s); });
const JUNGLER = {
  farm: Par(Sel(Evade, waitMove), Sel(Seq(Cond((s) => s.retaliate && s.has), heroAttack)), nodeSafety, nodeFinalize),
  gank: Par(Sel(Evade, gankMove), Sel(heroAttack, lastHit, waveClear), nodeSafety, nodeSkills, nodeClear, nodeFinalize),
};
const ROLE_TREES = { support: SUP, jungle: JUNGLER };
export const runTactics = (s) => { const r = ROLE_TREES[s.h.role]; return ((r && r[s.goal]) || TREES[s.goal] || TREES.farm)(s); };
