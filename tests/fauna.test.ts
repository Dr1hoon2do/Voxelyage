import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Item } from '../src/shared/gameplay/items';
import { Fish } from '../src/shared/entity/fish';
import { Seagull } from '../src/shared/entity/seagull';
import { FishingBobber } from '../src/shared/entity/fishingBobber';
import { Sim } from '../src/shared/sim';

function oceanGen() {
  return (_cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let i = 0; i < 4096; i++) {
      const y = cy * 16 + (i >> 8);
      d[i] = y < 8 ? Block.Stone : y <= SEA_Y ? Block.Water : 0;
    }
    return d;
  };
}
function world() {
  const sim = new Sim(1, { autoGenerate: true, generate: oceanGen() });
  for (let cx = -3; cx <= 3; cx++) for (let cz = -4; cz <= 3; cz++) for (let cy = 0; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
  const p = sim.addPlayer(0.5, SEA_LEVEL + 0.5, 0.5);
  const inv = sim.inventoryOf(p);
  inv.add(Item.Backpack, 1);
  inv.add(Item.FishingRod, 1);
  inv.held = Item.FishingRod;
  return { sim, p, inv };
}
const run = (sim: Sim, secs: number, keep?: () => void) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) {
    sim.tick(TICK_DT, [emptyInput()]);
    keep?.();
  }
};

describe('동물', () => {
  it('물고기 떼는 물속을 헤엄치고 물 밖으로 나가지 않는다', () => {
    const { sim } = world();
    sim.fauna.spawnSchoolAt(-5, SEA_LEVEL - 4, -20, 5);
    const fish = sim.entities.ofType(Fish);
    expect(fish).toHaveLength(5);
    let moved = 0;
    const x0 = fish[0].x, z0 = fish[0].z;
    for (let i = 0; i < 60 * 40; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      for (const f of fish) {
        expect(sim.world.getBlock(Math.floor(f.x), Math.floor(f.y), Math.floor(f.z))).toBe(Block.Water);
        expect(f.y).toBeLessThan(SEA_LEVEL - 0.8);
      }
      moved = Math.max(moved, Math.hypot(fish[0].x - x0, fish[0].z - z0));
    }
    expect(moved).toBeGreaterThan(4);
    // 무리는 흩어지지 않는다
    const cx = fish.reduce((s, f) => s + f.x, 0) / fish.length, cz = fish.reduce((s, f) => s + f.z, 0) / fish.length;
    for (const f of fish) expect(Math.hypot(f.x - cx, f.z - cz)).toBeLessThan(25);
  });

  it('사람이 가까이 오면 달아난다', () => {
    const { sim, p } = world();
    sim.fauna.spawnSchoolAt(3, SEA_LEVEL - 3, 0, 3);
    const fish = sim.entities.ofType(Fish);
    p.x = fish[0].x - 1.5; p.y = SEA_LEVEL - 3; p.z = fish[0].z;
    const d0 = Math.hypot(p.x - fish[0].x, p.z - fish[0].z);
    run(sim, 1.5, () => { p.vx = p.vy = p.vz = 0; });
    expect(Math.hypot(p.x - fish[0].x, p.z - fish[0].z)).toBeGreaterThan(d0 + 1);
  });

  it('갈매기는 바다 위 높은 곳을 날아다닌다', () => {
    const { sim } = world();
    const g = sim.entities.spawn(new Seagull(sim.entities.newId(), 10, SEA_LEVEL + 12, 10));
    const x0 = g.x;
    run(sim, 10);
    expect(Math.abs(g.x - x0) + Math.abs(g.z - 10)).toBeGreaterThan(8);
    expect(g.y).toBeGreaterThan(SEA_LEVEL + 3);
  });

  it('플레이어 둘레에 자동으로 생기고, 멀어지면 치워진다 (저장하지 않는다)', () => {
    const { sim, p } = world();
    sim.fauna.auto = true;
    run(sim, 12);
    expect(sim.entities.ofType(Fish).length).toBeGreaterThan(2);
    expect(sim.snapshot().entities!.some((e) => e.type === 'fish' || e.type === 'seagull')).toBe(false);
    p.x = 2000; p.z = 2000; p.y = 200;
    run(sim, 4);
    const left = sim.entities.ofType(Fish).filter((f) => Math.hypot(f.x - 2000, f.z - 2000) > 120).length;
    expect(left).toBe(0);
  });

  it('낚시: 찌 근처의 물고기가 다가와 물고, 건지면 바로 그 물고기가 잡힌다', () => {
    const { sim, p, inv } = world();
    const keep = () => { p.x = 0.5; p.z = 0.5; p.y = SEA_LEVEL + 0.5; p.vx = p.vy = p.vz = 0; };
    sim.useRod(p, 0, 0.05, -0.9987);
    run(sim, 1.2, keep);
    const bobber = sim.fishing.castOf(p)!;
    expect(bobber.state).toBe('waiting');
    // 찌 가까이에 물고기 한 마리를 둔다
    sim.fauna.spawnSchoolAt(bobber.x + 3, SEA_LEVEL - 3, bobber.z, 1);
    const fish = sim.entities.ofType(Fish)[0];
    let bite = false;
    for (let i = 0; i < 60 * 25 && !bite; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      keep();
      bite = sim.fishing.castOf(p)?.state === 'bite';
    }
    expect(bite).toBe(true);
    expect(sim.fishing.castOf(p)!.fish).toBe(fish); // 그 물고기가 물었다
    expect(fish.lure).toBe(sim.fishing.castOf(p)!.id);
    sim.useRod(p, 0, 0.05, -0.9987);
    expect(inv.count(Item.RawFish)).toBeGreaterThanOrEqual(1);
    expect(fish.removed).toBe(true);
    void FishingBobber;
  });

  it('물고기를 칼이나 총으로 잡아도 생선이 떨어진다', () => {
    const { sim } = world();
    sim.fauna.spawnSchoolAt(0, SEA_LEVEL - 3, -10, 1);
    const f = sim.entities.ofType(Fish)[0];
    f.takeDamage(99, sim, 'player');
    run(sim, 0.2);
    expect(sim.entities.get(f.id)).toBeUndefined();
    expect(sim.drops.some((d) => (d.item % 1000) === Item.RawFish)).toBe(true);
  });
});
