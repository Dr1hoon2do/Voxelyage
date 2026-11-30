import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { createWorldGen } from '../src/shared/world/generators';
import { seaBiomeAt, type SeaBiomeId } from '../src/shared/world/seaBiomes';
import { WorldGen2 } from '../src/shared/world/worldgen2';
import type { StructureInstance } from '../src/shared/world/structures';

const SEED = 4242;
const gen = new WorldGen2(SEED, true);

/** 이 바이옴의 대륙 하나 (월드 중심 둘레의 큰 영역에서 찾는다) */
function continentOf(biome: SeaBiomeId): StructureInstance | null {
  const list: StructureInstance[] = [];
  const n = gen.planner.query(-14000, -14000, 14000, 14000, list);
  for (let i = 0; i < n; i++) if ((list[i].data as { biome: SeaBiomeId }).biome === biome) return list[i];
  return null;
}

function census(inst: StructureInstance, half = 380): Record<number, number> {
  const count: Record<number, number> = {};
  const cx0 = Math.floor((inst.x - half) / 16), cx1 = Math.floor((inst.x + half) / 16);
  const cz0 = Math.floor((inst.z - half) / 16), cz1 = Math.floor((inst.z + half) / 16);
  for (let cz = cz0; cz <= cz1; cz += 1)
    for (let cx = cx0; cx <= cx1; cx += 1)
      for (let cy = 1; cy < 7; cy++) {
        const d = gen.generate(cx, cy, cz);
        for (let i = 0; i < d.length; i++) if (d[i]) count[d[i]] = (count[d[i]] ?? 0) + 1;
      }
  return count;
}

describe('바다 바이옴별 대륙', () => {
  it('규칙 v3 이상에서만 바이옴이 적용된다', () => {
    expect(createWorldGen(1, 3).version).toBe(3);
    expect(createWorldGen(1, 2).version).toBe(2);
  });

  it('시작 대륙은 시작 해역이고 광물 특산이 없다', () => {
    const c = census(continentOf('start')!, 330);
    expect((c[Block.CopperOre] ?? 0) + (c[Block.IronOre] ?? 0) + (c[Block.Sulfur] ?? 0) + (c[Block.Basalt] ?? 0) + (c[Block.Coral] ?? 0)).toBe(0);
  });

  it('열대 군도: 산호와 향신료 덤불이 있고 광물은 없다', () => {
    const inst = continentOf('tropic');
    expect(inst).toBeTruthy();
    const c = census(inst!);
    expect(c[Block.Coral] ?? 0).toBeGreaterThan(0);
    expect(c[Block.SpiceBush] ?? 0).toBeGreaterThan(0);
    expect((c[Block.IronOre] ?? 0) + (c[Block.Sulfur] ?? 0)).toBe(0);
  });

  it('북쪽 침엽 해역: 구리 광석과 소나무', { timeout: 30000 }, () => {
    const inst = continentOf('north');
    expect(inst).toBeTruthy();
    const c = census(inst!);
    expect(c[Block.CopperOre] ?? 0).toBeGreaterThan(0);
    expect(c[Block.PineLog] ?? 0).toBeGreaterThan(0);
  });

  it('화산 해역: 검은 암석, 황, 철광석, 흑요석', () => {
    const inst = continentOf('volcano');
    expect(inst).toBeTruthy();
    const c = census(inst!);
    expect(c[Block.Basalt] ?? 0).toBeGreaterThan(0);
    expect(c[Block.Sulfur] ?? 0).toBeGreaterThan(0);
    expect(c[Block.IronOre] ?? 0).toBeGreaterThan(0);
    expect(c[Block.Obsidian] ?? 0).toBeGreaterThan(0);
  });

  it('폭풍 암초 해역: 난파선 보물 상자와 산호', () => {
    const inst = continentOf('reef');
    expect(inst).toBeTruthy();
    const c = census(inst!);
    expect(c[Block.TreasureChest] ?? 0).toBeGreaterThan(0);
    expect(c[Block.Coral] ?? 0).toBeGreaterThan(0);
  });

  it('대륙의 바이옴은 그 위치의 바다 바이옴과 같다', () => {
    const list: StructureInstance[] = [];
    const n = gen.planner.query(-8000, -8000, 8000, 8000, list);
    for (let i = 0; i < n; i++) expect((list[i].data as { biome: SeaBiomeId }).biome).toBe(seaBiomeAt(SEED, list[i].x, list[i].z));
  });
});
