import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { Sim } from '../src/shared/sim';

describe('월드 생성: 식물은 땅 위에만 있다', () => {
  it('키 큰 풀, 쐐기풀, 부싯돌이 공중에 뜨지 않는다 (아래가 빈 칸이나 물이 아니다)', { timeout: 60000 }, () => {
    let checked = 0;
    for (const seed of [1337, 7, 2024]) {
      const sim = new Sim(seed, { autoGenerate: true, genVersion: 3 });
      const p = sim.startNewGame();
      const cx0 = Math.floor(p.x / 16), cz0 = Math.floor(p.z / 16);
      for (let cx = cx0 - 5; cx <= cx0 + 5; cx++) for (let cz = cz0 - 5; cz <= cz0 + 5; cz++) for (let cy = 1; cy <= 6; cy++) sim.world.ensureChunk(cx, cy, cz);
      for (let x = (cx0 - 5) * 16; x < (cx0 + 6) * 16; x++) {
        for (let z = (cz0 - 5) * 16; z < (cz0 + 6) * 16; z++) {
          for (let y = 16; y < 100; y++) {
            const b = sim.world.getBlock(x, y, z);
            if (b !== Block.TallGrass && b !== Block.Nettle && b !== Block.FlintStone) continue;
            checked++;
            const below = sim.world.getBlock(x, y - 1, z);
            expect(below, `${x},${y},${z} 아래가 ${below}`).not.toBe(Block.Air);
            expect(below).not.toBe(Block.Water);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});
