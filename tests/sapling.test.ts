import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/shared/core/config';
import { Block } from '../src/shared/world/blocks';
import { Item } from '../src/shared/gameplay/content/itemIds';
import { MATERIAL } from '../src/shared/world/materials';
import { Sim } from '../src/shared/sim';

function flat() {
  const sim = new Sim(5, { autoGenerate: true, genVersion: 3 });
  const p = sim.spawnPlayer();
  const w = sim.world;
  const y = Math.floor(p.y) - 2;
  for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
    const x = Math.floor(p.x) + dx, z = Math.floor(p.z) + dz;
    for (let yy = y - 1; yy <= y + 14; yy++) w.setBlock(x, yy, z, yy < y ? Block.Dirt : Block.Air);
  }
  return { sim, p, w, y, cx: Math.floor(p.x), cz: Math.floor(p.z) };
}

describe('묘목과 잎', () => {
  it('잎 종류마다 다른 잎과 묘목이 나온다', () => {
    expect(MATERIAL[Block.PineLeaves]!.yield![0]).toBe(Item.PineLeaf);
    expect(MATERIAL[Block.OakLeaves]!.yield![0]).toBe(Item.OakLeaf);
    expect(MATERIAL[Block.Leaves]!.yield![0]).toBe(Item.Leaves);
    expect(MATERIAL[Block.PineLeaves]!.bonus3![0]).toBe(Item.PineSapling);
    expect(MATERIAL[Block.OakLeaves]!.bonus3![0]).toBe(Item.OakSapling);
    expect(MATERIAL[Block.Leaves]!.bonus3![0]).toBe(Item.PalmSapling);
  });

  it('묘목은 시간이 지나면 나무가 된다', () => {
    const { sim, w, y, cx, cz } = flat();
    CONFIG.regrow.saplingChance = 1;
    w.setBlock(cx, y, cz, Block.OakSapling);
    for (let i = 0; i < 6000 && w.getBlock(cx, y, cz) === Block.OakSapling; i++) sim.regrowth.update(0.1);
    expect(w.getBlock(cx, y, cz)).toBe(Block.OakLog);
    expect(w.getBlock(cx, y + 3, cz) === Block.OakLog || w.getBlock(cx, y + 4, cz) === Block.OakLeaves).toBe(true);
  });

  it('위가 막힌 묘목은 자라지 않는다', () => {
    const { sim, w, y, cx, cz } = flat();
    CONFIG.regrow.saplingChance = 1;
    w.setBlock(cx, y, cz, Block.PineSapling);
    w.setBlock(cx, y + 3, cz, Block.Stone);
    for (let i = 0; i < 300; i++) sim.regrowth.update(0.1);
    expect(w.getBlock(cx, y, cz)).toBe(Block.PineSapling);
  });

  it('흙은 2칸 안의 풀밭에서 번지고, 덮인 흙은 그대로다', () => {
    const { sim, w, y, cx, cz } = flat();
    CONFIG.regrow.spreadChance = 1;
    w.setBlock(cx, y - 1, cz, Block.Grass);
    w.setBlock(cx + 1, y, cz, Block.Dirt); // 위가 트인 흙 바로 옆 풀밭 위
    w.setBlock(cx + 3, y - 1, cz, Block.Stone);
    w.setBlock(cx + 3, y, cz, Block.Stone); // 위가 덮인 칸 확인용
    w.setBlock(cx - 1, y, cz, Block.Dirt);
    w.setBlock(cx - 1, y + 1, cz, Block.Stone); // 위가 덮인 흙
    for (let i = 0; i < 1500; i++) sim.regrowth.update(0.1);
    expect(w.getBlock(cx + 1, y, cz)).toBe(Block.Grass);
    expect(w.getBlock(cx + 2, y - 1, cz)).toBe(Block.Grass);
    expect(w.getBlock(cx - 6, y - 1, cz)).toBe(Block.Grass); // 번지고 번져 멀리까지 이어진다
    expect(w.getBlock(cx - 1, y, cz)).toBe(Block.Dirt);
  });
});
