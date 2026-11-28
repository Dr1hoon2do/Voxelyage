import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';
import { Block } from '../src/shared/world/blocks';
import { BlockStateSystem } from '../src/shared/systems/blockStates';
import { baseOf, stampOf } from '../src/shared/gameplay/batch';

function setup() {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
  const p = sim.startNewGame();
  const inv = sim.inventoryOf(p);
  inv.add(Item.Backpack, 1);
  const bx = Math.floor(p.x) + 2, by = Math.floor(p.y), bz = Math.floor(p.z);
  sim.world.setBlock(bx, by, bz, Block.Stove);
  const place = BlockStateSystem.place({ kind: 'world', id: Block.Stove, x: bx, y: by, z: bz, nx: 0, ny: 1, nz: 0, dist: 1 });
  const put = (slot: string, item: number, n: number) => {
    inv.add(item, n);
    const key = inv.allKeys().find((k) => baseOf(k) === item)!;
    return sim.blockStates.transfer(p, place, slot, key, n, 'in');
  };
  const state = () => sim.blockStates.stateAt(place)!;
  return { sim, p, inv, place, put, state };
}
const tick = (sim: Sim, gameHours: number) => {
  const dt = (gameHours * 3600 * sim.clock.dayLength) / 86400;
  const n = Math.ceil(dt / 0.05);
  for (let i = 0; i < n; i++) sim.blockStates.update(dt / n);
};

describe('불과 조리', () => {
  it('불을 붙이려면 부싯돌, 황철석, 연료칸의 불쏘시개가 있어야 한다', () => {
    const { sim, p, inv, place, put } = setup();
    put('fuel', Item.Branch, 4);
    expect(sim.blockStates.act(p, place, 'ignite').text).toContain('부싯돌');
    inv.add(Item.Flint, 1);
    inv.add(Item.Pyrite, 1);
    expect(sim.blockStates.act(p, place, 'ignite').text).toContain('불쏘시개');
    put('fuel', Item.GrassStalk, 3);
    expect(sim.blockStates.act(p, place, 'ignite').ok).toBe(true);
  });

  it('나무 1kg은 30분 타고, 연료가 떨어지면 꺼진다', () => {
    const { sim, p, inv, place, put, state } = setup();
    inv.add(Item.Flint, 1);
    inv.add(Item.Pyrite, 1);
    put('fuel', Item.Branch, 2); // 1kg
    put('fuel', Item.GrassStalk, 3);
    sim.blockStates.act(p, place, 'ignite');
    tick(sim, 0.25);
    expect(state().timers!.lit).toBe(1);
    tick(sim, 0.6);
    expect(state().timers!.lit).toBe(0);
  });

  it('날고기는 500g에 1시간 걸려 구워지고, 만든 시각은 굽는 순간이다', () => {
    const { sim, p, inv, place, put, state } = setup();
    inv.add(Item.Flint, 1);
    inv.add(Item.Pyrite, 1);
    put('fuel', Item.Branch, 6);
    put('fuel', Item.GrassStalk, 3);
    put('cook', Item.RawMeat, 1);
    sim.time = 10 * sim.clock.hourLength;
    sim.blockStates.act(p, place, 'ignite');
    tick(sim, 0.5);
    expect(Object.keys(state().slots.cook).map(Number).some((k) => k % 1000 === Item.CookedMeat)).toBe(false);
    tick(sim, 0.6);
    const keys = Object.keys(state().slots.cook).map(Number);
    expect(keys.some((k) => k % 1000 === Item.CookedMeat)).toBe(true);
    expect(stampOf(keys.find((k) => k % 1000 === Item.CookedMeat)!)).toBeGreaterThanOrEqual(10);
  });

  it('가지를 숯으로 굽는다 (1kg에 300g, 4시간)', () => {
    const { sim, p, inv, place, put, state } = setup();
    inv.add(Item.Flint, 1);
    inv.add(Item.Pyrite, 1);
    put('fuel', Item.Charcoal, 1000);
    put('fuel', Item.GrassStalk, 3);
    put('cook', Item.Branch, 1); // 0.5kg → 숯 150g, 2시간
    sim.blockStates.act(p, place, 'ignite');
    for (let i = 0; i < 3; i++) {
      tick(sim, 0.9);
      put('fuel', Item.Charcoal, 1000); // 연료를 보태야 오래 굽는다
    }
    expect(state().slots.cook[Item.Charcoal]).toBe(150);
  });

  it('날 토기는 6시간 구우면 토기가 된다', () => {
    const { sim, p, inv, place, put, state } = setup();
    inv.add(Item.Flint, 1);
    inv.add(Item.Pyrite, 1);
    put('fuel', Item.Charcoal, 1000);
    put('fuel', Item.GrassStalk, 3);
    put('cook', Item.RawPot, 1);
    sim.blockStates.act(p, place, 'ignite');
    for (let i = 0; i < 8; i++) {
      tick(sim, 0.8);
      put('fuel', Item.Charcoal, 1000);
    }
    expect(state().slots.cook[Item.Pot]).toBe(1);
  });

  it('비를 맞는 불은 꺼진다 (지붕이 있으면 안 꺼진다)', () => {
    const { sim, p, inv, place, put, state } = setup();
    inv.add(Item.Flint, 1);
    inv.add(Item.Pyrite, 1);
    put('fuel', Item.Branch, 6);
    put('fuel', Item.GrassStalk, 3);
    sim.blockStates.act(p, place, 'ignite');
    sim.world.setBlock(place.x, place.y + 2, place.z, Block.Stone); // 지붕
    sim.weather.at = () => ({ clouds: 1, rain: 1, storm: 0, wind: 1, flash: 0 });
    tick(sim, 0.01);
    expect(state().timers!.lit).toBe(1);
    sim.world.setBlock(place.x, place.y + 2, place.z, Block.Air);
    tick(sim, 0.01);
    expect(state().timers!.lit).toBe(0);
  });
});
