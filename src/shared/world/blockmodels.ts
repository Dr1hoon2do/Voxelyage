/**
 * 블록 정의 틀: 방향(Facing), 모양 있는 블록(모델), 사용 가능한 블록(use).
 *
 * 대부분의 블록은 평범한 정육면체지만, 조타륜처럼 모양이 뚜렷해야 하거나 방향이 있는 블록(마인크래프트의 엔티티 블록 같은 것)은
 *   - 방향: 방향마다 블록 id 를 따로 둔다 (북/동/남/서). 저장·선박 조립·분리·잔해에 별도 상태 배열이 필요 없다.
 *   - 모양: 1/16 칸 단위의 색 입힌 상자 목록(모델)으로 그린다. 조준은 칸 전체로 하므로 맞히기 쉽고, 충돌은 기본이 칸 전체다(BLOCK_COLLIDER, BLOCK_HULL 로 줄이거나 바꾼다).
 *   - 사용: use 로 어떤 동작을 하는 블록인지 등록한다 (조타륜 = 'helm'). 돛·닻은 같은 방식으로 여기에 등록한다.
 * 모델이 있는 블록은 이웃의 면을 가리지 않는다(BLOCK_FULL 이 아니다). 그래서 작은 받침 주변에서도 바닥이 보인다.
 */
import { BLOCK_BASE, BLOCK_SOLID, Block, hexToLinear } from './blocks';
import { patternTile, type Pattern } from './tiles';
import { WHEEL_SPEC, WOODS, cartBlockId, handleBlockId, rampBlockId, shade, wheelBlockId } from './woods';

/** 방향. 선박 로컬에서는 N = 선수(-z), E = 우현(+x), S = 선미(+z), W = 좌현(-x) */
export const Facing = { N: 0, E: 1, S: 2, W: 3 } as const;
export type FacingId = 0 | 1 | 2 | 3;
/** 방향의 (dx, dz) */
export const FACING_VEC: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
export const FACING_NAME_WORLD = ['북', '동', '남', '서'];
export const FACING_NAME_SHIP = ['선수', '우현', '선미', '좌현'];

/** 수평 방향 (dx, dz) 에 가장 가까운 동서남북 */
export function facingFromDir(dx: number, dz: number): FacingId {
  if (Math.abs(dz) >= Math.abs(dx)) return dz <= 0 ? 0 : 2;
  return dx > 0 ? 1 : 3;
}

/** 위에서 보아 시계 방향으로 turns 번 돌린 방향 */
export const rotateFacing = (f: FacingId, turns: number): FacingId => (((f + turns) % 4) + 4) % 4 as FacingId;

/** 방향을 가질 수 있는 기준 블록 → 방향별 변형 id [북, 동, 남, 서] */
/** 블록 id → 방향별 변형 id [북, 동, 남, 서]. 변형 어느 것으로 찾아도 같은 묶음이 나온다 (조타륜, 나무별 수레 바퀴) */
const VARIANTS: ([number, number, number, number] | undefined)[] = new Array(256).fill(undefined);
const addVariants = (quad: [number, number, number, number]): void => quad.forEach((id) => (VARIANTS[id] = quad));
addVariants([Block.Helm, Block.HelmE, Block.HelmS, Block.HelmW]);
WOODS.forEach((_, w) => {
  for (const size of [0, 1, 2]) addVariants([0, 1, 2, 3].map((f) => wheelBlockId(w, f, size)) as [number, number, number, number]);
  addVariants([0, 1, 2, 3].map((f) => handleBlockId(w, f)) as [number, number, number, number]);
  addVariants([0, 1, 2, 3].map((f) => rampBlockId(w, f)) as [number, number, number, number]);
});

export const hasFacing = (id: number): boolean => VARIANTS[id] !== undefined;
/** 기준 블록(또는 변형)을 f 방향의 id 로. 방향이 없는 블록은 그대로 */
export function withFacing(id: number, f: FacingId): number {
  const v = VARIANTS[id];
  return v ? v[f] : id;
}
export function facingOf(id: number): FacingId {
  const v = VARIANTS[id];
  const i = v ? v.indexOf(id) : 0;
  return (i < 0 ? 0 : i) as FacingId;
}

/** 축에 정렬된 회전 S (행 우선 3×3, 로컬 → 월드)로 블록 방향을 옮긴다. 방향 없는 블록은 그대로 */
export function rotateBlockBy(id: number, S: ReadonlyArray<number>): number {
  if (!hasFacing(id)) return id;
  const [fx, fz] = FACING_VEC[facingOf(id)];
  return withFacing(id, facingFromDir(S[0] * fx + S[2] * fz, S[6] * fx + S[8] * fz));
}

/* ---------------- 사용 ---------------- */
export type UseKind = 'helm' | 'anchor' | 'oar' | 'cannon' | 'container' | 'cart' | 'dungeon';
const USE: Record<number, UseKind> = { [Block.Helm]: 'helm', [Block.Anchor]: 'anchor', [Block.Oar]: 'oar', [Block.Cannon]: 'cannon', [Block.Stove]: 'container', [Block.WaterBarrel]: 'container', [Block.RainCatcher]: 'container', [Block.Distiller]: 'container', [Block.CartBox]: 'container', [Block.CartHandle]: 'cart', [Block.DungeonCore]: 'dungeon' };
/** 이 블록을 '사용'(우클릭/놓기 버튼)하면 일어나는 일. 없으면 null */
export const useKind = (id: number): UseKind | null => USE[BLOCK_BASE[id]] ?? null;
export const isHelm = (id: number): boolean => useKind(id) === 'helm';

/* ---------------- 모델 ---------------- */
export interface ModelBox {
  /** 1/16 칸 단위 (0~16) */
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  /** 선형 RGB (아이콘 평균색 등에 쓴다) */
  rgb: [number, number, number];
  /** 면마다 그리는 16x16 타일 (0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z). 면마다 다르게 칠할 수 있다 */
  tiles: [number, number, number, number, number, number];
  /** 이 상자는 벽이다: 이 면(0 +x, 1 -x, 4 +z, 5 -z)의 이웃이 BLOCK_JOIN 블록이면 그리지 않는다 (이어 붙은 칸 사이가 트인다) */
  join?: number;
  /** 이 상자는 바로 위 칸이 같은 블록(겹쳐 자란 풀)일 때만 그린다: 아래 칸의 줄기가 위 칸으로 이어지게 */
  stack?: boolean;
}

/**
 * 상자 하나. hex 와 무늬(pattern)로 16x16 타일을 만들고, faces 로 위·아래·옆면만 다른 색으로 칠할 수 있다.
 * 같은 색과 무늬는 같은 타일이다.
 */
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hex: number, pattern: Pattern = 'plain', faces: { top?: number; bottom?: number; side?: number } = {}): ModelBox => {
  const t = (c: number | undefined) => patternTile(pattern, c ?? hex);
  const side = t(faces.side);
  return { x0, y0, z0, x1, y1, z1, rgb: hexToLinear(hex), tiles: [side, side, t(faces.top), t(faces.bottom), side, side] };
};

/** 칸 중심 (8, 8) 을 축으로 위에서 보아 시계 방향 90° × turns */
function rotateModel(boxes: ModelBox[], turns: number): ModelBox[] {
  const t = ((turns % 4) + 4) % 4;
  if (t === 0) return boxes;
  return boxes.map((b) => {
    let { x0, z0, x1, z1 } = b;
    for (let i = 0; i < t; i++) {
      // (x, z) → (8 - (z - 8), 8 + (x - 8)) = (16 - z, x)
      const nx0 = 16 - z1, nx1 = 16 - z0, nz0 = x0, nz1 = x1;
      x0 = nx0; x1 = nx1; z0 = nz0; z1 = nz1;
    }
    return { ...b, x0, z0, x1, z1 };
  });
}

const WOOD = 0x8a5a2e;
const DARK = 0x573719;
const BRASS = 0xc9a24a;
const PEG = 0xb98a4a;

/**
 * 조타륜 (북향). 조타수는 칸의 남쪽(+z)에서 북쪽을 보고 선다. 받침판과 기둥 위에 바퀴가 서 있다.
 * 바퀴는 칸 격자(1.4/16)로 찍은 원: 테두리 고리, 살대 8개, 놋쇠 중심축, 테두리 밖으로 튀어나온 손잡이.
 */
function helmModel(): ModelBox[] {
  const boxes: ModelBox[] = [];
  boxes.push(box(3, 0, 5, 13, 2, 13, DARK, 'wood')); // 받침판
  boxes.push(box(6.5, 2, 7.5, 9.5, 8.6, 11.5, DARK, 'grain')); // 기둥
  const c = 1.4; // 바퀴 격자 크기
  const cx = 8, cy = 9.6;
  const z0 = 9.2, z1 = 10.8; // 바퀴 두께 (남쪽 면 쪽이 조타수를 향한다)
  const cell = (i: number, j: number, hex: number, half = c / 2, zz0 = z0, zz1 = z1, pattern: Pattern = 'grain') =>
    boxes.push(box(cx + c * i - half, cy + c * j - half, zz0, cx + c * i + half, cy + c * j + half, zz1, hex, pattern));
  for (let i = -3; i <= 3; i++) {
    for (let j = -3; j <= 3; j++) {
      const d = Math.hypot(i, j);
      if (d >= 2.4 && d <= 3.3) cell(i, j, WOOD); // 테두리
      else if (d > 0 && d < 2.4 && (i === 0 || j === 0 || Math.abs(i) === Math.abs(j))) cell(i, j, WOOD, c * 0.4); // 살대
    }
  }
  cell(0, 0, BRASS, 1.1, 8.4, 11.6, 'metal'); // 중심축
  for (const [i, j] of [[4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, 3], [3, -3], [-3, -3]]) cell(i, j, PEG, 0.5, 9.4, 10.6, 'plain'); // 손잡이
  return boxes;
}

/** 대포: 검은 포신과 나무 바퀴·받침 (방향 없음 — 쏘는 사람이 보는 쪽으로 나간다) */
function cannonModel(): ModelBox[] {
  const IRON = 0x2a2d33, IRON2 = 0x3b3f47;
  return [
    box(3, 0, 3, 13, 2.5, 14, 0x5a3b1f, 'wood'), // 받침 수레
    box(2, 0, 4, 3.4, 4.2, 8, 0x3d2813, 'wood'), box(12.6, 0, 4, 14, 4.2, 8, 0x3d2813, 'wood'), // 바퀴
    box(5, 3.2, 1.5, 11, 9, 14.5, IRON, 'metal'), // 포신
    box(5.6, 9, 3, 10.4, 10, 12, IRON2, 'metal'), // 포신 윗면 띠
    box(6.4, 4.2, 0.4, 9.6, 7.8, 1.5, IRON2), // 포구
    box(6.8, 9, 12.5, 9.2, 10.4, 14.5, IRON2), // 포미 고리
  ];
}

/** 바닥에 놓인 부싯돌: 작고 검은 세로로 긴 돌(4 x 6 x 2)과 잔 조각 */
function flintModel(): ModelBox[] {
  return [
    box(6, 0, 7, 10, 6, 9, 0x1e1e22),
    box(7, 0, 6.2, 9, 3, 7, 0x2c2c32),
    box(10, 0, 7.4, 11.2, 1.6, 8.6, 0x26262b),
  ];
}

/** 풀(키 큰 풀)과 쐐기풀: 가는 줄기 여러 개. 높이와 위치가 조금씩 다르다 */
function bladesModel(hexes: number[], tall: number, flowers = false, stacks = false): ModelBox[] {
  const spots: [number, number, number][] = [[3, 4, 1], [6, 11, 0.8], [9, 3, 1], [11, 9, 0.9], [5, 7, 0.7], [12, 12, 0.85], [8, 8, 1]];
  const boxes = spots.map(([x, z, k], i) => box(x, 0, z, x + 1.2, tall * k, z + 1.2, hexes[i % hexes.length]));
  // 겹쳐 자라면(위 칸에 같은 풀) 줄기가 칸 꼭대기까지 이어진다
  if (stacks) spots.forEach(([x, z, k], i) => boxes.push({ ...box(x, tall * k, z, x + 1.2, 16, z + 1.2, hexes[i % hexes.length]), stack: true }));
  if (flowers) boxes.push(box(8, tall * 0.8, 8, 9.4, tall * 0.8 + 1.4, 9.4, 0x9a4fc4));
  return boxes;
}

/** 묘목: 가는 줄기 하나에 작은 잎 덩이 몇 개 */
function saplingModel(leaf: number, stem: number): ModelBox[] {
  return [
    box(7.4, 0, 7.4, 8.6, 6, 8.6, stem),
    box(5.5, 5, 6, 10.5, 8, 10, leaf),
    box(6.5, 8, 6.5, 9.5, 10.5, 9.5, leaf),
    box(4.5, 3.5, 7, 6.5, 5.5, 9, leaf),
    box(9.5, 3.5, 7, 11.5, 5.5, 9, leaf),
  ];
}

/** 대나무: 굵기 3/16 칸(약 20cm 안쪽)의 가는 초록 줄기에 마디 띠. 칸 한가운데 서 있다 */
function bambooModel(): ModelBox[] {
  const boxes: ModelBox[] = [box(6.5, 0, 6.5, 9.5, 16, 9.5, 0x7fae3c, 'grain')];
  for (const y of [3, 7.5, 12]) boxes.push(box(6.1, y, 6.1, 9.9, y + 0.8, 9.9, 0x5a8a2a)); // 마디
  boxes.push(box(8.3, 12.8, 9.5, 8.9, 15.4, 11.5, 0x8fbd4a)); // 곁가지 잎 한 쪽
  return boxes;
}

/** 나무 물통: 둥글게 깎은 통(12 x 14 x 12)에 쇠테 두 줄과 열린 윗면의 물 */
function barrelModel(): ModelBox[] {
  return [
    box(3, 0, 3, 13, 14, 13, 0x8a6035, 'grain'),
    box(2.4, 0, 4, 13.6, 14, 12, 0x8a6035, 'grain'),
    box(4, 0, 2.4, 12, 14, 13.6, 0x8a6035, 'grain'),
    box(2.2, 3, 3.5, 13.8, 4, 12.5, 0x4a4a50, 'metal'), box(3.5, 3, 2.2, 12.5, 4, 13.8, 0x4a4a50, 'metal'),
    box(2.2, 10, 3.5, 13.8, 11, 12.5, 0x4a4a50, 'metal'), box(3.5, 10, 2.2, 12.5, 11, 13.8, 0x4a4a50, 'metal'),
  ];
}

/** 빗물받이: 넓고 얕은 나무 쟁반(14 x 6 x 14) — 위로 열려 비를 받는다 */
function catcherModel(): ModelBox[] {
  return [
    box(1, 0, 1, 15, 1.5, 15, 0x7a5a38, 'wood'),
    box(1, 1.5, 1, 15, 6, 2.5, 0x9a7448, 'wood'), box(1, 1.5, 13.5, 15, 6, 15, 0x9a7448, 'wood'),
    box(1, 1.5, 2.5, 2.5, 6, 13.5, 0x9a7448, 'wood'), box(13.5, 1.5, 2.5, 15, 6, 13.5, 0x9a7448, 'wood'),
  ];
}

/** 증류기: 토기 솥(12 x 9 x 12)과 위로 솟은 굴뚝, 옆으로 나온 물 받는 주둥이 */
function distillerModel(): ModelBox[] {
  return [
    box(2, 0, 2, 14, 2, 14, 0x5b4a44), // 아궁이 받침
    box(3, 2, 3, 13, 10, 13, 0xa0522d), // 솥
    box(5, 10, 5, 11, 12, 11, 0x8a4524), // 뚜껑
    box(7, 12, 7, 9, 15, 9, 0x6a4a3a), // 굴뚝
    box(13, 5, 7, 15.5, 6.5, 9, 0x8a4524), // 주둥이
  ];
}

/** 상자: 나무 상자(위가 열림). 바닥판이 칸 맨 아래까지 닿는다. 바퀴가 달리면 바퀴가 땅에서 띄워 준다 */
function cartBoxModel(color: number): ModelBox[] {
  const W = color, D = shade(color, 0.76);
  const wall = (x0: number, z0: number, x1: number, z1: number, join: number): ModelBox => ({ ...box(x0, 4, z0, x1, 16, z1, W, 'wood'), join });
  return [
    box(0, 0, 0, 16, 4, 16, D, 'wood', { top: shade(D, 0.9) }), // 바닥판 (칸 맨 아래까지). 칸 크기는 기본 블록과 같고 위만 뚫려 있다
    box(0, 4, 0, 2, 16, 2, W, 'grain'), box(14, 4, 0, 16, 16, 2, W, 'grain'), box(0, 4, 14, 2, 16, 16, W, 'grain'), box(14, 4, 14, 16, 16, 16, W, 'grain'), // 네 모서리 기둥
    wall(14, 2, 16, 14, 0), wall(0, 2, 2, 14, 1), wall(2, 14, 14, 16, 4), wall(2, 0, 14, 2, 5), // 벽: +x, -x, +z, -z
  ];
}

/**
 * 바퀴(북향): 얇은 둥근 바퀴가 칸의 남쪽 끝에 붙어 있다(축이 z, 바깥이 북쪽). 다른 방향은 돌려서 만든다.
 * 크기(반지름 R, 차축 높이 a)는 woods.ts WHEEL_SPEC. 칸 밖으로 튀어나올 수 있다 (칸 아래로 R - a 만큼, 큰 바퀴는 위로도).
 */
function cartWheelModel(color: number, size: number): ModelBox[] {
  const rim = shade(color, 0.56), hub = shade(color, 1.15);
  const R = WHEEL_SPEC[size].R * 16, cy = WHEEL_SPEC[size].a * 16, cx = 8;
  const z0 = 13, z1 = 16; // 붙는 쪽(남) 끝
  const out: ModelBox[] = [];
  const t = Math.max(1.1, R * 0.16); // 테두리 두께
  const n = Math.max(10, Math.round((2 * Math.PI * (R - t)) / (t * 1.8)));
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const px = cx + Math.cos(a) * (R - t), py = cy + Math.sin(a) * (R - t);
    out.push(box(px - t, py - t, z0, px + t, py + t, z1, rim, 'grain')); // 테두리
  }
  out.push(box(cx - 1.2, cy - 1.2, z0 - 1, cx + 1.2, cy + 1.2, z1, hub, 'metal')); // 축
  const L = R - t * 1.6;
  out.push(box(cx - L, cy - 0.6, z0 + 0.5, cx + L, cy + 0.6, z1 - 0.5, hub, 'grain')); // 살대
  out.push(box(cx - 0.6, cy - L, z0 + 0.5, cx + 0.6, cy + L, z1 - 0.5, hub, 'grain'));
  return out;
}

/** 경사 블록(북향): 북쪽(-z)으로 갈수록 높아지는 쐐기. 계단 8단으로 그린다 (충돌은 매끈한 쐐기 BLOCK_HULL) */
function rampModel(color: number): ModelBox[] {
  const out: ModelBox[] = [];
  for (let i = 0; i < 8; i++) out.push(box(0, 0, 14 - 2 * i, 16, 2 * (i + 1), 16 - 2 * i, i % 2 ? shade(color, 0.93) : color, 'wood'));
  return out;
}

/** 수레 손잡이(북향): 칸의 남쪽 끝(수레 벽)에 붙은 두 팔이 북쪽으로 뻗고, 끝에 가로로 쥐는 막대가 있다 */
function cartHandleModel(color: number): ModelBox[] {
  const W = shade(color, 0.85), D = shade(color, 0.7);
  return [
    box(2, 8.5, 5, 4, 10.5, 16, W, 'grain'), box(12, 8.5, 5, 14, 10.5, 16, W, 'grain'), // 벽에서 나온 두 팔
    box(2, 8, 3.5, 14, 11, 5.5, D, 'grain'), // 쥐는 막대
  ];
}

/** 모양이 작은 블록의 충돌 상자 (1/16 칸 단위). 여기 없는 모델 블록은 칸 전체로 충돌한다 */
export const BLOCK_COLLIDER: ([number, number, number, number, number, number][] | undefined)[] = new Array(256).fill(undefined);
BLOCK_COLLIDER[Block.Bamboo] = [[6.1, 0, 6.1, 9.9, 16, 9.9]];
BLOCK_COLLIDER[Block.WaterBarrel] = [[2.2, 0, 2.2, 13.8, 14, 13.8]];
BLOCK_COLLIDER[Block.RainCatcher] = [[1, 0, 1, 15, 6, 15]];
BLOCK_COLLIDER[Block.Distiller] = [[2, 0, 2, 15.5, 15, 14]];

/** 이어 붙으면 벽이 트이는 블록 (수레 상자) */
export const BLOCK_JOIN = new Uint8Array(256);
for (let w = 0; w < WOODS.length; w++) BLOCK_JOIN[cartBlockId(w, 0)] = 1;

/**
 * 블록 id → 충돌용 볼록 모양의 꼭짓점들 (칸 단위 0~1, [x,y,z] 삼중쌍). 있으면 직육면체 대신 이 모양으로 충돌한다 (경사 블록).
 * 같은 칸의 BLOCK_SOLID 는 1 이라 칸 전체로 보는 곳(조준, 설치 판정)은 그대로다.
 */
export const BLOCK_HULL: (number[] | undefined)[] = new Array(256).fill(undefined);
/** 경사(북향): 남쪽 끝은 높이 0, 북쪽(-z) 끝은 높이 1 */
const RAMP_HULL_N = [0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0];
/** 위에서 보아 시계 방향 90° × turns (모델 회전과 같은 규칙: (x, z) → (1 - z, x)) */
function rotateHull(pts: number[], turns: number): number[] {
  let p = pts.slice();
  for (let t = 0; t < ((turns % 4) + 4) % 4; t++) {
    const q: number[] = [];
    for (let i = 0; i < p.length; i += 3) q.push(1 - p[i + 2], p[i + 1], p[i]);
    p = q;
  }
  return p;
}

/** 블록 id → 모델 (없으면 일반 정육면체) */
export const BLOCK_MODEL: (ModelBox[] | undefined)[] = new Array(256).fill(undefined);
BLOCK_MODEL[Block.Cannon] = cannonModel();
BLOCK_MODEL[Block.FlintStone] = flintModel();
BLOCK_MODEL[Block.Bamboo] = bambooModel();
BLOCK_MODEL[Block.WaterBarrel] = barrelModel();
BLOCK_MODEL[Block.RainCatcher] = catcherModel();
BLOCK_MODEL[Block.Distiller] = distillerModel();
WOODS.forEach((wd, w) => {
  BLOCK_MODEL[cartBlockId(w, 0)] = cartBoxModel(wd.color);
  for (const size of [0, 1, 2]) {
    const wheelN = cartWheelModel(wd.color, size);
    for (let f = 0; f < 4; f++) BLOCK_MODEL[wheelBlockId(w, f, size)] = rotateModel(wheelN, f);
  }
  const rampN = rampModel(wd.color);
  for (let f = 0; f < 4; f++) {
    BLOCK_MODEL[rampBlockId(w, f)] = rotateModel(rampN, f);
    BLOCK_HULL[rampBlockId(w, f)] = rotateHull(RAMP_HULL_N, f);
  }
  const handleN = cartHandleModel(wd.color);
  for (let f = 0; f < 4; f++) BLOCK_MODEL[handleBlockId(w, f)] = rotateModel(handleN, f);
});
BLOCK_MODEL[Block.TallGrass] = bladesModel([0x6dbb3a, 0x5aa52e, 0x7bc84a], 9, false, true);
BLOCK_MODEL[Block.PalmSapling] = saplingModel(0x4a9a34, 0x7a5a3a);
BLOCK_MODEL[Block.PineSapling] = saplingModel(0x2f6b3a, 0x5a4026);
BLOCK_MODEL[Block.OakSapling] = saplingModel(0x6a8f2a, 0x4f3b22);
BLOCK_MODEL[Block.Nettle] = bladesModel([0x3f7a3a, 0x2f6a30, 0x4f8a42], 11, true);
const HELM_N = helmModel();
VARIANTS[Block.Helm]!.forEach((id, f) => (BLOCK_MODEL[id] = rotateModel(HELM_N, f)));

/** 이웃의 면을 가리고 AO 를 만드는 '꽉 찬 불투명 정육면체'인가 (충돌용 BLOCK_SOLID 와 다르다) */
export const BLOCK_FULL = new Uint8Array(256);
for (let i = 0; i < 256; i++) BLOCK_FULL[i] = BLOCK_SOLID[i] && !BLOCK_MODEL[i] ? 1 : 0;
