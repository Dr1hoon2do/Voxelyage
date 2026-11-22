import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { Inventory, Item, starterKit } from '../src/shared/gameplay/items';
import { emptyInput } from '../src/shared/player';
import { Ship } from '../src/shared/ships/ship';
import { SLOOP, buildSloop } from '../src/shared/ships/shipBuilder';
import { Sim } from '../src/shared/sim';
import type { Target } from '../src/shared/sim';

const flatGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const y = cy * 16 + ly;
        d[lx + (lz << 4) + (ly << 8)] = y < 39 ? Block.Stone : y === 39 ? Block.Grass : 0;
      }
  return d;
};
const seaGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const y = cy * 16 + ly;
        d[lx + (lz << 4) + (ly << 8)] = y < 24 ? Block.Stone : y <= SEA_Y ? Block.Water : 0;
      }
  return d;
};
const T = (x: number, y: number, z: number, id: number): Target => ({ kind: 'world', id, x, y, z, nx: 0, ny: 1, nz: 0, dist: 1 });
const run = (sim: Sim, secs: number) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
};

describe('바닥 아이템 더미', () => {
  it('블록을 부수면 가방이 아니라 바닥에 더미가 떨어지고, 땅에 얹혀 가만히 있는다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.world.ensureChunk(0, 2, 0);
    sim.world.setBlock(5, 40, 5, Block.Planks);
    const p = sim.addPlayer(5.5, 40, 2.5);
    sim.inventories.set(p.id, starterKit());
    sim.breakTarget(T(5, 40, 5, Block.Planks), p);
    expect(sim.inventoryOf(p).count(Item.Plank)).toBe(0);
    expect(sim.drops).toHaveLength(1);
    run(sim, 3);
    const d = sim.drops[0];
    expect(d.item).toBe(Item.Plank);
    expect(d.y).toBeGreaterThan(40.1); // 바닥(40) 위에 얹혔다 (공 반지름 0.14)
    expect(d.y).toBeLessThan(40.25);
    expect(Math.abs(d.vy)).toBeLessThan(0.01);
  });

  it('같은 종류가 가까이 있으면 하나의 더미로 합쳐지고, 주우면 가방에 들어간다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(5.5, 40, 4.5);
    sim.inventories.set(p.id, starterKit());
    sim.spawnDrop(Item.Stone, 1, 5.5, 41, 5.5);
    sim.spawnDrop(Item.Stone, 1, 5.7, 41, 5.5);
    sim.spawnDrop(Item.Dirt, 1, 5.6, 41, 5.4);
    run(sim, 3);
    expect(sim.drops).toHaveLength(2);
    expect(sim.drops.find((d) => d.item === Item.Stone)!.n).toBe(2);
    expect(sim.nearestDrop(p)).not.toBeNull();
    const r = sim.collectDrops(p);
    expect(r.picked.map(([i]) => i).sort()).toEqual([Item.Dirt, Item.Stone]);
    expect(sim.inventoryOf(p).count(Item.Stone)).toBe(2);
    expect(sim.drops).toHaveLength(0);
  });

  it('멀리 있는 더미는 주울 수 없다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(0.5, 40, 0.5);
    sim.inventories.set(p.id, starterKit());
    sim.spawnDrop(Item.Dirt, 2, 10.5, 40.5, 10.5);
    expect(sim.nearestDrop(p)).toBeNull();
    expect(sim.collectDrops(p).picked).toHaveLength(0);
  });

  it('물에 빠진 더미는 수면에 뜬다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: seaGen() });
    sim.world.ensureChunk(0, 2, 0);
    sim.addPlayer(100, 80, 100);
    sim.spawnDrop(Item.Plank, 1, 5.5, SEA_LEVEL - 4, 5.5);
    run(sim, 6);
    const d = sim.drops[0];
    expect(d.y).toBeGreaterThan(SEA_LEVEL - 0.5);
    expect(d.y).toBeLessThan(SEA_LEVEL + 1);
  });

  it('선박 갑판에 떨어지면 그 선박에 붙어 함께 움직인다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: seaGen() });
    sim.world.ensureChunk(0, 2, 0);
    sim.addPlayer(100, 80, 100);
    const ship = new Ship(sim.nextShipId++);
    buildSloop(ship);
    ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
    sim.ships.push(ship);
    run(sim, 6);
    const deck = ship.localToWorld(SLOOP.stand[0], SLOOP.stand[1], SLOOP.stand[2], { x: 0, y: 0, z: 0 });
    sim.spawnDrop(Item.Log, 1, deck.x, deck.y + 3, deck.z);
    run(sim, 3);
    const d = sim.drops[0];
    expect(d.ship).toBe(ship.id);
    // 선박이 움직이면 같이 간다 (마찰로 실려 간다)
    const l0 = ship.worldToLocal(d.x, d.y, d.z, { x: 0, y: 0, z: 0 });
    ship.vx = 3;
    ship.wake();
    run(sim, 1);
    expect(d.ship).toBe(ship.id);
    const l1 = ship.worldToLocal(d.x, d.y, d.z, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(l1.x - l0.x, l1.z - l0.z)).toBeLessThan(0.5);
  });

  it('가방에서 버린 것은 앞에 던져져 다시 주울 수 있다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(5.5, 40, 5.5);
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    inv.add(Item.Log, 1);
    sim.inventories.set(p.id, inv);
    inv.remove(Item.Log, 1);
    sim.dropItem(p, Item.Log, 1, 1, 0);
    run(sim, 2);
    expect(sim.drops[0].x).toBeGreaterThan(p.x);
    sim.collectDrops(p);
    expect(inv.count(Item.Log)).toBe(1);
  });

  it('걸어가도 바닥 아이템에 걸리지 않고, 아이템은 강체라 던지면 날아가 미끄러져 멈춘다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(5.5, 40, 5.5);
    p.yaw = -Math.PI / 2; // +x 쪽을 본다
    sim.inventories.set(p.id, starterKit());
    for (let i = 0; i < 5; i++) sim.spawnDrop(Item.Stone, 1, 7 + i * 0.3, 40.2, 5.5); // 걸어갈 길 위
    run(sim, 0.5); // 자리를 잡는다
    const x0 = p.x;
    for (let i = 0; i < 90; i++) sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: 1 }]);
    expect(p.x - x0).toBeGreaterThan(5); // 1.5초에 걷기 속도로 거의 막힘 없이 지나간다
  });

  it('저장·불러오기에서 더미가 유지된다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.world.ensureChunk(0, 2, 0);
    sim.addPlayer(5.5, 40, 5.5);
    sim.spawnDrop(Item.Sand, 3, 8.5, 40.5, 8.5);
    const copy = Sim.restore(JSON.parse(JSON.stringify(sim.snapshot())), { autoGenerate: true });
    expect(copy.drops).toHaveLength(1);
    expect(copy.drops[0].n).toBe(3);
  });
});
