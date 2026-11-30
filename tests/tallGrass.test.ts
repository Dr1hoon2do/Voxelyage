import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { CONFIG } from '../src/shared/core/config';
import { emptyInput } from '../src/shared/player';
import { Item } from '../src/shared/gameplay/items';
import { Sim } from '../src/shared/sim';

const flatGrass = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const y = cy * 16 + ly;
    d[lx + (lz << 4) + (ly << 8)] = y < 39 ? Block.Stone : y === 39 ? Block.Grass : 0;
  }
  return d;
};

describe('두 칸 키 큰 풀', () => {
  it('아래 칸을 자르면 위 칸도 함께 부서지고 풀 줄기가 둘 떨어진다 (위 칸만 자르면 아래 칸은 남는다)', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGrass() });
    for (let cx = -1; cx <= 0; cx++) for (let cz = -1; cz <= 0; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    const p = sim.addPlayer(5.5, 40, 5.5);
    sim.world.setBlock(0, 40, 0, Block.TallGrass);
    sim.world.setBlock(0, 41, 0, Block.TallGrass);
    sim.world.setBlock(2, 40, 0, Block.TallGrass);
    sim.world.setBlock(2, 41, 0, Block.TallGrass);
    sim.mining.breakTarget({ kind: 'world', id: Block.TallGrass, x: 0, y: 40, z: 0, nx: 0, ny: 1, nz: 0, dist: 1 }, p);
    expect(sim.world.getBlock(0, 40, 0)).toBe(Block.Air);
    expect(sim.world.getBlock(0, 41, 0)).toBe(Block.Air); // 위 칸도 부서졌다
    const stalks = sim.dropSystem.list.filter((d) => d.item === Item.GrassStalk).reduce((m, d) => m + d.n, 0);
    expect(stalks).toBe(2);
    sim.mining.breakTarget({ kind: 'world', id: Block.TallGrass, x: 2, y: 41, z: 0, nx: 0, ny: 1, nz: 0, dist: 1 }, p);
    expect(sim.world.getBlock(2, 41, 0)).toBe(Block.Air);
    expect(sim.world.getBlock(2, 40, 0)).toBe(Block.TallGrass); // 위 칸만 잘랐으면 아래 칸은 남는다
  });

  it('풀이 다시 자랄 때 한 칸짜리가 가끔 두 칸으로 자란다 (세 칸은 안 된다)', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGrass() });
    for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 4; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    sim.addPlayer(0.5, 40, 0.5);
    for (let i = 0; i < 1200 / TICK_DT; i++) sim.tick(TICK_DT, [emptyInput()]);
    let one = 0, two = 0, three = 0;
    for (let x = -30; x <= 30; x++) for (let z = -30; z <= 30; z++) {
      if (sim.world.getBlock(x, 40, z) !== Block.TallGrass) continue;
      if (sim.world.getBlock(x, 41, z) !== Block.TallGrass) one++;
      else if (sim.world.getBlock(x, 42, z) !== Block.TallGrass) two++;
      else three++;
    }
    expect(two).toBeGreaterThan(0);
    expect(one).toBeGreaterThan(two); // 두 칸짜리가 더 드물다
    expect(three).toBe(0);
    expect(CONFIG.regrow.tallChance).toBeGreaterThan(0);
  }, 30000);

  it('자연 생성에도 두 칸짜리 풀이 드물게 있다', () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
    sim.startNewGame();
    let one = 0, two = 0;
    const w = sim.world;
    for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) for (let cy = 0; cy <= 5; cy++) w.ensureChunk(cx, cy, cz);
    for (let x = -48; x < 48; x++) for (let z = -48; z < 48; z++) for (let y = 20; y < 90; y++) {
      if (w.getBlock(x, y, z) !== Block.TallGrass || w.getBlock(x, y - 1, z) === Block.TallGrass) continue;
      if (w.getBlock(x, y + 1, z) === Block.TallGrass) two++; else one++;
    }
    expect(one + two).toBeGreaterThan(0);
    expect(two).toBeGreaterThan(0);
  });
});
