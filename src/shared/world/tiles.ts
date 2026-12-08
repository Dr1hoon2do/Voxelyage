/**
 * 16x16 도트 타일. 블록 면, 모델 블록 상자 면, 아이템 아이콘(블록)이 모두 여기서 그림을 가져간다.
 * 타일은 코드로 그린다 (시드 해시로 점을 찍는 규칙): 이미지 파일 없이 결정적이고, 색 한 줄만 바꿔도 전체가 따라 바뀐다.
 * 클라이언트가 실행할 때 한 장의 아틀라스로 합친다 (client/render/atlas.ts). 이 파일은 Three.js 와 무관하다.
 *
 * 좌표: (x, y) = 타일 왼쪽 위가 (0, 0). 블록의 위쪽이 y 0 이다.
 */
import { hash2 } from '../core/noise';

export const TILE = 16;

export interface Tile {
  name: string;
  /** RGBA, TILE x TILE, 왼쪽 위부터 */
  data: Uint8ClampedArray;
}

export const TILES: Tile[] = [];
const INDEX = new Map<string, number>();

/** 한 점의 색 (0xRRGGBB). 투명하면 -1 */
type Paint = (x: number, y: number) => number;

/** 아틀라스: 한 줄에 타일 16개, 16줄 (256x256 픽셀) */
export const ATLAS_COLS = 16;
export const ATLAS_ROWS = 16;
export const MAX_TILES = ATLAS_COLS * ATLAS_ROWS;

export function defineTile(name: string, paint: Paint): number {
  const have = INDEX.get(name);
  if (have !== undefined) return have;
  if (TILES.length >= MAX_TILES) throw new Error(`타일이 ${MAX_TILES}개를 넘었습니다 (${name})`);
  const data = new Uint8ClampedArray(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) {
      const c = paint(x, y);
      const i = (y * TILE + x) * 4;
      if (c < 0) continue;
      data[i] = (c >> 16) & 255;
      data[i + 1] = (c >> 8) & 255;
      data[i + 2] = c & 255;
      data[i + 3] = 255;
    }
  INDEX.set(name, TILES.length);
  TILES.push({ name, data });
  return TILES.length - 1;
}

export const tileId = (name: string): number => {
  const i = INDEX.get(name);
  if (i === undefined) throw new Error(`없는 타일 ${name}`);
  return i;
};

/* ---------------- 색 도구 ---------------- */
export const mixHex = (a: number, b: number, t: number): number => {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (g << 8) | bl;
};
export const shadeHex = (c: number, k: number): number => {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
};
const rnd = (x: number, y: number, s: number): number => hash2(x, y, s);
const pick = (cols: number[], r: number): number => cols[Math.min(cols.length - 1, Math.floor(r * cols.length))];
/** 가장자리에서 타일이 이어지게 좌표를 감싼다 */
const wrap = (v: number): number => ((v % TILE) + TILE) % TILE;

/* ---------------- 바탕 질감 (여러 블록이 쓴다) ---------------- */
const DIRT = [0x8b5a2b, 0x7e5026, 0x976332, 0x6f4622];
const dirtAt = (x: number, y: number, s: number): number => {
  const r = rnd(x, y, s);
  if (r > 0.93) return 0x8d7a66; // 잔돌
  if (r > 0.86) return 0x5e3b1c;
  return pick(DIRT, rnd(x >> 1, y, s + 7) * 0.6 + r * 0.4);
};
const STONE = [0x7d7d80, 0x747478, 0x86868a, 0x6a6a6e];
const stoneAt = (x: number, y: number, s: number): number => {
  // 얼룩덜룩한 바탕 + 어두운 금(고정 방향 짧은 선)
  const r = rnd(x >> 1, y >> 1, s) * 0.55 + rnd(x, y, s + 3) * 0.45;
  let c = pick(STONE, r);
  for (let k = 0; k < 3; k++) {
    const sx = Math.floor(rnd(k, 0, s + 11) * 12) + 2, sy = Math.floor(rnd(k, 1, s + 11) * 12) + 2, len = 3 + Math.floor(rnd(k, 2, s + 11) * 3);
    for (let i = 0; i < len; i++) if (wrap(sx + i) === x && wrap(sy + (i >> 1)) === y) c = 0x5a5a5e;
  }
  return c;
};

/** 변형 n 개를 이어서 정의한다. 첫 id 를 돌려준다 */
function variants(name: string, n: number, paint: (s: number) => Paint): number {
  let first = -1;
  for (let v = 0; v < n; v++) {
    const id = defineTile(`${name}_${v}`, paint(v * 31 + 5));
    if (first < 0) first = id;
  }
  return first;
}

/* ---------------- 기본 지형 ---------------- */
export const T_WHITE = defineTile('white', () => 0xffffff);
export const T_GRASS_TOP = variants('grass_top', 3, (s) => (x, y) => {
  const r = rnd(x, y, s);
  const GR = [0x4f9a2c, 0x5aa832, 0x458a26, 0x62b236];
  if (r > 0.94) return 0x3a7a1e;
  if (r > 0.9) return 0x78c648;
  return pick(GR, rnd(x >> 1, y >> 1, s + 2) * 0.5 + r * 0.5);
});
export const T_GRASS_SIDE = variants('grass_side', 3, (s) => (x, y) => {
  const depth = 3 + Math.floor(rnd(x, 0, s + 9) * 3);
  if (y < depth - 1) return rnd(x, y, s) > 0.5 ? 0x5aa832 : 0x4f9a2c;
  if (y === depth - 1) return rnd(x, y, s) > 0.5 ? 0x458a26 : 0x3d7c22;
  return dirtAt(x, y, s);
});
export const T_DIRT = variants('dirt', 3, (s) => (x, y) => dirtAt(x, y, s));
export const T_STONE = variants('stone', 3, (s) => (x, y) => stoneAt(x, y, s));
export const T_SAND = variants('sand', 3, (s) => (x, y) => {
  const r = rnd(x, y, s);
  if (r > 0.95) return 0xb8a560;
  if (r > 0.9) return 0xf2e6a8;
  return pick([0xe0d08a, 0xd8c882, 0xe8d994], rnd(x >> 1, y, s + 4));
});
export const T_GRAVEL = variants('gravel', 3, (s) => (x, y) => {
  // 4x4 쯤 되는 자갈 알갱이: 알갱이마다 색이 다르고 경계가 어둡다
  const cx = Math.floor((x + Math.floor(rnd(y >> 2, 0, s) * 3)) / 4), cy = Math.floor(y / 4);
  const col = pick([0x8c8c8e, 0x7a7a7e, 0x9c9ca0, 0x6e6e72, 0x948c84], rnd(cx, cy, s + 1));
  const edge = (x + Math.floor(rnd(y >> 2, 0, s) * 3)) % 4 === 3 || y % 4 === 3;
  return edge ? shadeHex(col, 0.72) : rnd(x, y, s + 2) > 0.9 ? shadeHex(col, 1.12) : col;
});

/* ---------------- 목재 ---------------- */
export function plankTile(name: string, color: number): number {
  return defineTile(name, (x, y) => {
    const row = y >> 2;
    const seamX = (row * 7 + 3) % 16;
    if (y % 4 === 3) return shadeHex(color, 0.7); // 판 사이 줄
    if (x === seamX) return shadeHex(color, 0.78); // 같은 줄 안의 이음매
    const r = rnd(x, y, row * 13 + 1);
    if (r > 0.9) return shadeHex(color, 0.88); // 나뭇결
    if (r < 0.08) return shadeHex(color, 1.12);
    return (x + row * 5) % 8 < 4 ? color : shadeHex(color, 0.95);
  });
}
export function logSideTile(name: string, color: number): number {
  return defineTile(name, (x, y) => {
    const col = (x * 5 + Math.floor(rnd(x, 0, 3) * 4)) % 5;
    const streak = rnd(x, y >> 2, 17);
    let c = col === 0 ? shadeHex(color, 0.78) : streak > 0.6 ? shadeHex(color, 1.1) : color;
    if (rnd(x, y, 9) > 0.93) c = shadeHex(color, 0.65); // 옹이 점
    return c;
  });
}
export function logTopTile(name: string, bark: number, wood: number): number {
  return defineTile(name, (x, y) => {
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d > 7.1) return bark;
    if (d > 6.2) return shadeHex(bark, 0.8);
    const ring = Math.floor(d * 1.15);
    return ring % 2 ? shadeHex(wood, 0.86) : rnd(x, y, 5) > 0.88 ? shadeHex(wood, 1.08) : wood;
  });
}
export function leavesTile(name: string, tones: number[]): number {
  return defineTile(name, (x, y) => {
    const r = rnd(x, y, 41);
    if (r > 0.9) return shadeHex(tones[0], 0.55); // 잎 사이 틈
    return pick(tones, rnd(x >> 1, y >> 1, 43) * 0.55 + r * 0.45);
  });
}

/* ---------------- 광석과 특산 ---------------- */
function oreTile(name: string, baseSeed: number, blob: number[], n: number, size = 2): number {
  return defineTile(name, (x, y) => {
    for (let k = 0; k < n; k++) {
      const bx = Math.floor(rnd(k, 0, baseSeed) * (TILE - size)), by = Math.floor(rnd(k, 1, baseSeed) * (TILE - size));
      const dx = x - bx, dy = y - by;
      if (dx >= 0 && dx < size + (k % 2) && dy >= 0 && dy < size) return rnd(x, y, baseSeed + k) > 0.55 ? blob[1] : dx + dy < 1 ? blob[2] : blob[0];
    }
    return stoneAt(x, y, baseSeed);
  });
}
export const T_COPPER = oreTile('copper_ore', 71, [0xb87333, 0xd8905a, 0x8a4f22], 6);
export const T_IRON = oreTile('iron_ore', 73, [0xb9967a, 0xd8b898, 0x8a6a50], 6);
export const T_PYRITE = oreTile('pyrite', 75, [0xc8a94a, 0xf0d86a, 0x8a7424], 5);
export const T_SULFUR = defineTile('sulfur', (x, y) => {
  const r = rnd(x, y, 77);
  const shard = (x + y * 2) % 5 === 0 && r > 0.3;
  if (shard) return 0xf4ec82;
  if (r > 0.88) return 0xa89820;
  return pick([0xd8c83a, 0xcdbc32, 0xe0d044], rnd(x >> 1, y >> 1, 78));
});
export const T_OBSIDIAN = defineTile('obsidian', (x, y) => {
  if ((x + y) % 7 === 0 && rnd(x, y, 81) > 0.35) return 0x5a4c92; // 번쩍이는 결
  const r = rnd(x, y, 80);
  return r > 0.8 ? 0x14121e : r > 0.4 ? 0x1c1a28 : 0x242034;
});
export const T_BASALT = variants('basalt', 2, (s) => (x, y) => {
  const r = rnd(x, y, s);
  if (r > 0.94) return 0x56565e;
  return pick([0x3a3a42, 0x32323a, 0x42424a, 0x2c2c34], rnd(x >> 1, y >> 1, s + 3) * 0.6 + r * 0.4);
});
export const T_CORAL = defineTile('coral', (x, y) => {
  const branch = Math.abs(((x * 3 + Math.floor(rnd(y >> 2, 0, 83) * 6)) % 7) - 3) < 2;
  const r = rnd(x, y, 85);
  if (!branch) return r > 0.5 ? 0xc4504a : 0xb04440;
  return r > 0.85 ? 0xffb4a4 : r > 0.4 ? 0xf4948c : 0xe8706a;
});
export const T_SPICE = defineTile('spice_bush', (x, y) => {
  const r = rnd(x, y, 87);
  if (r > 0.92) return 0xd8603a; // 열매
  if (r > 0.86) return 0xa83e22;
  return pick([0x3f7a2e, 0x346a26, 0x4a8a34, 0x2c5c20], rnd(x >> 1, y >> 1, 88) * 0.5 + r * 0.5);
});
export const T_BRICK = (name: string, brick: number, mortar: number): number =>
  defineTile(name, (x, y) => {
    const row = y >> 2;
    if (y % 4 === 3) return mortar;
    if ((x + (row % 2) * 4) % 8 === 7) return mortar;
    const r = rnd(x, y, row * 3 + 19);
    return r > 0.88 ? shadeHex(brick, 1.14) : r < 0.12 ? shadeHex(brick, 0.84) : brick;
  });

/* ---------------- 시설과 배 부품 ---------------- */
export const T_STOVE_SIDE = (() => {
  T_BRICK('stove_brick', 0x7a6a62, 0x3e3430);
  return defineTile('stove_side', (x, y) => {
    // 아궁이 입구: 아래쪽 가운데가 뚫려 있다
    if (x >= 5 && x <= 10 && y >= 8 && y <= 13) return y === 8 || x === 5 || x === 10 ? 0x2a2420 : rnd(x, y, 91) > 0.7 ? 0xd8782a : 0x120e0c;
    const t = TILES[tileId('stove_brick')];
    const i = (y * TILE + x) * 4;
    return (t.data[i] << 16) | (t.data[i + 1] << 8) | t.data[i + 2];
  });
})();
export const T_STOVE_TOP = defineTile('stove_top', (x, y) => {
  const d = Math.hypot(x - 7.5, y - 7.5);
  if (d < 3.2) return 0x1a1614;
  if (d < 4.6) return 0x4a4440;
  return rnd(x, y, 93) > 0.85 ? 0x6a5a54 : 0x5a4c46;
});
export const T_FORGE_SIDE = (() => {
  T_BRICK('forge_brick', 0x5e5450, 0x2c2624);
  return defineTile('forge_side', (x, y) => {
    if (x >= 4 && x <= 11 && y >= 6 && y <= 13) {
      if (y === 6 || x === 4 || x === 11) return 0x1e1a18;
      return rnd(x, y, 95) > 0.55 ? 0xf08a2a : 0xc4501a; // 불씨
    }
    const t = TILES[tileId('forge_brick')];
    const i = (y * TILE + x) * 4;
    return (t.data[i] << 16) | (t.data[i + 1] << 8) | t.data[i + 2];
  });
})();
export const T_FORGE_TOP = defineTile('forge_top', (x, y) => {
  if (x < 2 || x > 13 || y < 2 || y > 13) return 0x4a423e;
  if (x >= 6 && x <= 9 && y >= 6 && y <= 9) return 0x3a3a3e; // 모루 자리
  return rnd(x, y, 97) > 0.8 ? 0x2c2826 : 0x34302e;
});
export const T_CORE = defineTile('dungeon_core', (x, y) => {
  if (x < 2 || x > 13 || y < 2 || y > 13) return 0x2a2438;
  const d = Math.abs(x - 7.5) + Math.abs(y - 7.5);
  return d < 3 ? 0xe8c8ff : d < 6 ? 0xa060e8 : rnd(x, y, 131) > 0.8 ? 0x3a2f52 : 0x453a60; // 가운데로 갈수록 밝은 보랏빛
});
export const T_RUDDER = defineTile('rudder', (x, y) => {
  if (x % 4 === 3) return 0x3c2810;
  return rnd(x, y, 99) > 0.88 ? 0x5a3e22 : 0x6a4a2c;
});
export const T_KEEL = defineTile('keel', (x, y) => {
  if (y % 5 === 4) return 0x20160a;
  return rnd(x, y, 101) > 0.9 ? 0x4e3a24 : rnd(x >> 2, y, 103) > 0.6 ? 0x3b2a18 : 0x34240f;
});
export const T_ANCHOR = defineTile('anchor', (x, y) => {
  const rivet = (x % 8 === 2 || x % 8 === 5) && (y % 8 === 2 || y % 8 === 5);
  if (rivet) return 0x9aa6b0;
  if (x === 0 || y === 0 || x === 15 || y === 15) return 0x2e363e;
  return rnd(x, y, 105) > 0.85 ? 0x5a6670 : 0x4a5560;
});
export const T_LAMP = defineTile('lamp', (x, y) => {
  if (x === 0 || y === 0 || x === 15 || y === 15 || x === 7 || x === 8 || y === 7 || y === 8) return 0x8a6a2a; // 창살
  return rnd(x, y, 107) > 0.7 ? 0xfff2b0 : 0xffd36a;
});
export const T_CLOTH = defineTile('cloth', (x, y) => ((x + y) % 2 ? 0xece4cf : 0xe0d8c2));
export const T_CHEST_SIDE = defineTile('chest_side', (x, y) => {
  if (y === 5 || y === 6) return 0x3a2a14; // 뚜껑 이음
  if (x === 0 || x === 15) return 0xc8a840;
  if (y >= 5 && y <= 8 && x >= 7 && x <= 8) return 0xe8d070; // 자물쇠
  const row = y >> 2;
  return y % 4 === 3 ? 0x5a3a14 : rnd(x, y, row + 109) > 0.9 ? 0x9a6a2a : 0x8a5a1e;
});
export const T_CHEST_TOP = defineTile('chest_top', (x, y) => {
  if (x === 0 || x === 15 || y === 0 || y === 15) return 0xc8a840;
  return y % 4 === 3 ? 0x5a3a14 : 0x7a4e18;
});

/* ---------------- 모델 블록 상자용 무늬 타일 (색마다) ---------------- */
export type Pattern = 'plain' | 'wood' | 'metal' | 'grain';

/** 색과 무늬로 상자 면 타일을 만든다 (같은 색은 같은 타일). 블록 안 좌표에 맞춰 이어진다 */
export function patternTile(pattern: Pattern, hex: number): number {
  const name = `${pattern}:${hex.toString(16)}`;
  const have = INDEX.get(name);
  if (have !== undefined) return have;
  const dark = shadeHex(hex, 0.8), light = shadeHex(hex, 1.14);
  const s = hex & 0xffff;
  return defineTile(name, (x, y) => {
    const r = rnd(x, y, s);
    switch (pattern) {
      case 'wood':
        if (y % 4 === 3) return dark;
        return r > 0.92 ? dark : r < 0.08 ? light : hex;
      case 'grain':
        // 세로 결 (바퀴 살, 막대)
        if (x % 4 === 3) return dark;
        return r > 0.9 ? dark : r < 0.07 ? light : hex;
      case 'metal':
        if ((x % 8 === 3 || x % 8 === 4) && (y % 8 === 3 || y % 8 === 4)) return light; // 리벳
        return r > 0.85 ? dark : hex;
      default:
        return r > 0.9 ? dark : r < 0.1 ? light : hex;
    }
  });
}

/** 타일 한 점의 색 (아이콘 만들기에 쓴다). 투명하면 -1 */
export function tilePixel(id: number, x: number, y: number): number {
  const d = TILES[id].data;
  const i = (y * TILE + x) * 4;
  return d[i + 3] ? (d[i] << 16) | (d[i + 1] << 8) | d[i + 2] : -1;
}
