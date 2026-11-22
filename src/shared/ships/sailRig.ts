/**
 * 돛 뭉치(SailGroup): 서로 붙어 있는 돛 블록(6방향 이웃)이 하나의 돛이다.
 * 뭉치마다 폄(set 0~1)과 각도(trim, rad)가 따로 있고, 줄을 잡은 플레이어가 그 뭉치를 조절한다.
 *
 * 돛 블록은 선체 메시·충돌에 들어가지 않는다. 대신 뭉치마다 천 한 장(엔티티)으로 그려지고,
 * 천은 뭉치의 발자국 중심(돛대 자리)을 축으로 각도에 따라 돈다. 조준(pick)도 천 판을 직접 맞춘다.
 *
 * 좌표: 선박 로컬(블록 좌표계). 선수 = -z, 우현 = +x. 붐은 trim = 0 이면 선미(+z) 쪽, + 면 우현으로 벌어진다:
 *   붐 방향 = (sin trim, cos trim) (x, z).  trim = π/2 면 선체와 직각(사각돛이 뒷바람을 받는 모양).
 */

export interface SailGroup {
  id: number;
  /** 칸 목록: x,y,z 반복 (선박 로컬 정수) */
  cells: number[];
  /** 폄 0(접음)~1(활짝) */
  set: number;
  /** 붐 각도 (rad, + = 우현 쪽) */
  trim: number;
  /** 천의 회전축 (발자국 중심, 로컬 좌표) */
  cx: number;
  cz: number;
  /** 블록이 늘어선 방향: 0 = x 축, 1 = z 축 (이 방향이 trim 의 쉼 자세) */
  axis: 0 | 1;
  /** 쉼 방향 길이(칸) */
  len: number;
  /** 아래 끝 y(칸 아래면), 위 끝 y (칸 윗면) */
  y0: number;
  y1: number;
}

/** 접었을 때 활대에 말려 있는 모습의 높이 (m) */
export const FURLED_HEIGHT = 0.25;
/** 조준 판의 최소 높이 (m) */
export const PICK_MIN_HEIGHT = 2;

/** 쉼 자세의 각도: 블록이 x 축으로 늘어섰으면 π/2, z 축이면 0 */
export const restTrim = (axis: 0 | 1): number => (axis === 0 ? Math.PI / 2 : 0);

const key = (x: number, y: number, z: number): string => `${x},${y},${z}`;

/** 돛 칸 목록(x,y,z 반복)을 이어진 뭉치로 묶는다. 이전 뭉치와 칸이 겹치면 그 상태(폄·각도·id)를 물려받는다 */
export function buildSailGroups(cells: ArrayLike<number>, old: readonly SailGroup[], nextId: () => number): SailGroup[] {
  const index = new Map<string, number>();
  for (let i = 0; i < cells.length; i += 3) index.set(key(cells[i], cells[i + 1], cells[i + 2]), i);
  const seen = new Set<number>();
  const out: SailGroup[] = [];
  const oldAt = new Map<string, SailGroup>();
  for (const g of old) for (let i = 0; i < g.cells.length; i += 3) oldAt.set(key(g.cells[i], g.cells[i + 1], g.cells[i + 2]), g);
  const usedOld = new Set<SailGroup>();
  const D: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (let s = 0; s < cells.length; s += 3) {
    if (seen.has(s)) continue;
    const members: number[] = [];
    const stack = [s];
    seen.add(s);
    while (stack.length) {
      const i = stack.pop()!;
      const x = cells[i], y = cells[i + 1], z = cells[i + 2];
      members.push(x, y, z);
      for (const [dx, dy, dz] of D) {
        const j = index.get(key(x + dx, y + dy, z + dz));
        if (j !== undefined && !seen.has(j)) {
          seen.add(j);
          stack.push(j);
        }
      }
    }
    out.push(describe(members, inherit(members, oldAt, usedOld, nextId)));
  }
  return out;
}

/** 칸이 가장 많이 겹치는 이전 뭉치(아직 안 쓴 것)의 상태를 가져온다. 없으면 새 뭉치 */
function inherit(members: number[], oldAt: Map<string, SailGroup>, used: Set<SailGroup>, nextId: () => number): { id: number; set: number; trim: number | null } {
  const votes = new Map<SailGroup, number>();
  for (let i = 0; i < members.length; i += 3) {
    const g = oldAt.get(key(members[i], members[i + 1], members[i + 2]));
    if (g && !used.has(g)) votes.set(g, (votes.get(g) ?? 0) + 1);
  }
  let best: SailGroup | null = null, n = 0;
  for (const [g, v] of votes) if (v > n) { best = g; n = v; }
  if (best) {
    used.add(best);
    return { id: best.id, set: best.set, trim: best.trim };
  }
  return { id: nextId(), set: 0, trim: null };
}

function describe(cells: number[], from: { id: number; set: number; trim: number | null }): SailGroup {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < cells.length; i += 3) {
    x0 = Math.min(x0, cells[i]); x1 = Math.max(x1, cells[i] + 1);
    y0 = Math.min(y0, cells[i + 1]); y1 = Math.max(y1, cells[i + 1] + 1);
    z0 = Math.min(z0, cells[i + 2]); z1 = Math.max(z1, cells[i + 2] + 1);
  }
  const axis: 0 | 1 = x1 - x0 >= z1 - z0 ? 0 : 1;
  return {
    id: from.id, cells, set: from.set, trim: from.trim ?? restTrim(axis),
    cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, axis, len: axis === 0 ? x1 - x0 : z1 - z0, y0, y1,
  };
}

/** 천의 현재 높이 (접힌 정도 반영). 위쪽 활대에 고정되어 아래가 올라간다 */
export const clothHeight = (g: SailGroup): number => FURLED_HEIGHT + (g.y1 - g.y0 - FURLED_HEIGHT) * g.set;

export interface PanelHit {
  /** 레이 거리 */
  t: number;
  /** 맞은 천 위치에 가장 가까운 돛 칸 */
  x: number;
  y: number;
  z: number;
  /** 천의 법선 (레이 쪽을 향한다, 단위벡터) */
  nx: number;
  nz: number;
}

/** 로컬 좌표의 레이와 천 판의 교차. 없으면 null. 접힌 돛(말려 있음)도 얇게 맞는다 */
export function rayPanel(g: SailGroup, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): PanelHit | null {
  const ux = Math.sin(g.trim), uz = Math.cos(g.trim);
  let nx = uz, nz = -ux; // 천에 수직(수평)
  const denom = dx * nx + dz * nz;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((g.cx - ox) * nx + (g.cz - oz) * nz) / denom;
  if (t < 0 || t > maxDist) return null;
  const hx = ox + dx * t, hy = oy + dy * t, hz = oz + dz * t;
  const u = (hx - g.cx) * ux + (hz - g.cz) * uz;
  const h = clothHeight(g);
  const bottom = g.y1 - h;
  // 접힌 돛도 잡기 쉽게, 조준 판은 최소 높이(PICK_MIN_HEIGHT)를 보장한다 (보이는 천 높이와는 별개)
  const pickBottom = Math.min(bottom, Math.max(g.y0, g.y1 - PICK_MIN_HEIGHT));
  if (Math.abs(u) > g.len / 2 || hy < pickBottom - 0.05 || hy > g.y1 + 0.05) return null;
  if (nx * (ox - hx) + nz * (oz - hz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  // 쉼 자세에서 같은 자리의 칸: 쉼 방향 좌표 = 중심 + u, 높이 = 위 끝에서 비율을 맞춘 값
  const along = g.axis === 0 ? g.cx + u : g.cz + u;
  const yy = g.y0 + ((hy - pickBottom) / Math.max(g.y1 - pickBottom, 1e-6)) * (g.y1 - g.y0);
  let best = 0, bd = Infinity;
  for (let i = 0; i < g.cells.length; i += 3) {
    const a = (g.axis === 0 ? g.cells[i] : g.cells[i + 2]) + 0.5;
    const d = (a - along) ** 2 + (g.cells[i + 1] + 0.5 - yy) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return { t, x: g.cells[best], y: g.cells[best + 1], z: g.cells[best + 2], nx, nz };
}
