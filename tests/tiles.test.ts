import { describe, expect, it } from 'vitest';
import { BLOCK_INFO, Block } from '../src/shared/world/blocks';
import { BLOCK_MODEL } from '../src/shared/world/blockmodels';
import { FACE_TILE, FACE_VARIANTS, faceTile } from '../src/shared/world/blockTiles';
import { meshChunk } from '../src/shared/world/mesher';
import { World } from '../src/shared/world/world';
import { ATLAS_COLS, ATLAS_ROWS, MAX_TILES, TILE, TILES } from '../src/shared/world/tiles';

describe('16x16 타일', () => {
  it('타일은 모두 16x16 이고 아틀라스에 들어간다', () => {
    expect(TILES.length).toBeLessThanOrEqual(MAX_TILES);
    expect(MAX_TILES).toBe(ATLAS_COLS * ATLAS_ROWS);
    for (const t of TILES) expect(t.data.length, t.name).toBe(TILE * TILE * 4);
  });

  it('모든 블록(공기, 물 제외)의 여섯 면에 타일이 있다', () => {
    for (let id = 1; id < BLOCK_INFO.length; id++) {
      if (!BLOCK_INFO[id] || id === Block.Water) continue;
      for (let f = 0; f < 6; f++) {
        const t = FACE_TILE[id * 6 + f];
        expect(t, `${BLOCK_INFO[id].name} 면 ${f}`).toBeGreaterThanOrEqual(0);
        expect(t + FACE_VARIANTS[id] - 1).toBeLessThan(TILES.length);
      }
    }
  });

  it('모델 블록 상자의 면마다 타일이 있다', () => {
    for (let id = 0; id < 256; id++) for (const b of BLOCK_MODEL[id] ?? []) for (let f = 0; f < 6; f++) expect(b.tiles[f]).toBeLessThan(TILES.length);
  });

  it('변형 타일은 칸 좌표로 정해지고 범위 안이다', () => {
    const seen = new Set<number>();
    for (let x = 0; x < 40; x++) seen.add(faceTile(Block.Stone, 2, x, 3, x * 7));
    expect(seen.size).toBe(3);
    expect(faceTile(Block.Stone, 2, 5, 5, 5)).toBe(faceTile(Block.Stone, 2, 5, 5, 5));
  });

  it('풀 블록은 위, 옆, 아래 타일이 다르다', () => {
    const top = FACE_TILE[Block.Grass * 6 + 2], side = FACE_TILE[Block.Grass * 6], bottom = FACE_TILE[Block.Grass * 6 + 3];
    expect(new Set([top, side, bottom]).size).toBe(3);
  });

  it('메시는 정점마다 아틀라스 좌표를 가진다 (0~1)', () => {
    const w = new World({ createOnSet: true, missing: 0, bounded: false });
    w.setBlock(2, 2, 2, Block.Grass);
    w.setBlock(3, 2, 2, Block.Planks);
    const c = w.chunks.values().next().value!;
    const m = meshChunk(w, c).solid!;
    expect(m.uvs!.length).toBe((m.positions.length / 3) * 2);
    for (const v of m.uvs!) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(1);
  });
});
