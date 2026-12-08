/**
 * 블록 id → 면마다 쓰는 16x16 타일 (world/tiles.ts). 면 번호는 메셔와 같다: 0 +x, 1 -x, 2 +y(위), 3 -y(아래), 4 +z, 5 -z.
 * 변형이 있는 타일(풀, 흙, 돌, 모래, 자갈)은 같은 이름으로 이어 놓은 n 개 중 칸 좌표 해시로 하나를 골라 반복 무늬가 티 나지 않게 한다.
 * 매핑이 없는 블록은 BLOCK_INFO 의 색으로 만든 무늬 타일을 쓴다.
 */
import { BLOCK_INFO, Block } from './blocks';
import {
  T_ANCHOR, T_BASALT, T_BRICK, T_CHEST_SIDE, T_CHEST_TOP, T_CLOTH, T_COPPER, T_CORE, T_CORAL, T_DIRT, T_FORGE_SIDE, T_FORGE_TOP, T_GRASS_SIDE, T_GRASS_TOP,
  T_GRAVEL, T_IRON, T_KEEL, T_LAMP, T_OBSIDIAN, T_PYRITE, T_RUDDER, T_SAND, T_SPICE, T_STONE, T_STOVE_SIDE, T_STOVE_TOP, T_SULFUR,
  leavesTile, logSideTile, logTopTile, patternTile, plankTile, tileId,
} from './tiles';

/** 면마다 첫 타일 id (블록 * 6 + 면) */
export const FACE_TILE = new Int16Array(256 * 6).fill(-1);
/** 그 블록 타일의 변형 개수 (1 이면 변형 없음) */
export const FACE_VARIANTS = new Uint8Array(256).fill(1);

function set(id: number, faces: { top?: number; bottom?: number; side?: number; all?: number }, variants = 1): void {
  const top = faces.top ?? faces.all!, bottom = faces.bottom ?? faces.all!, side = faces.side ?? faces.all!;
  const f = [side, side, top, bottom, side, side];
  for (let i = 0; i < 6; i++) FACE_TILE[id * 6 + i] = f[i];
  FACE_VARIANTS[id] = variants;
}

set(Block.Grass, { top: T_GRASS_TOP, side: T_GRASS_SIDE, bottom: T_DIRT }, 3);
set(Block.Dirt, { all: T_DIRT }, 3);
set(Block.Stone, { all: T_STONE }, 3);
set(Block.Sand, { all: T_SAND }, 3);
set(Block.Gravel, { all: T_GRAVEL }, 3);

const planks: [number, number, string][] = [
  [Block.Planks, 0xb8854a, 'palm'],
  [Block.PinePlanks, 0xd2a86a, 'pine'],
  [Block.OakPlanks, 0x9a6b3a, 'oak'],
  [Block.BambooPlanks, 0xd8c47a, 'bamboo'],
];
for (const [id, color, key] of planks) set(id, { all: plankTile(`planks_${key}`, color) });

const logs: [number, number, number, string][] = [
  [Block.Log, 0x6b4a2a, 0xb89a62, 'palm'],
  [Block.PineLog, 0x5a4026, 0xc8a878, 'pine'],
  [Block.OakLog, 0x4f3b22, 0xa88a58, 'oak'],
];
for (const [id, bark, wood, key] of logs) set(id, { side: logSideTile(`log_${key}`, bark), top: logTopTile(`log_top_${key}`, bark, wood), bottom: tileId(`log_top_${key}`) });

set(Block.Leaves, { all: leavesTile('leaves_palm', [0x2f6a22, 0x3f8a2e, 0x4a9a34, 0x56a83c]) });
set(Block.PineLeaves, { all: leavesTile('leaves_pine', [0x234f2c, 0x2f6b3a, 0x377a44, 0x41884e]) });
set(Block.OakLeaves, { all: leavesTile('leaves_oak', [0x55782a, 0x6a8f2a, 0x7aa234, 0x88b03c]) });

set(Block.Sail, { all: T_CLOTH });
set(Block.Lamp, { all: T_LAMP });
set(Block.Rudder, { all: T_RUDDER });
set(Block.Keel, { all: T_KEEL });
set(Block.Anchor, { all: T_ANCHOR });
set(Block.Stove, { side: T_STOVE_SIDE, top: T_STOVE_TOP, bottom: tileId('stove_brick') });
set(Block.Forge, { side: T_FORGE_SIDE, top: T_FORGE_TOP, bottom: tileId('forge_brick') });
set(Block.DungeonCore, { all: T_CORE });
set(Block.CopperOre, { all: T_COPPER });
set(Block.IronOre, { all: T_IRON });
set(Block.Pyrite, { all: T_PYRITE });
set(Block.Sulfur, { all: T_SULFUR });
set(Block.Obsidian, { all: T_OBSIDIAN });
set(Block.Basalt, { all: T_BASALT }, 2);
set(Block.Coral, { all: T_CORAL });
set(Block.SpiceBush, { all: T_SPICE });
set(Block.TreasureChest, { side: T_CHEST_SIDE, top: T_CHEST_TOP, bottom: T_CHEST_TOP });
void T_BRICK;

// 나머지는 블록 색으로 만든 무늬 타일
for (let id = 1; id < BLOCK_INFO.length; id++) {
  if (FACE_TILE[id * 6] >= 0 || !BLOCK_INFO[id]) continue;
  set(id, { all: patternTile(id === Block.Water ? 'plain' : 'wood', BLOCK_INFO[id].hex) });
}

/** 블록 id 와 칸 좌표, 면으로 그릴 타일 id */
export function faceTile(id: number, f: number, wx: number, wy: number, wz: number): number {
  const base = FACE_TILE[id * 6 + f];
  const n = FACE_VARIANTS[id];
  if (n <= 1) return base;
  let h = Math.imul(wx, 374761393) ^ Math.imul(wy, 668265263) ^ Math.imul(wz, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return base + (((h ^ (h >>> 16)) >>> 0) % n);
}
