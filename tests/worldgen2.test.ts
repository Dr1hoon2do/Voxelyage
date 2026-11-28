import { describe, expect, it } from 'vitest';
import { Block, isLogBlock } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y } from '../src/shared/core/constants';
import { createWorldGen, LATEST_GEN_VERSION } from '../src/shared/world/generators';
import { WorldGen2 } from '../src/shared/world/worldgen2';
import { WorldGen } from '../src/shared/world/worldgen';
import { Sim } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';

const SEED = 1337;
const gen = new WorldGen2(SEED);

/** 영역 안의 청크를 모두 만들어 블록 종류별 개수를 센다 */
function census(x0: number, z0: number, x1: number, z1: number) {
  const count: Record<number, number> = {};
  for (let cz = Math.floor(z0 / 16); cz <= Math.floor(z1 / 16); cz++)
    for (let cx = Math.floor(x0 / 16); cx <= Math.floor(x1 / 16); cx++)
      for (let cy = 0; cy < 8; cy++) {
        const d = gen.generate(cx, cy, cz);
        for (let i = 0; i < d.length; i++) if (d[i]) count[d[i]] = (count[d[i]] ?? 0) + 1;
      }
  return count;
}

describe('월드 생성 v2', () => {
  it('규칙 버전: 새 게임은 2, 이전은 1', () => {
    expect(LATEST_GEN_VERSION).toBe(2);
    expect(createWorldGen(1).version).toBe(1);
    expect(createWorldGen(1, 1)).toBeInstanceOf(WorldGen);
    expect(createWorldGen(1, 2)).toBeInstanceOf(WorldGen2);
  });

  it('같은 시드는 같은 청크를, 다른 시드는 다른 청크를 만든다', () => {
    const a = new WorldGen2(SEED), b = new WorldGen2(SEED), c = new WorldGen2(SEED + 1);
    const s = a.startSite()!;
    const cx = Math.floor(s.x / 16), cz = Math.floor(s.z / 16);
    for (let cy = 0; cy < 4; cy++) expect(a.generate(cx, cy, cz)).toEqual(b.generate(cx, cy, cz));
    let diff = 0;
    for (let cy = 2; cy < 4; cy++) if (c.generate(cx, cy, cz).some((v, i) => v !== a.generate(cx, cy, cz)[i])) diff++;
    expect(diff).toBeGreaterThan(0);
  });

  it('시작 대륙은 가로세로 500 블록이 넘는 뭍이다', () => {
    const land = (x: number, z: number) => gen.surfaceAt(x, z) > SEA_LEVEL + 1;
    let xmin = 0, xmax = 0, zmin = 0, zmax = 0;
    for (let x = -700; x <= 700; x += 8) if (land(x, 0)) { xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); }
    for (let z = -700; z <= 700; z += 8) if (land(0, z)) { zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
    expect(xmax - xmin).toBeGreaterThan(500);
    expect(zmax - zmin).toBeGreaterThan(500);
  });

  it('시작 자리는 뭍이고 물가에서 가깝다', () => {
    const s = gen.startSite()!;
    expect(s).toBeTruthy();
    expect(gen.surfaceAt(s.x, s.z)).toBeGreaterThanOrEqual(SEA_LEVEL + 2);
    // 북쪽(-z)으로 가면 바다가 나온다
    let sea = -1;
    for (let z = s.z; z > s.z - 80; z--) if (gen.surfaceAt(s.x, z) < SEA_LEVEL) { sea = s.z - z; break; }
    expect(sea).toBeGreaterThan(0);
    expect(sea).toBeLessThan(40);
  });

  it('시작 자리 둘레(40칸)에 부싯돌, 나무, 풀, 민물이 있다', () => {
    const s = gen.startSite()!;
    const c = census(s.x - 40, s.z - 40, s.x + 40, s.z + 40);
    expect(c[Block.FlintStone] ?? 0).toBeGreaterThanOrEqual(10);
    const logs = Object.entries(c).filter(([id]) => isLogBlock(Number(id))).reduce((n, [, v]) => n + v, 0);
    expect(logs).toBeGreaterThanOrEqual(15);
    expect(c[Block.TallGrass] ?? 0).toBeGreaterThanOrEqual(10);
    let fresh = 0;
    for (let x = s.x - 40; x <= s.x + 40; x += 2) for (let z = s.z - 40; z <= s.z + 40; z += 2) if (gen.isFreshColumn(x, z) && gen.surfaceAt(x, z) < SEA_LEVEL) fresh++;
    expect(fresh).toBeGreaterThanOrEqual(8);
  });

  it('민물은 물 아래 지표를 가진 뭍 안쪽의 칸이고, 바다는 민물이 아니다', () => {
    const s = gen.startSite()!;
    for (let x = s.x - 40; x <= s.x + 40; x += 3)
      for (let z = s.z - 40; z <= s.z + 40; z += 3) if (gen.isFreshColumn(x, z)) expect(gen.surfaceAt(x, z)).toBeLessThan(SEA_Y);
    for (const [x, z] of [[-1500, 0], [0, -1400], [3000, 3000]]) expect(gen.isFreshColumn(x, z)).toBe(false);
  });

  it('열대 대륙에는 야자수와 대나무가, 안쪽에는 참나무가 자란다', () => {
    const c = census(-250, -250, 250, 250);
    expect(c[Block.Log] ?? 0).toBeGreaterThan(0); // 야자수
    expect(c[Block.Bamboo] ?? 0).toBeGreaterThan(0);
    expect((c[Block.OakLog] ?? 0) + (c[Block.PineLog] ?? 0)).toBeGreaterThan(0);
    expect(c[Block.Gravel] ?? 0).toBeGreaterThan(0);
    expect(c[Block.Sand] ?? 0).toBeGreaterThan(0);
    expect(c[Block.Grass] ?? 0).toBeGreaterThan(0);
  });

  it('쐐기풀은 강가에 있고, 황철석은 돌 언덕 바깥에서 가끔 보인다', () => {
    const c = census(-320, -320, 320, 320);
    expect(c[Block.Nettle] ?? 0).toBeGreaterThan(0);
    expect(c[Block.Pyrite] ?? 0).toBeGreaterThan(0);
  });

  it('생성기의 지표 높이와 만든 청크의 가장 위 땅 블록이 맞는다 (먼 지형이 같은 모양이다)', () => {
    const s = gen.startSite()!;
    const cx = Math.floor(s.x / 16), cz = Math.floor(s.z / 16);
    let checked = 0;
    for (let lx = 0; lx < 16; lx += 3)
      for (let lz = 0; lz < 16; lz += 3) {
        const x = cx * 16 + lx, z = cz * 16 + lz;
        const h = gen.surfaceAt(x, z);
        const cy = h >> 4;
        const d = gen.generate(cx, cy, cz);
        const id = d[lx + (lz << 4) + ((h & 15) << 8)];
        expect([Block.Grass, Block.Sand, Block.Gravel, Block.Stone, Block.Pyrite]).toContain(id);
        checked++;
      }
    expect(checked).toBeGreaterThan(20);
  });

  it('청크 64개를 만드는 데 오래 걸리지 않는다', () => {
    const g = new WorldGen2(SEED + 99);
    const t0 = performance.now();
    for (let cz = 0; cz < 8; cz++) for (let cx = 0; cx < 8; cx++) for (let cy = 0; cy < 6; cy++) g.generate(cx, cy, cz);
    expect(performance.now() - t0).toBeLessThan(8000);
  });

  it('대륙 해안에 항구가 있고, 시작 자리와 다른 쪽이다', () => {
    const sites = gen.harborSites(-500, -500, 500, 500);
    expect(sites.length).toBeGreaterThanOrEqual(1);
    const s = gen.startSite()!;
    for (const h of sites) expect(Math.hypot(h.x - s.x, h.z - s.z)).toBeGreaterThan(300);
  });
});

describe('새 게임과 저장에서의 월드 생성 규칙 버전', () => {
  it('새 게임(v2)은 대륙 해안의 시작 자리에 서서 시작하고, 머리 위가 비어 있다', () => {
    const sim = new Sim(SEED, { autoGenerate: true, genVersion: 2 });
    const p = sim.startNewGame();
    const s = sim.gen.startSite()!;
    expect(sim.gen.version).toBe(2);
    expect(Math.floor(p.x)).toBe(s.x);
    expect(Math.floor(p.z)).toBe(s.z);
    expect(sim.ships).toHaveLength(0);
    expect(sim.inventoryOf(p).count(Item.Axe)).toBe(1); // 시작 키트는 5단계에서 바뀐다
    const w = sim.world;
    const bx = Math.floor(p.x), by = Math.floor(p.y), bz = Math.floor(p.z);
    expect(w.getBlock(bx, by - 1, bz)).toBeGreaterThan(0);
    for (let dy = 0; dy <= 3; dy++) expect(w.getBlock(bx, by + dy, bz)).toBe(Block.Air);
  });

  it('v1 새 게임은 그대로 시작 섬 북쪽 바다의 배 위에서 시작한다', () => {
    const sim = new Sim(SEED, { autoGenerate: true });
    expect(sim.gen.version).toBe(1);
    const p = sim.startNewGame();
    expect(sim.ships).toHaveLength(1);
    expect(p.groundShip).toBe(sim.ships[0].id);
  });

  it('저장에 생성 규칙 버전이 기록되고, 불러오면 같은 규칙을 쓴다. 버전 없는 이전 저장은 1 이다', () => {
    const sim = new Sim(SEED, { autoGenerate: true, genVersion: 2 });
    sim.startNewGame();
    const snap = JSON.parse(JSON.stringify(sim.snapshot()));
    expect(snap.genVersion).toBe(2);
    expect(Sim.restore(snap, { autoGenerate: true }).gen.version).toBe(2);
    snap.v = 11;
    delete snap.genVersion;
    expect(Sim.restore(snap, { autoGenerate: true }).gen.version).toBe(1);
  });
});
