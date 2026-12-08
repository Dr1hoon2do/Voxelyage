import { Act, Cond, FAIL, OK, Par, Run, Sel, Seq } from './bt.js';
import { botBuy, botMove } from './BotActions.js';
import { G } from '../core/state.js';
import { botSense } from './Blackboard.js';
import { TowerSafety } from './LaneTree.js';
import { rnd } from '../util/math.js';
import { towerThreat } from './ThreatMap.js';
import { botEscape, nodeSurvival } from './SurvivalTree.js';
import { botAttackTree, botMoveTree } from './CombatTree.js';

/* ================= 루트 트리 =================
   우선순위(위가 높음):
   1 사망 → 구매만            2 스킬 회피
   3 영웅 전용 오버라이드
   5 생존 상태(후퇴·귀환·베이스)  6 라인 전투 = Par( 이동 · 안전필터 · 공격 · 스킬 · 마무리 ) */
export const nodeDead = Seq(Cond((s) => s.h.dead), Act((s) => { s.B.state = 'base'; s.B.mode = null; s.h.in.mx = s.h.in.mz = 0; botBuy(s.h); }));
export const nodeDodge = Run((s) => {
  const { h, B, D, dir, foe, fd } = s, I = h.in;
  if (D.dodge > 0 && B.dodgeT <= 0) {   // 직선형 스킬
    for (const p of G.projs) {
      if (!p.line || p.team === h.team) continue;
      const rx = h.x - p.x, rz = h.z - p.z, along = rx * p.dx + rz * p.dz, perp = rx * -p.dz + rz * p.dx;
      if (along > 0.5 && along < 9 && Math.abs(perp) < p.width + 0.8 && Math.random() < D.dodge) { B.dodgeT = 0.35; const sg = perp >= 0 ? 1 : -1; B.dodgeDir = [-p.dz * sg, p.dx * sg]; break; }
    }
  }
  if (D.dodge > 0 && B.dodgeT <= 0) {   // 투척형(유탄) 착탄 지점
    for (const p of G.projs) {
      if (!p.lob || p.team === h.team) continue;
      const dd = Math.hypot(h.x - p.tx, h.z - p.tz);
      if (dd < p.radius + 0.9 && p.dur - p.tt < 0.9 && Math.random() < D.dodge) { B.dodgeT = 0.5; const l = dd || 1; B.dodgeDir = dd < 0.05 ? [-dir, 0] : [(h.x - p.tx) / l, (h.z - p.tz) / l]; break; }
    }
  }
  if (B.dodgeT > 0) { I.mx = B.dodgeDir[0]; I.mz = B.dodgeDir[1]; if (s.has && fd < h.range + 1) { I.atk = true; I.prefer = foe; } return OK; }
  return FAIL;
});
/* 영웅 전용 오버라이드: def.tree.override (없으면 FAIL) */
export const nodeHeroOverride = Run((s) => {
  const { h, foe, fd, hpP } = s, I = h.in, t = h.def.tree;
  if (t && t.override) { const rr = t.override(s); if (rr === FAIL && s.ignoreFoe) botResense(s); return rr; }
  return FAIL;
});
export function botResense(s) { const n = botSense(s.h, null, 1e9, s.hpP); n.seen = s.seen; n.dt = s.dt; n.ignoreFoe = true; for (const k of Object.keys(s)) delete s[k]; Object.assign(s, n); }   // 적을 없는 것으로 보고 블랙보드 재계산
export const nodeSafetyFilter = Act((s) => {   // 타워 접근 제한 + 근접 금지 구역 (모든 모드 공통)
  const { h, B, dir, foe, hpP } = s; let { tx, tz } = s;
  s.tx = tx; s.tz = tz; TowerSafety(s); tx = s.tx; tz = s.tz;
  if (s.has && s.melee && s.foeRanged && B.mode !== 'engage' && (s.early || hpP < 0.6)) {   // 금지 구역
    const zr = foe.range + (s.early ? 1.4 : 0.8), zx = tx - foe.x, zz = tz - foe.z, zd = Math.hypot(zx, zz) || 1;
    if (zd < zr) { tx = foe.x + zx / zd * zr; tz = foe.z + zz / zd * zr; }
  }
  if (s.has && s.sustain && B.mode !== 'engage' && !s.killable) {   // 열세/저체력: 적 사거리(+스킬 사거리 여유) 안으로 들어가지 않는다
    const zr = foe.range + 1.0 + (s.foeReady > 0 ? 1.8 : 0.3), zx = tx - foe.x, zz = tz - foe.z, zd = Math.hypot(zx, zz) || 1;
    if (zd < zr) { tx = foe.x + zx / zd * zr; tz = foe.z + zz / zd * zr; }
  }
  s.tx = tx; s.tz = tz;
});
export const nodeSkills = Run((s) => {   // 스킬: 결정 주기마다(+사람 같은 반응 지연), 미사일 비행 중엔 매 틱
  const { h, B, D, foe, fd } = s, t = h.def.tree;
  s.missileLive = !!(h.missile && !h.missile.finished) ;   // 재시전 가능한 스킬(미사일 기폭)은 매 틱 판단
  if (!s.has) return FAIL;
  const decide = B.think <= 0;
  if (!decide && !s.missileLive) return FAIL;
  s.roll = decide ? Math.random() < D.skillProb : true;
  const lead = fd / 26 * D.lead, px = foe.x + (foe.vx || 0) * lead, pz = foe.z + (foe.vz || 0) * lead;
  s.ang = decide ? Math.atan2(px - h.x, pz - h.z) + rnd(-D.aimErr, D.aimErr) : 0; s.dx = Math.sin(s.ang); s.dz = Math.cos(s.ang);
  if (decide) B.think = D.react + rnd(0.1, 0.3);
  if (decide && towerThreat(h.x, h.z, h.team, 0) && !h.def.melee) return FAIL;
  if (t && t.skills) return t.skills(s);
  h.def.bot(h, { foe, fd, fp: s.fp, roll: s.roll, ang: s.ang, hpP: s.hpP, S: s }); return OK;
});
export const nodePushSkill = Run((s) => { const t = s.h.def.tree; if (t && t.clear && t.clear(s) === OK) return OK; if (s.h.in.atk) return FAIL; if (t && t.push) return t.push(s); if (s.h.def.pushSkill) { s.h.def.pushSkill(s.h, s); return OK; } return FAIL; });
export const nodeFinalize = Act((s) => { if (s.esc) botEscape(s); botMove(s.h, s.tx, s.tz, 0.7); });
export const botLane = Par(botMoveTree, nodeSafetyFilter, nodeSkills, botAttackTree, nodePushSkill, nodeFinalize);
export const botRoot = Sel(nodeDead, nodeDodge, nodeHeroOverride, nodeSurvival, botLane);
