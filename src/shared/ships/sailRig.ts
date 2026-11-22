/**
 * 돛 뭉치(SailGroup): 서로 붙어 있는 돛 블록(6방향 이웃)이 하나의 돛이다.
 * 뭉치마다 폄(set 0~1)과 각도(trim, rad)가 따로 있고, 줄을 잡은 플레이어가 그 뭉치를 조절한다.
 *
 * 돛 블록은 선체 메시·충돌에 들어가지 않는다. 대신 뭉치마다 천 한 장(엔티티)으로 그려지고,
 * 천은 뭉치의 발자국 중심(돛대 자리)을 축으로 각도에 따라 돈다. 조준(pick)도 천 판을 직접 맞춘다.
 *
 * 줄은 둘이다. 플레이어는 천이 아니라 줄을 잡는다:
 *   할야드(halyard) — 돛을 올리고 내린다 (폄). 활대 가운데에서 갑판 쪽으로 내려온다.
 *   시트(sheet)     — 붐을 당기고 푼다 (각도). 붐 뒤쪽 끝에서 갑판 쪽으로 내려온다.
 * 두 줄 모두 갑판 위 한 점에 매어 있고, 그 근처(아래 1.8 m)를 조준하면 잡을 수 있다.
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
  /** 쉼 자세에서 천(발자국)의 중심 (로컬 좌표). 칸 ↔ 천 위치 대응에 쓴다 */
  cx: number;
  cz: number;
  /** 천이 도는 축: 돛대(옆의 통나무 기둥) 자리. 돛대가 없으면 천 중심 */
  px: number;
  pz: number;
  /** 축에서 본 천 중심의 위치: 붐 방향(du)과 천의 법선 방향(dn). 천은 돌 때 축에서 이만큼 떨어진 채로 돈다 */
  du: number;
  dn: number;
  /** 블록이 늘어선 방향: 0 = x 축, 1 = z 축 (이 방향이 trim 의 쉼 자세) */
  axis: 0 | 1;
  /** 쉼 방향 길이(칸) */
  len: number;
  /** 아래 끝 y(칸 아래면), 위 끝 y (칸 윗면) */
  y0: number;
  y1: number;
  /** 줄을 매는 갑판 높이 (돛 아래 첫 단단한 칸의 윗면, 없으면 y0 - 2). Ship 이 채운다 */
  deck: number;
}

export type RopeKind = 'halyard' | 'sheet';

/** 사각돛(블록이 x 방향으로 늘어선 돛)이 쉼 자세에서 좌우로 돌 수 있는 폭 (rad, 약 ±34°) */
export const SQUARE_SWING = 0.6;

/** 이 돛의 각도 범위 [최소, 최대]. 사각돛은 기본(돛대와 직각)에서 좌우로 조금, 앞뒤 방향 돛은 중심선에서 좌우 90° 까지 */
export function trimRange(g: SailGroup): [number, number] {
  if (g.axis === 0) return [Math.PI / 2 - SQUARE_SWING, Math.PI / 2 + SQUARE_SWING];
  return [-Math.PI / 2, Math.PI / 2];
}

/** 돌림축(돛대)을 정한다. 쉼 자세 천 중심의 축 기준 위치(du, dn)를 함께 계산한다 */
export function setPivot(g: SailGroup, px: number, pz: number): void {
  g.px = px;
  g.pz = pz;
  const t = restTrim(g.axis);
  const dx = g.cx - px, dz = g.cz - pz;
  g.du = dx * Math.sin(t) + dz * Math.cos(t);
  g.dn = dx * Math.cos(t) - dz * Math.sin(t);
}

/** 지금 각도에서 천의 중심 (로컬 x, z) */
export function panelCenter(g: SailGroup, trim = g.trim): { x: number; z: number } {
  const s = Math.sin(trim), c = Math.cos(trim);
  return { x: g.px + s * g.du + c * g.dn, z: g.pz + c * g.du - s * g.dn };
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
    cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, axis, len: axis === 0 ? x1 - x0 : z1 - z0, y0, y1, deck: y0 - 2,
    px: (x0 + x1) / 2, pz: (z0 + z1) / 2, du: 0, dn: 0,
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
  const pc = panelCenter(g);
  const t = ((pc.x - ox) * nx + (pc.z - oz) * nz) / denom;
  if (t < 0 || t > maxDist) return null;
  const hx = ox + dx * t, hy = oy + dy * t, hz = oz + dz * t;
  const u = (hx - pc.x) * ux + (hz - pc.z) * uz;
  const h = clothHeight(g);
  const bottom = g.y1 - h;
  // 접힌 돛도 잡기 쉽게, 조준 판은 최소 높이(PICK_MIN_HEIGHT)를 보장한다 (보이는 천 높이와는 별개)
  const pickBottom = Math.min(bottom, Math.max(g.y0, g.y1 - PICK_MIN_HEIGHT));
  if (Math.abs(u) > g.len / 2 || hy < pickBottom - 0.05 || hy > g.y1 + 0.05) return null;
  if (nx * (ox - hx) + nz * (oz - hz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  // 쉼 자세에서 같은 자리의 칸. 그 자리에 칸이 없으면(구멍) 천이 없는 곳이라 지나친다
  const along = g.axis === 0 ? g.cx + u : g.cz + u;
  const yy = g.y0 + ((hy - pickBottom) / Math.max(g.y1 - pickBottom, 1e-6)) * (g.y1 - g.y0);
  let best = -1, bd = Infinity;
  for (let i = 0; i < g.cells.length; i += 3) {
    const a = (g.axis === 0 ? g.cells[i] : g.cells[i + 2]) + 0.5;
    const d = (a - along) ** 2 + (g.cells[i + 1] + 0.5 - yy) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  if (best < 0 || bd > 0.55) return null;
  return { t, x: g.cells[best], y: g.cells[best + 1], z: g.cells[best + 2], nx, nz };
}

/**
 * 줄 한 가닥의 양 끝(선박 로컬): top = 위 끝, bottom = 돛대에 박은 줄걸이.
 * 할야드는 활대 중앙 → 돛대 꼭대기 도르래 → 돛대 면을 타고 내려와 줄걸이로 이어진다 (top = 도르래).
 * 시트는 활대 끝 → 반대쪽 돛대 면의 줄걸이.
 */
export function ropeEnds(g: SailGroup, kind: RopeKind): { tx: number; ty: number; tz: number; bx: number; by: number; bz: number } {
  if (kind === 'halyard') {
    const x = g.px - MAST_FACE;
    return { tx: x, ty: g.y1 + 0.3, tz: g.pz, bx: x, by: g.deck + CLEAT_HEIGHT, bz: g.pz };
  }
  const c = panelCenter(g);
  const e = g.len / 2;
  return { tx: c.x + Math.sin(g.trim) * e, ty: g.y1 - 0.06, tz: c.z + Math.cos(g.trim) * e, bx: g.px + MAST_FACE, by: g.deck + CLEAT_HEIGHT, bz: g.pz };
}

/** 돛대 면에서 줄이 떨어져 있는 거리(m)와 줄걸이의 갑판 위 높이(m) */
export const MAST_FACE = 0.6;
export const CLEAT_HEIGHT = 1.0;
/** 줄에서 잡을 수 있는 아래쪽 길이(m)와 조준 반지름(m) */
export const ROPE_GRAB_LENGTH = 1.8;
export const ROPE_GRAB_RADIUS = 0.3;

export interface RopeHit {
  t: number;
  kind: RopeKind;
}

/** 로컬 레이와 두 줄의 잡을 수 있는 부분(아래쪽)의 가장 가까운 교차. 없으면 null */
export function rayRope(g: SailGroup, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): RopeHit | null {
  let best: RopeHit | null = null;
  for (const kind of ['halyard', 'sheet'] as const) {
    const e = ropeEnds(g, kind);
    // 선분: bottom 에서 top 쪽으로 ROPE_GRAB_LENGTH 만큼
    let sx = e.tx - e.bx, sy = e.ty - e.by, sz = e.tz - e.bz;
    const len = Math.hypot(sx, sy, sz) || 1;
    const f = Math.min(1, ROPE_GRAB_LENGTH / len);
    sx *= f; sy *= f; sz *= f;
    // 레이(o + t d) 와 선분(b + s·S, s∈[0,1]) 의 최근접
    const wx = ox - e.bx, wy = oy - e.by, wz = oz - e.bz;
    const a = dx * dx + dy * dy + dz * dz, b = dx * sx + dy * sy + dz * sz, c = sx * sx + sy * sy + sz * sz;
    const d = dx * wx + dy * wy + dz * wz, ee = sx * wx + sy * wy + sz * wz;
    const den = a * c - b * b;
    let s = den > 1e-9 ? (a * ee - b * d) / den : 0;
    s = Math.max(0, Math.min(1, s));
    let t = (b * s - d) / a;
    if (t < 0 || t > maxDist) continue;
    // t 를 고정하고 s 를 다시 맞춘 뒤 거리 계산
    s = Math.max(0, Math.min(1, (ee + b * t) / (c || 1)));
    const px = ox + dx * t - (e.bx + sx * s), py = oy + dy * t - (e.by + sy * s), pz = oz + dz * t - (e.bz + sz * s);
    if (px * px + py * py + pz * pz > ROPE_GRAB_RADIUS * ROPE_GRAB_RADIUS) continue;
    if (!best || t < best.t) best = { t, kind };
  }
  return best;
}
