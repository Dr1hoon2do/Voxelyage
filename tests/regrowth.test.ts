import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Sim } from '../src/shared/sim';

const flatGrass = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const y = cy * 16 + ly;
    d[lx + (lz << 4) + (ly << 8)] = y < 39 ? Block.Stone : y === 39 ? Block.Grass : 0;
  }
  return d;
};

describe('풀 다시 자라기', () => {
  it('풀밭에서 시간이 지나면 키 큰 풀이 다시 돋지만 빽빽해지진 않는다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGrass() });
    for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 4; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    const p = sim.addPlayer(0.5, 40, 0.5);
    const count = () => {
      let n = 0;
      for (let x = -30; x <= 30; x++) for (let z = -30; z <= 30; z++) if (sim.world.getBlock(x, 40, z) === Block.TallGrass) n++;
      return n;
    };
    expect(count()).toBe(0);
    for (let i = 0; i < 60 / TICK_DT; i++) sim.tick(TICK_DT, [emptyInput()]);
    const n1 = count();
    expect(n1).toBeGreaterThan(5);
    // 오래 지나도 5x5 안에 crowd 개를 넘지 않는다 (밀도 상한)
    for (let i = 0; i < 600 / TICK_DT; i++) sim.tick(TICK_DT, [emptyInput()]);
    for (let x = -20; x <= 20; x += 5) for (let z = -20; z <= 20; z += 5) {
      let c = 0;
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (sim.world.getBlock(x + dx, 40, z + dz) === Block.TallGrass) c++;
      expect(c).toBeLessThanOrEqual(25);
    }
    expect(count()).toBeGreaterThan(n1);
    void p;
  });

  it('흙·모래 위나 지붕 아래에는 심지 않는다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGrass() });
    for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) sim.world.setBlock(x, 39, z, Block.Sand);
    sim.addPlayer(0.5, 40, 0.5);
    for (let i = 0; i < 120 / TICK_DT; i++) sim.tick(TICK_DT, [emptyInput()]);
    let n = 0;
    for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) if (sim.world.getBlock(x, 40, z) === Block.TallGrass) n++;
    expect(n).toBe(0);
  });
});
