import { BASE_X, MAP_R, LANE_HALF } from '../util/constants.js';
import { ref } from '../core/state.js';

/* ------------------------------ 라인 기하 ------------------------------
   라인 3개 = 폴리라인(LANES[i].path, 블루 기지 → 레드 기지). 0 = 탑(z<0 쪽 변을 따라 꺾임), 1 = 미드(x 축 직선), 2 = 바텀(z>0).
   t ∈ [0,1] = 블루 쪽 끝(0) → 레드 쪽 끝(1) 정규화 호 길이. s = 같은 위치의 호 길이(월드 단위). off = 라인 법선 방향 오프셋.
   라인 인덱스 li 인자를 생략하면 projectToLane/laneProgress 는 점에서 가장 가까운 라인을, laneAt/lanePoint 는 미드(1)를 쓴다. */
const C = MAP_R - 14 * Math.SQRT2;   // 탑/바텀 라인 중심선이 마름모 변에서 14 안쪽: |x|+|z| = C
const mk = (pts) => {
  const seg = []; let len = 0;
  for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z); seg.push({ a, b, l, s0: len, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l }); len += l; }
  return { path: pts, seg, len };
};
export const LANES = [
  mk([{ x: -57, z: 57 - C }, { x: 0, z: -C }, { x: 57, z: 57 - C }]),
  mk([{ x: -BASE_X, z: 0 }, { x: BASE_X, z: 0 }]),
  mk([{ x: -57, z: C - 57 }, { x: 0, z: C }, { x: 57, z: C - 57 }]),
];
export const LANE_PATH = LANES[1].path;          // 호환: 미드 폴리라인
export const LANE_LEN = LANES[1].len;            // 호환: 미드 길이
export const laneLen = (li = 1) => LANES[li].len;
/** t(0..1) 위치의 라인 li 점과 진행 방향/법선: {x,z,dx,dz,nx,nz} (법선 = (-dz,dx)) */
export function laneAt(t, li = 1) {
  const L = LANES[li], SEG = L.seg, s = Math.max(0, Math.min(1, t)) * L.len; let g = SEG[SEG.length - 1];
  for (const q of SEG) if (s <= q.s0 + q.l) { g = q; break; }
  const k = s - g.s0; return { x: g.a.x + g.dx * k, z: g.a.z + g.dz * k, dx: g.dx, dz: g.dz, nx: -g.dz, nz: g.dx };
}
function projOne(p, li) {
  const L = LANES[li]; let best = null;
  for (const q of L.seg) {
    const k = Math.max(0, Math.min(q.l, (p.x - q.a.x) * q.dx + (p.z - q.a.z) * q.dz)), x = q.a.x + q.dx * k, z = q.a.z + q.dz * k, d = Math.hypot(p.x - x, p.z - z);
    if (!best || d < best.d) best = { d, s: q.s0 + k, x, z, off: (p.x - x) * -q.dz + (p.z - z) * q.dx };
  }
  return { t: best.s / L.len, s: best.s, off: best.off, x: best.x, z: best.z, li, d: best.d };
}
/** 점 p 를 라인에 투영: {t, s, off, x, z, li} (x,z = 라인 위 가장 가까운 점, off = 부호 있는 거리). li 생략 = 가장 가까운 라인 */
export function projectToLane(p, li) {
  if (li !== undefined && li !== null && li >= 0) return projOne(p, li);
  let best = null; for (let i = 0; i < LANES.length; i++) { const r = projOne(p, i); if (!best || r.d < best.d) best = r; }
  return best;
}
/** 팀 관점 진행도 0(자기 쪽 끝)..1(적 쪽 끝) */
export const laneProgress = (team, p, li) => { const t = projectToLane(p, li).t; return team === 0 ? t : 1 - t; };
/** 두 점의 라인 호 길이 거리 (a 에서 가장 가까운 라인 기준) */
export const laneDist = (a, b, li) => { const l = li ?? projectToLane(a).li; return Math.abs(projOne(a, l).s - projOne(b, l).s); };
/** 구조물 위치: 라인 구조물(arcs)은 라인 호 길이(레드는 반대 끝 기준), 기지 구조물은 (rx, z) */
export function structPos(team, d, li) {
  if (d.arcs) { const L = LANES[li], a = laneAt((team === 0 ? d.arcs[li] : L.len - d.arcs[li]) / L.len, li); return { x: a.x, z: a.z }; }
  return { x: (team === 0 ? -1 : 1) * d.rx, z: d.z };
}
/** 플레이 영역(마름모 |x|+|z|<=MAP_R-pad) 안으로 점을 당겨 넣는다 (영웅/몬스터/스킬 목표점) */
export function clampMap(u, pad = 2.5) {
  const A = ref.game && ref.game.state.arena;
  if (A) { const m = A.R - Math.min(pad, 4), l = Math.hypot(u.x, u.z); if (l > m) { u.x *= m / l; u.z *= m / l; } return u; }   // 아레나: 원형 경계 (카메라용 큰 pad 는 4 로 제한)
  const lim = MAP_R - pad;
  u.x = Math.max(-LANE_HALF + 2, Math.min(LANE_HALF - 2, u.x));
  const m = lim - Math.abs(u.x); if (Math.abs(u.z) > m) u.z = Math.sign(u.z) * m;
  return u;
}
/* ---- 구조물/정글 질의 (AI 가 쓰는 공용 헬퍼) ---- */
/* World 메서드로 위임하는 호환 래퍼 (AI 가 쓰는 공용 헬퍼) */
export const structChain = (team, li) => ref.game.world.structChain(team, li);
export const outerStruct = (team, li) => ref.game.world.outerStruct(team, li);
export const openStructs = (team, li) => ref.game.world.openStructs(team, li);
export const campList = () => ref.game.world.campList();
export const neutralMonsters = () => ref.game.world.neutralMonsters();
/* ---- 팀 관점 라인 좌표 (AI 가 x*dir 대신 쓴다: 꺾인 라인에서도 성립) ---- */
/** 팀 관점 진행 거리(월드 단위): 자기 쪽 라인 끝 0 .. 적 쪽 끝 라인 길이 */
export const laneProg = (team, p, li) => { const r = projectToLane(p, li); return (team === 0 ? r.t : 1 - r.t) * LANES[r.li].len; };
/** 팀 관점 진행 거리 prog 에서 법선 방향 off 만큼 떨어진 점 + 적 기지 쪽 단위 방향 {x,z,fx,fz} */
export function lanePoint(team, prog, off = 0, li = 1) {
  const len = LANES[li].len, t = Math.max(0, Math.min(1, prog / len)), a = laneAt(team === 0 ? t : 1 - t, li), k = team === 0 ? 1 : -1;
  return { x: a.x + a.nx * off, z: a.z + a.nz * off, fx: a.dx * k, fz: a.dz * k };
}
