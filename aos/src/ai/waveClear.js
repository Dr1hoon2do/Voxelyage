import { foesRect, targetable } from '../world/Queries.js';
import { G } from '../core/state.js';
import { FAIL, OK } from './bt.js';
import { canCast, castSkill } from '../heroes/Skills.js';
import { skMana } from '../units/Hero.js';
import { wavePack } from './heroTreeKit.js';
import { rk } from '../heroes/common.js';

/* ==================================================================
   웨이브 클리어 스킬 (Wave-Clear Skills)  -  근접 영웅이 스킬로 미니언 웨이브를 정리해 웨이브 균형을 맞춘다
   HERO_DEFS[k].tree.clear = waveClearSkills  (nodePushSkill 이 평타 중에도 매 틱 호출; 0.25초 단위로 판단)
   조건: 적 영웅이 멀다(>13) · 타워 밑 아님 · 체력 50%+ · 시전 후에도 마나 예비분 유지(적 영웅이 가까우면 교전용으로 더 남긴다)
   Beta: 돌진(Q)/대지 강타(E)/강제 소환(R)을 미니언 3+(포격 미니언 가중)가 일직선·사각형 안에 있을 때
   Harin: 점액 도약(E) 3+ 뭉친 미니언 위로 · 점액 낚아채기(Q) 포격/원거리 미니언을 끌어와 막타 · 점액 포옹(W) 체력이 깎였을 때 큰 미니언에 붙어 회복
   ================================================================== */
export const clearHits = (h, dx, dz, len, hw, mons) => foesRect(h, dx, dz, len, hw, 0.2).filter((o) => o.u.type === 'minion' || (mons && o.u.type === 'monster'));   // mons: 정글 목표일 때만 중립 몬스터도 대상
export const clearVal = (hits) => { let v = 0; for (const o of hits) v += o.u.siege ? 3 : o.u.ranged ? 1.3 : 1; return v; };   // 포격(siege)/원거리 가중
// 가장 많이(가중) 맞는 방향 탐색: 적 미니언 쪽을 향한 후보 방향 중 최선 → {dx,dz,n,v}
export function clearBestDir(h, len, hw, reach, mons) {
  let best = null;
  for (const u of G.units) {
    if (u.dead || u.team === h.team || !(u.type === 'minion' || (mons && u.type === 'monster')) || !targetable(u)) continue;
    const d = Math.hypot(u.x - h.x, u.z - h.z); if (d > reach || d < 0.3) continue;
    const dx = (u.x - h.x) / d, dz = (u.z - h.z) / d, hits = clearHits(h, dx, dz, len, hw, mons), v = clearVal(hits);
    if (!best || v > best.v) best = { dx, dz, n: hits.length, v };
  }
  return best;
}
export function waveClearSkills(s) {
  const h = s.h, B = s.B, id = h.def.id, mons = s.goal === 'jungle' || s.goal === 'buff' || s.goal === 'boss'; if (!h.def.melee) return FAIL;
  if (G.t < (B.clearT || 0)) return FAIL; B.clearT = G.t + 0.25;
  if (h.dash || h.cast || h.stunT > 0 || s.underTower || s.hpP < 0.5 || (s.has && s.fd < 13) || s.dangerHere > s.hpAbs * 0.5) return FAIL;
  const resv = (s.has && s.fd < 28 ? 0.3 : 0.1) * h.maxmp, can = (k) => canCast(h, k) && h.mp - skMana(h, k) >= resv, cast = (k, d, pw) => { castSkill(h, k, d.dx, d.dz, pw === undefined ? 1 : pw); return OK; };
  if (id === 'beta') {
    if (can(3) && s.hpP > 0.7 && (!s.has || s.fd > 20)) { const d = clearBestDir(h, 10, 2.1, 9, mons); if (d && d.n >= 5) return cast(3, d); }   // R: 큰 웨이브를 끌어당겨 한 번에 (적 영웅은 멀 때만)
    if (can(2)) { const d = clearBestDir(h, 3.8, 1.7, 4, mons); if (d && d.v >= 3) return cast(2, d); }                                  // E: 앞의 뭉친 미니언 띄우기
    if (can(0)) { const d = clearBestDir(h, 6.5, 1.2, 7, mons); if (d && d.v >= 3.5 && s.danger(h.x + d.dx * 6, h.z + d.dz * 6) < s.hpAbs * 0.3) return cast(0, d); }   // Q: 일직선으로 휩쓸기
  } else if (id === 'harin') {
    const mins = G.units.filter((u) => !u.dead && u.team !== h.team && u.type === 'minion' && targetable(u));
    const dd = (u) => Math.hypot(u.x - h.x, u.z - h.z);
    // E: 뭉친 미니언 위로 도약해 늪 (웨이브 정리 · 푸시)
    if (can(2) && s.hpP >= 0.6) { const w = wavePack(h, 2.6); if (w.n >= 3 && s.danger(w.u.x, w.u.z) < s.hpAbs * 0.5) { const d = dd(w.u) || 1; return cast(2, { dx: (w.u.x - h.x) / d, dz: (w.u.z - h.z) / d }, Math.min(1, d / 6.5)); } }
    // Q: 포격/원거리 미니언(또는 막타 가능한 미니언)을 근접 사거리로 끌어온다
    if (can(0) && s.hpP >= 0.5) {
      const qd = rk([22, 34, 46, 58, 70], h.rank[0]) + 0.04 * h.maxhp + 0.2 * h.ap; let tg = null, ts = -1e9;
      for (const u of mins) { const d = dd(u); if (d < 3 || d > 5.4) continue; const kill = u.hp <= qd * 0.7 * 100 / (100 + (u.armor || 0)); if (!(u.siege || u.ranged || kill)) continue; const sc = (u.siege ? 3000 : u.ranged ? 1500 : 0) + (kill ? 1000 : 0) - d * 10; if (sc > ts) { ts = sc; tg = u; } }
      if (tg) { const d = dd(tg); return cast(0, { dx: (tg.x - h.x) / d, dz: (tg.z - h.z) / d }); }
    }
    // W: 체력이 깎였을 때 몸집 큰 미니언에 붙어 회복 (원거리/포격 우선)
    if (can(1) && s.hpP < 0.85) {
      let tg = null, ts = -1e9; for (const u of mins) { const d = dd(u); if (d > 3.8 || u.hp < 150) continue; const sc = (u.siege ? 3000 : u.ranged ? 1500 : 0) + u.hp - d * 10; if (sc > ts) { ts = sc; tg = u; } }
      if (tg) { const d = dd(tg) || 1; return cast(1, { dx: (tg.x - h.x) / d, dz: (tg.z - h.z) / d }); }
    }
  }
  return FAIL;
}
