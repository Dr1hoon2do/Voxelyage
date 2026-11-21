import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/blocks';
import { SEA_LEVEL } from '../src/shared/constants';
import { meshChunk } from '../src/shared/mesher';
import { createPlayer, emptyInput, stepPlayer } from '../src/shared/player';
import { raycastVoxels } from '../src/shared/raycast';
import { findSpawn } from '../src/shared/terrain';
import { World } from '../src/shared/world';
import type { Chunk } from '../src/shared/chunk';

const emptyWorld = () => new World(1, () => {});

describe('World', () => {
  it('음수 좌표를 포함해 블록을 읽고 쓴다', () => {
    const w = emptyWorld();
    expect(w.setBlock(-1, 5, -17, Block.Stone)).toBe(true);
    expect(w.getBlock(-1, 5, -17)).toBe(Block.Stone);
    expect(w.getBlock(-2, 5, -17)).toBe(Block.Air);
    expect(w.peekChunk(-1, 0, -2)).toBeDefined();
    expect(w.setBlock(-1, 5, -17, Block.Stone)).toBe(false);
  });

  it('월드 높이 밖은 공기이며 쓰기는 무시된다', () => {
    const w = emptyWorld();
    expect(w.getBlock(0, -1, 0)).toBe(Block.Air);
    expect(w.getBlock(0, 9999, 0)).toBe(Block.Air);
    expect(w.setBlock(0, -1, 0, Block.Stone)).toBe(false);
  });

  it('청크 경계 편집은 대각선 이웃까지 dirty 처리한다', () => {
    const w = emptyWorld();
    for (const [x, z] of [[0, 0], [-1, 0], [0, -1], [-1, -1], [1, 0]]) w.getChunk(x, 0, z);
    const dirty: Chunk[] = [];
    w.onChunkDirty = (c) => dirty.push(c);
    w.setBlock(0, 5, 0, Block.Stone);
    const keys = dirty.map((c) => `${c.cx},${c.cy},${c.cz}`).sort();
    expect(keys).toEqual(['-1,0,-1', '-1,0,0', '0,0,-1', '0,0,0']);
  });
});

describe('raycastVoxels', () => {
  it('블록과 맞은 면의 법선을 돌려준다', () => {
    const w = emptyWorld();
    w.setBlock(5, 10, 5, Block.Stone);
    const hit = raycastVoxels((x, y, z) => w.isSolid(x, y, z), 0.5, 10.5, 5.5, 1, 0, 0, 10);
    expect(hit).toMatchObject({ x: 5, y: 10, z: 5, nx: -1, ny: 0, nz: 0 });
    expect(hit!.dist).toBeCloseTo(4.5, 5);
  });

  it('사거리 밖이면 null', () => {
    const w = emptyWorld();
    w.setBlock(50, 10, 5, Block.Stone);
    expect(raycastVoxels((x, y, z) => w.isSolid(x, y, z), 0.5, 10.5, 5.5, 1, 0, 0, 10)).toBeNull();
  });
});

describe('meshChunk', () => {
  it('단일 블록은 6면(정점 24, 인덱스 36)', () => {
    const w = emptyWorld();
    w.setBlock(4, 4, 4, Block.Stone);
    const m = meshChunk(w, w.getChunk(0, 0, 0)!);
    expect(m.positions.length / 3).toBe(24);
    expect(m.indices.length).toBe(36);
  });

  it('붙은 두 블록은 맞닿은 면이 사라진다(10면)', () => {
    const w = emptyWorld();
    w.setBlock(4, 4, 4, Block.Stone);
    w.setBlock(5, 4, 4, Block.Stone);
    const m = meshChunk(w, w.getChunk(0, 0, 0)!);
    expect(m.positions.length / 3).toBe(40);
  });

  it('청크 경계 너머 이웃 블록도 면 컬링에 반영된다', () => {
    const w = emptyWorld();
    w.setBlock(15, 4, 4, Block.Stone);
    w.setBlock(16, 4, 4, Block.Stone);
    expect(meshChunk(w, w.getChunk(0, 0, 0)!).positions.length / 3).toBe(20);
    expect(meshChunk(w, w.getChunk(1, 0, 0)!).positions.length / 3).toBe(20);
  });

  it('모든 삼각형이 바깥쪽을 향한다(와인딩)', () => {
    const w = emptyWorld();
    w.setBlock(8, 8, 8, Block.Stone);
    const m = meshChunk(w, w.getChunk(0, 0, 0)!);
    const c = [8.5, 8.5, 8.5];
    for (let t = 0; t < m.indices.length; t += 3) {
      const p = [0, 1, 2].map((k) => [0, 1, 2].map((j) => m.positions[m.indices[t + k] * 3 + j]));
      const e1 = p[1].map((v, j) => v - p[0][j]);
      const e2 = p[2].map((v, j) => v - p[0][j]);
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const toFace = p[0].map((v, j) => v - c[j]);
      expect(n[0] * toFace[0] + n[1] * toFace[1] + n[2] * toFace[2]).toBeGreaterThan(0);
    }
  });
});

describe('stepPlayer', () => {
  const floorWorld = () =>
    new World(1, (c) => {
      if (c.cy !== 0) return;
      for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = 0; y < 10; y++) c.set(x, y, z, Block.Stone);
    });

  it('바닥에 착지하고 뚫고 내려가지 않는다', () => {
    const w = floorWorld();
    const p = createPlayer(8.5, 20, 8.5);
    for (let i = 0; i < 180; i++) stepPlayer(w, p, emptyInput(), 1 / 60);
    expect(p.onGround).toBe(true);
    expect(p.y).toBeGreaterThanOrEqual(10);
    expect(p.y).toBeLessThan(10.01);
  });

  it('벽에 막힌다', () => {
    const w = floorWorld();
    for (let y = 10; y < 13; y++) w.setBlock(12, y, 8, Block.Stone);
    const p = createPlayer(8.5, 10.01, 8.5);
    const input = { ...emptyInput(), moveZ: 1, yaw: -Math.PI / 2 }; // 전방 = +x
    for (let i = 0; i < 180; i++) stepPlayer(w, p, input, 1 / 60);
    expect(p.x).toBeLessThan(12 - 0.3 + 1e-6);
    expect(p.x).toBeGreaterThan(11);
  });

  it('점프하면 약 1.3블록 올라간다', () => {
    const w = floorWorld();
    const p = createPlayer(8.5, 10.01, 8.5);
    stepPlayer(w, p, emptyInput(), 1 / 60); // 착지 상태 확정
    let max = p.y;
    for (let i = 0; i < 60; i++) {
      stepPlayer(w, p, { ...emptyInput(), jump: true }, 1 / 60);
      max = Math.max(max, p.y);
    }
    expect(max - 10).toBeGreaterThan(1.1);
    expect(max - 10).toBeLessThan(1.6);
  });
});

describe('terrain', () => {
  it('스폰 지점은 해수면보다 충분히 높은 섬 위다', () => {
    const w = new World(1337);
    const s = findSpawn(w.terrain);
    expect(s.y).toBeGreaterThan(SEA_LEVEL + 4);
    expect(w.isSolid(Math.floor(s.x), Math.floor(s.y) - 1, Math.floor(s.z))).toBe(true);
    expect(w.isSolid(Math.floor(s.x), Math.floor(s.y), Math.floor(s.z))).toBe(false);
  });

  it('같은 시드는 같은 지형, 다른 시드는 다른 지형', () => {
    const a = new World(5).terrain;
    const b = new World(5).terrain;
    const c = new World(6).terrain;
    let diff = 0;
    for (let i = 0; i < 50; i++) {
      expect(a.height(i * 13, i * 7)).toBe(b.height(i * 13, i * 7));
      if (a.height(i * 13, i * 7) !== c.height(i * 13, i * 7)) diff++;
    }
    expect(diff).toBeGreaterThan(5);
  });
});
