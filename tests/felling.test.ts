import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Block } from '../src/shared/world/blocks';

const idle = [{ moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false }];

/** 월드 생성 v2 의 시작 둘레에서 가장 가까운 야자수 줄기 밑동 */
function nearestPalm(sim: Sim, px: number, py: number, pz: number) {
  const w = sim.world;
  let best: { x: number; y: number; z: number; d: number } | null = null;
  for (let dx = -30; dx <= 30; dx++)
    for (let dz = -30; dz <= 30; dz++)
      for (let dy = -6; dy <= 8; dy++) {
        const x = Math.floor(px) + dx, y = Math.floor(py) + dy, z = Math.floor(pz) + dz;
        if (w.getBlock(x, y, z) === Block.Log && w.getBlock(x, y - 1, z) !== Block.Log && w.getBlock(x, y + 1, z) === Block.Log) {
          const d = Math.hypot(dx, dz);
          if (!best || d < best.d) best = { x, y, z, d };
        }
      }
  return best!;
}

describe('월드 생성 v2 나무 쓰러뜨리기', () => {
  for (const up of [0, 1]) {
    it(`야자수 줄기를 ${up ? '밑동 위' : '밑동'}에서 베면 이웃 나무 잎에 끼지 않고 넘어간다`, () => {
      const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
      const p = sim.startNewGame();
      const t = nearestPalm(sim, p.x, p.y, p.z);
      sim.breakTarget({ kind: 'world', id: Block.Log, x: t.x, y: t.y + up, z: t.z, nx: 1, ny: 0, nz: 0, dist: 1 }, p);
      const trunk = sim.ships[0];
      expect(trunk).toBeDefined();
      let tilted = false;
      for (let i = 0; i < 120; i++) {
        sim.tick(0.05, idle);
        if (trunk.R[4] < 0.8) tilted = true; // 위쪽 축이 기울었다 = 넘어간다
      }
      expect(tilted).toBe(true);
    });
  }
});

describe('저장과 불러오기', () => {
  it('수분, 물통 속 물, 화덕 상태가 저장을 거쳐도 그대로다', async () => {
    const { Item } = await import('../src/shared/gameplay/items');
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
    const p = sim.startNewGame();
    const inv = sim.inventoryOf(p);
    inv.add(Item.BambooCanteen, 1);
    const key = inv.keysOf(Item.BambooCanteen)[0];
    sim.items.get(key)!.fluid = { kind: 'fresh', ml: 180 };
    p.thirst = 0.37;
    p.saltStage = 2;
    p.saltT = 90;
    const bx = Math.floor(p.x) + 2, by = Math.floor(p.y), bz = Math.floor(p.z);
    sim.world.setBlock(bx, by, bz, Block.Stove);
    sim.blockStates.stateAt({ kind: 'world', x: bx, y: by, z: bz })!.timers = { lit: 1, burn: 123 };
    const snap = JSON.parse(JSON.stringify(sim.snapshot()));
    const back = Sim.restore(snap, { autoGenerate: true });
    const q = back.players[0];
    expect(q.thirst).toBeCloseTo(0.37, 9);
    expect(q.saltStage).toBe(2);
    expect(back.items.get(key)!.fluid).toEqual({ kind: 'fresh', ml: 180 });
    back.world.setBlock(bx, by, bz, Block.Stove); // 블록은 청크 저장소가 따로 되살린다
    expect(back.blockStates.stateAt({ kind: 'world', x: bx, y: by, z: bz }, false)!.timers).toEqual({ lit: 1, burn: 123 });
    expect(back.inventoryOf(q).labelOf(key, null)).toContain('180ml');
  });
});
