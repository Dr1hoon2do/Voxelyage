import { BASE_X, MAP_R, LANE_HALF } from '../util/constants.js';
import { G } from '../core/state.js';

/* ------------------------------ 라인 기하 ------------------------------
   라인은 폴리라인(LANE_PATH, 블루 기지 → 레드 기지). 지금은 x 축 직선이지만 미니언/헬퍼는 꺾인 라인도 처리한다.
   t ∈ [0,1] = 블루 기지(0) → 레드 기지(1) 정규화 호 길이. s = 같은 위치의 호 길이(월드 단위). off = 라인 법선 방향 오프셋. */
export const LANE_PATH = [{ x: -BASE_X, z: 0 }, { x: BASE_X, z: 0 }];
const SEG = []; export let LANE_LEN = 0;
for (let i = 0; i + 1 < LANE_PATH.length; i++) { const a = LANE_PATH[i], b = LANE_PATH[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z); SEG.push({ a, b, l, s0: LANE_LEN, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l }); LANE_LEN += l; }
/** t(0..1) 위치의 라인 점과 진행 방향/법선: {x,z,dx,dz,nx,nz} (법선 = (-dz,dx)) */
export function laneAt(t) {
  const s = Math.max(0, Math.min(1, t)) * LANE_LEN; let g = SEG[SEG.length - 1];
  for (const q of SEG) if (s <= q.s0 + q.l) { g = q; break; }
  const k = s - g.s0; return { x: g.a.x + g.dx * k, z: g.a.z + g.dz * k, dx: g.dx, dz: g.dz, nx: -g.dz, nz: g.dx };
}
/** 점 p 를 라인에 투영: {t, s, off, x, z} (x,z = 라인 위 가장 가까운 점, off = 부호 있는 거리) */
export function projectToLane(p) {
  let best = null;
  for (const q of SEG) {
    const k = Math.max(0, Math.min(q.l, (p.x - q.a.x) * q.dx + (p.z - q.a.z) * q.dz)), x = q.a.x + q.dx * k, z = q.a.z + q.dz * k, d = Math.hypot(p.x - x, p.z - z);
    if (!best || d < best.d) best = { d, s: q.s0 + k, x, z, off: (p.x - x) * -q.dz + (p.z - z) * q.dx };
  }
  return { t: best.s / LANE_LEN, s: best.s, off: best.off, x: best.x, z: best.z };
}
/** 팀 관점 진행도 0(자기 기지)..1(적 기지) */
export const laneProgress = (team, p) => { const t = projectToLane(p).t; return team === 0 ? t : 1 - t; };
/** 두 점의 라인 호 길이 거리 */
export const laneDist = (a, b) => Math.abs(projectToLane(a).s - projectToLane(b).s);
/** 플레이 영역(마름모 |x|+|z|<=MAP_R-pad) 안으로 점을 당겨 넣는다 (영웅/몬스터/스킬 목표점) */
export function clampMap(u, pad = 2.5) {
  const lim = MAP_R - pad;
  u.x = Math.max(-LANE_HALF + 2, Math.min(LANE_HALF - 2, u.x));
  const m = lim - Math.abs(u.x); if (Math.abs(u.z) > m) u.z = Math.sign(u.z) * m;
  return u;
}
/* ---- 구조물/정글 질의 (AI 가 쓰는 공용 헬퍼) ---- */
/** 팀 구조물을 파괴 순서대로: [t1,t2,t3,inhib,twinA,twinB,nexus] (죽은 것 포함) */
export const structChain = (team) => G.chain[team];
/** 팀의 살아 있는 가장 바깥(적이 처음 만나는) 포탑/넥서스 (억제기 제외) */
export const outerStruct = (team) => G.chain[team].find((s) => !s.dead && s.type !== 'inhib') || G.nexus[team];
/** 지금 공격 가능한(보호 해제된) 팀 구조물들 */
export const openStructs = (team) => G.chain[team].filter((s) => !s.dead && !s.protected);
/** 정글 캠프 목록 [{id,kind,x,z,side(-1=블루쪽,1=레드쪽),lane(-1/1=라인 한쪽),alive,respawnAt,members,reward}] */
export const campList = () => G.camps || [];
/** 살아 있는 중립 몬스터 */
export const neutralMonsters = () => G.units.filter((u) => u.type === 'monster' && !u.dead);
/* ---- 팀 관점 라인 좌표 (AI 가 x*dir 대신 쓴다: 꺾인 라인에서도 성립) ---- */
/** 팀 관점 진행 거리(월드 단위): 자기 쪽 라인 끝 0 .. 적 쪽 끝 LANE_LEN */
export const laneProg = (team, p) => laneProgress(team, p) * LANE_LEN;
/** 팀 관점 진행 거리 prog 에서 법선 방향 off 만큼 떨어진 점 + 적 기지 쪽 단위 방향 {x,z,fx,fz} */
export function lanePoint(team, prog, off = 0) {
  const t = Math.max(0, Math.min(1, prog / LANE_LEN)), a = laneAt(team === 0 ? t : 1 - t), k = team === 0 ? 1 : -1;
  return { x: a.x + a.nx * off, z: a.z + a.nz * off, fx: a.dx * k, fz: a.dz * k };
}
