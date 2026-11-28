import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';
import { Block } from '../src/shared/world/blocks';
import { BlockStateSystem } from '../src/shared/systems/blockStates';
import { baseOf } from '../src/shared/gameplay/batch';
import { RECIPES } from '../src/shared/gameplay/recipes';
import { MATERIAL } from '../src/shared/world/materials';

function setup(block: number) {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
  const p = sim.startNewGame();
  const inv = sim.inventoryOf(p);
  inv.add(Item.Backpack, 1);
  const bx = Math.floor(p.x) + 2, by = Math.floor(p.y), bz = Math.floor(p.z);
  sim.world.setBlock(bx, by, bz, block);
  const place = BlockStateSystem.place({ kind: 'world', id: block, x: bx, y: by, z: bz, nx: 0, ny: 1, nz: 0, dist: 1 });
  const state = () => sim.blockStates.stateAt(place)!;
  state();
  return { sim, p, inv, place, state, bx, by, bz };
}
const tick = (sim: Sim, gameHours: number) => {
  const dt = (gameHours * 3600 * sim.clock.dayLength) / 86400;
  const n = Math.ceil(dt / 0.05);
  for (let i = 0; i < n; i++) sim.blockStates.update(dt / n);
};
const flask = (inv: ReturnType<typeof setup>['inv'], sim: Sim) => {
  inv.add(Item.LeatherFlask, 1);
  const key = inv.keysOf(Item.LeatherFlask)[0];
  inv.held = key;
  return sim.items.get(key)!;
};

describe('물 장치', () => {
  it('빗물받이는 비가 올 때 시간당 1L(폭풍은 2L) 모으고, 지붕 아래서는 못 모은다', () => {
    const { sim, state, place } = setup(Block.RainCatcher);
    sim.weather.at = () => ({ clouds: 1, rain: 1, storm: 0, wind: 1, flash: 0 });
    tick(sim, 1);
    expect(state().timers!.ml).toBeCloseTo(1000, 0);
    sim.weather.at = () => ({ clouds: 1, rain: 1, storm: 1, wind: 1, flash: 0 });
    tick(sim, 1);
    expect(state().timers!.ml).toBe(2000); // 용량 2L
    state().timers!.ml = 0;
    sim.world.setBlock(place.x, place.y + 2, place.z, Block.Stone);
    tick(sim, 1);
    expect(state().timers!.ml).toBe(0);
  });

  it('물통에서 손에 든 물통으로 푸고 붓는다. 다른 종류의 물은 섞이지 않는다', () => {
    const { sim, p, inv, place, state } = setup(Block.WaterBarrel);
    const f = flask(inv, sim);
    state().timers = { ml: 3000, salt: 0 };
    expect(sim.blockStates.act(p, place, 'scoop').ok).toBe(true);
    expect(f.fluid).toEqual({ kind: 'fresh', ml: 500 });
    expect(state().timers!.ml).toBe(2500);
    expect(sim.blockStates.act(p, place, 'scoop').ok).toBe(false); // 가득
    f.fluid = { kind: 'salt', ml: 200 };
    expect(sim.blockStates.act(p, place, 'pour').text).toContain('다른 물');
    f.fluid = { kind: 'fresh', ml: 200 };
    expect(sim.blockStates.act(p, place, 'pour').ok).toBe(true);
    expect(state().timers!.ml).toBe(2700);
    expect(f.fluid).toBeUndefined();
  });

  it('증류기: 바닷물을 불로 끓이면 시간당 250ml의 맑은 물이 된다', () => {
    const { sim, p, inv, place, state } = setup(Block.Distiller);
    const f = flask(inv, sim);
    f.fluid = { kind: 'salt', ml: 500 };
    expect(sim.blockStates.act(p, place, 'pourIn').ok).toBe(true);
    inv.add(Item.Flint, 1);
    inv.add(Item.Pyrite, 1);
    for (const [item, n] of [[Item.GrassStalk, 3], [Item.Branch, 8]] as const) {
      inv.add(item, n);
      const key = inv.allKeys().find((k) => baseOf(k) === item)!;
      sim.blockStates.transfer(p, place, 'fuel', key, n, 'in');
    }
    expect(sim.blockStates.act(p, place, 'ignite').ok).toBe(true);
    tick(sim, 1.5);
    expect(state().timers!.outMl).toBeCloseTo(375, 0);
    expect(state().timers!.inMl).toBeCloseTo(125, 0);
    // 맑은 물을 다른 물통에 푼다
    f.fluid = undefined;
    expect(sim.blockStates.act(p, place, 'scoopOut').ok).toBe(true);
    expect(f.fluid!.kind).toBe('fresh');
  });

  it('소나무 통나무는 자연 생성일 때만 송진이 나오고, 놓은 것과 배 위의 것은 안 나온다', () => {
    const { sim, p, inv, bx, by, bz } = setup(Block.Stone);
    expect(MATERIAL[Block.PineLog]!.stepDrops![0].item).toBe(Item.Resin);
    const hit = (x: number, y: number, z: number) => sim.mining.hurt({ kind: 'world', id: Block.PineLog, x, y, z, nx: 0, ny: 1, nz: 0, dist: 1 }, 0.2, p);
    sim.world.setBlock(bx + 3, by, bz, Block.PineLog); // 자연 생성처럼 (놓았다는 표시 없음)
    hit(bx + 3, by, bz);
    expect(sim.drops.some((d) => d.item === Item.Resin && d.n === 10)).toBe(true);
    sim.drops.length = 0;
    // 플레이어가 놓은 통나무
    inv.add(Item.PineLog, 1);
    sim.world.setBlock(bx + 5, by, bz, Block.PineLog);
    sim.world.placed.add(`${bx + 5},${by},${bz}`);
    hit(bx + 5, by, bz);
    expect(sim.drops.some((d) => d.item === Item.Resin)).toBe(false);
    // 놓은 표시는 저장된다
    const snap = JSON.parse(JSON.stringify(sim.snapshot()));
    expect(snap.placed).toContain(`${bx + 5},${by},${bz}`);
  });

  it('송진을 접착제로 쓰면 도구 경도가 50% 오르고 20g 든다. 복합수지는 +100%', () => {
    const { sim, p, inv } = setup(Block.Stone);
    inv.add(Item.Flint, 3);
    inv.add(Item.Branch, 3);
    inv.add(Item.GrassRope, 3);
    inv.add(Item.Resin, 40);
    inv.add(Item.CharcoalPowder, 20);
    const base = sim.craftTool(p, Item.Axe, { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope });
    const a = sim.craftTool(p, Item.Axe, { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope, glue: Item.Resin });
    expect(a.ok).toBe(true);
    expect(inv.count(Item.Resin)).toBe(20);
    expect(sim.items.get(a.key!)!.hardness).toBeCloseTo(sim.items.get(base.key!)!.hardness * 1.5, 6);
    // 복합수지: 송진 20g + 숯가루 20g → 40g, 경도 +100%
    expect(sim.craft(p, RECIPES.find((r) => r.id === 'composite_resin')!).ok).toBe(true);
    expect(inv.count(Item.CompositeResin)).toBe(40);
    const b = sim.craftTool(p, Item.Axe, { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope, glue: Item.CompositeResin });
    expect(b.ok).toBe(true);
    expect(sim.items.get(b.key!)!.hardness).toBeCloseTo(sim.items.get(base.key!)!.hardness * 2, 6);
  });
});
