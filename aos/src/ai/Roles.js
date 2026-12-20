import { G } from '../core/state.js';
import { dist } from '../util/math.js';
import { gridOf } from '../world/MapGrid.js';
import { TeamIntel } from './TeamIntel.js';

/* ======================================================================
   역할 행동(5v5): 정글러의 갱킹 판단, 서포터의 파트너(원딜) 찾기. 모드 분기가 아니라 영웅의 h.role 로만 갈린다 (role 이 없으면 아무 영향 없음).
   로밍(라인을 떠나 움직이기)은 정글러·서포터만 한다: 탑/미드/원딜은 항상 자기 라인.
   ====================================================================== */
export const GANK_LV = 3, GANK_CD = 28, GANK_MAX = 20;
export const partnerOf = (h) => { for (const a of G.heroes) if (a.team === h.team && a.role === 'adc' && a !== h) return a; return null; };
const laner = (u, li) => u.role !== 'jungle' && u.li === li;

/** 갱킹/합류 대상 라인 고르기. 반환 {li, tgt(영웅|null), x, z, score} 또는 null.
    점수: 체력 낮은 적 영웅(+가까움) · 아군 라이너가 적 영웅과 붙어 열세 · 적 웨이브가 우리 구조물에 박힘(방어 합류) · 우리가 구조물을 치는 라인(후반 합류) */
export function gankPick(s) {
  const h = s.h, T = TeamIntel.of(h.team).refresh(), map = gridOf(); let best = null;
  for (let li = 0; li < 3; li++) {
    const mates = T.allies.filter((a) => laner(a, li)), foes = T.foes.filter((e) => laner(e, li));
    const view = TeamIntel.of(h.team).view(li), W = view.W; let sc = 0, tgt = null, x = 0, z = 0;
    for (const e of foes) {
      const tt = dist(h, e) / (h.baseMs || 6); if (tt > 15 || map.towerThreat(e.x, e.z, h.team, 0.5)) continue;
      const fp = e.hp / e.maxhp, mate = mates.find((a) => dist(a, e) < 16), v = (fp < 0.55 ? 0.95 - fp : 0) + (mate ? 0.3 : 0) + (mate && mate.hp / mate.maxhp < 0.5 ? 0.15 : 0) - tt * 0.015;
      if (v > sc) { sc = v; tgt = e; x = e.x; z = e.z; }
    }
    if (W.sieged && W.sieged.n >= 3 && mates.length && sc < 0.6) { sc = 0.6; tgt = null; x = W.sieged.q.x; z = W.sieged.q.z; }   // 방어 합류 (포탑이 무너지기 전)
    else if (!tgt && G.t > 600 && mates.length && W.crashed && view.target) { sc = 0.5; x = view.target.x; z = view.target.z; }       // 후반: 아군이 공성하는 라인에 합류
    if (sc > 0.5 && (!best || sc > best.score)) best = { li, tgt, x, z, score: sc };
  }
  return best;
}
/** 갱킹 상태 관리: 시작 조건 확인 + 진행 중 종료 판단. 매 결정 틱 호출 (정글러). bot.gl = 갱킹 라인(없으면 null) */
export function gankUpdate(s) {
  const h = s.h, B = s.bot;
  if (B.gl === undefined) { B.gl = null; B.gankCd = 0; B.stats.gank = 0; B.stats.gankArr = 0; }
  if (B.gl !== null) {
    const t = B.gt, arrived = dist(h, t || B.gp) < 11;
    if (arrived && !B.gArr) { B.gArr = true; B.stats.gankArr++; B.gArrT = G.t; }
    const over = G.t > B.glEnd || s.hpP < 0.35 || (t && t.dead) || (B.gArr && G.t - B.gArrT > 6 && (!s.has || s.fd > 20));
    if (over) { B.gl = null; B.gt = null; B.gArr = false; h.li = 1; }
  } else if (G.t >= B.gankCd && G.t >= (B.gTryT || 0)) {
    B.gTryT = G.t + 0.7;
    if (s.level >= GANK_LV && s.hpP > 0.6 && s.mpP > 0.3) {
      const p = gankPick(s);
      if (p) { B.gl = p.li; B.gt = p.tgt; B.gp = { x: p.x, z: p.z }; B.glEnd = G.t + GANK_MAX; B.gankCd = G.t + GANK_CD; B.gArr = false; B.stats.gank++; h.li = p.li; B.camp = null; }
    }
  }
  return B.gl;
}
