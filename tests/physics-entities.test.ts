import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { Item, starterKit } from '../src/shared/gameplay/items';
import { emptyInput } from '../src/shared/player';
import { Ship } from '../src/shared/ships/ship';
import { Sim } from '../src/shared/sim';

const waterGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const y = cy * 16 + ly;
        d[lx + (lz << 4) + (ly << 8)] = y < 30 ? Block.Stone : y < 40 ? Block.Water : 0;
      }
  return d;
};
const v = { x: 0, y: 0, z: 0 };

/** 가로 w × 세로 d 판자 뗏목 한 겹 */
const raft = (sim: Sim, w: number, d: number, block = Block.Planks): Ship => {
  const s = new Ship(sim.nextShipId++);
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) s.body.setBlock(x, 0, z, block);
  s.debris = true;
  s.noSolidify = true;
  s.placeAt(10, 41, 10);
  sim.ships.push(s);
  return s;
};
const mk = () => {
  const sim = new Sim(1, { autoGenerate: true, generate: waterGen() });
  for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) sim.world.ensureChunk(cx, 2, cz);
  return sim;
};
const run = (sim: Sim, n: number, f?: (i: number) => ReturnType<typeof emptyInput>) => {
  for (let i = 0; i < n; i++) sim.tick(TICK_DT, [f ? f(i) : emptyInput()]);
};

describe('플레이어도 물리를 가진다', () => {
  it('뗏목에 올라서면 그 무게만큼 가라앉고, 내려오면 다시 떠오른다', () => {
    const sim = mk();
    const s = raft(sim, 2, 2);
    run(sim, 360);
    const y0 = s.y;
    const top = s.localToWorld(1, 1, 1, v);
    const p = sim.addPlayer(top.x, top.y + 0.05, top.z);
    sim.inventories.set(p.id, starterKit());
    run(sim, 480);
    expect(p.groundShip).toBe(s.id);
    expect(s.y).toBeLessThan(y0 - 0.01); // 사람 하나만큼 더 잠긴다
    const loaded = s.y;
    // 내려서면 다시 오른다
    p.x += 6;
    p.y = 41;
    p.vx = p.vy = p.vz = 0;
    p.groundShip = 0;
    run(sim, 480);
    expect(s.y).toBeGreaterThan(loaded + 0.005);
  });

  it('무거운 짐을 질수록 더 가라앉는다', () => {
    const draft = (stone: number): number => {
      const sim = mk();
      const s = raft(sim, 2, 2);
      run(sim, 360);
      const top = s.localToWorld(1, 1, 1, v);
      const p = sim.addPlayer(top.x, top.y + 0.05, top.z);
      const inv = starterKit();
      inv.add(Item.Stone, stone);
      sim.inventories.set(p.id, inv);
      run(sim, 480);
      return s.y;
    };
    expect(draft(0) - draft(4)).toBeGreaterThan(0.005);
  });

  it('가장자리에 서면 뗏목이 그쪽으로 기운다', () => {
    const sim = mk();
    const s = raft(sim, 5, 5);
    run(sim, 360);
    const edge = s.localToWorld(4.6, 1, 2.5, v);
    const p = sim.addPlayer(edge.x, edge.y + 0.05, edge.z);
    sim.inventories.set(p.id, starterKit());
    run(sim, 480);
    expect(p.groundShip).toBe(s.id);
    const low = s.localToWorld(4.5, 1, 2.5, { x: 0, y: 0, z: 0 }).y;
    const high = s.localToWorld(0.5, 1, 2.5, { x: 0, y: 0, z: 0 }).y;
    expect(low).toBeLessThan(high - 0.005);
  });

  it('뗏목 위를 걸으면 반작용으로 뗏목이 반대쪽으로 밀린다', () => {
    const sim = mk();
    const s = raft(sim, 6, 3);
    run(sim, 360);
    const top = s.localToWorld(0.8, 1, 1.5, v);
    const p = sim.addPlayer(top.x, top.y + 0.05, top.z);
    sim.inventories.set(p.id, starterKit());
    run(sim, 60);
    const x0 = s.x;
    p.yaw = -Math.PI / 2; // +x 쪽을 본다
    run(sim, 40, () => ({ ...emptyInput(), moveZ: 1 }));
    expect(Math.abs(s.x - x0)).toBeGreaterThan(0.005);
    expect(s.x - x0).toBeLessThan(0); // 앞으로 걸으면 뗏목은 뒤로
  });

  it('떠 있는 구조물을 옆에서 밀면 밀려간다', () => {
    const sim = mk();
    const s = raft(sim, 2, 2);
    // 위로 두 겹 더 쌓은 2×2×7 판자 기둥 (물에서 기어오를 수 없는 높이)
    for (let y = 1; y < 7; y++) for (let x = 0; x < 2; x++) for (let z = 0; z < 2; z++) s.body.setBlock(x, y, z, Block.Planks);
    run(sim, 360);
    const x0 = s.x;
    const p = sim.addPlayer(s.x - 2.4, s.y + 1.2, s.z); // 물 위, 벽 바깥에서
    sim.inventories.set(p.id, starterKit());
    p.yaw = -Math.PI / 2;
    p.fly = false;
    p.x = s.x - 2.4;
    p.y = 40.0;
    run(sim, 200, () => ({ ...emptyInput(), moveZ: 1 }));
    expect(s.x - x0).toBeGreaterThan(0.005);
  });

  it('구조물 위에 놓인 짐도 무게로 구조물을 누른다', () => {
    const sim = mk();
    const s = raft(sim, 3, 3);
    run(sim, 360);
    const y0 = s.y;
    const top = s.localToWorld(1.5, 1, 1.5, v);
    sim.spawnDrop(Item.Stone, 12, top.x, top.y + 0.3, top.z, 0, 0, 0);
    run(sim, 480);
    expect(sim.drops[0].ship).toBe(s.id);
    expect(s.y).toBeLessThan(y0 - 0.01);
  });
});
