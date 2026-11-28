import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { CONFIG } from '../src/shared/core/config';
import { Item } from '../src/shared/gameplay/items';
import { Block } from '../src/shared/world/blocks';
import { migrateSnapshot, SAVE_VERSION } from '../src/shared/saveFormat';

const S = CONFIG.survival;
function setup() {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
  const p = sim.startNewGame();
  return { sim, p, inv: sim.inventoryOf(p) };
}

describe('갈증', () => {
  it('하루에 1000ml 줄고, 2.5일이면 0이 된다', () => {
    const { sim, p } = setup();
    sim.thirst.update(sim.clock.dayLength);
    expect(p.thirst).toBeCloseTo(1 - S.thirstDayMl / S.thirstMaxMl, 6);
    sim.thirst.update(sim.clock.dayLength * 2);
    expect(p.thirst).toBe(0);
  });

  it('뒤 막대 구간부터 디버프, 0%에서 더 크고, 허기와 합산된다', () => {
    const { sim, p } = setup();
    expect(sim.thirst.debuffMul(p)).toBe(1);
    p.thirst = 0.39;
    expect(sim.thirst.debuffMul(p)).toBeCloseTo(0.9, 9);
    p.thirst = 0;
    expect(sim.thirst.debuffMul(p)).toBeCloseTo(0.8, 9);
    p.hunger = 0.1;
    expect(sim.thirst.debuffMul(p)).toBeCloseTo(0.7, 9);
  });

  it('물통에 물을 채우고 초당 100ml로 마신다', () => {
    const { sim, p, inv } = setup();
    // 물 칸을 눈앞에 만든다
    const wx = Math.floor(p.x), wz = Math.floor(p.z) + 2, wy = Math.floor(p.y + 1.62);
    sim.world.ensureChunk(wx >> 4, wy >> 4, wz >> 4);
    sim.world.setBlock(wx, wy, wz, Block.Water);
    sim.gen.isFreshColumn = () => true; // 이 물은 민물
    inv.add(Item.BambooCanteen, 1);
    inv.held = inv.keysOf(Item.BambooCanteen)[0];
    const dir: [number, number, number] = [0, 0, 1];
    expect(sim.fillHeld(p, dir).ok).toBe(true);
    const key = inv.held;
    expect(sim.items.get(key)!.fluid!.ml).toBe(250);
    p.thirst = 0.5;
    expect(sim.drink(p, dir, 1).ok).toBe(true);
    expect(p.thirst).toBeCloseTo(0.5 + 100 / S.thirstMaxMl, 6);
    expect(sim.items.get(key)!.fluid!.ml).toBeCloseTo(150, 6);
  });

  it('바닷물은 수분이 반만 차고, 250ml마다 상태이상이 한 단계 쌓여 수분이 더 빨리 준다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.BambooCanteen, 1);
    const key = inv.keysOf(Item.BambooCanteen)[0];
    inv.held = key;
    sim.items.get(key)!.fluid = { kind: 'salt', ml: 250 };
    p.thirst = 0.5;
    sim.drink(p, [0, 0, 1], 2.5);
    expect(p.thirst).toBeCloseTo(0.5 + 125 / S.thirstMaxMl, 6);
    expect(p.saltStage).toBe(1);
    const before = p.thirst;
    sim.thirst.update(10);
    const drop = before - p.thirst;
    expect(drop).toBeCloseTo((S.thirstDayMl / S.thirstMaxMl / sim.clock.dayLength) * 10 * 1.2, 9);
    sim.thirst.update(S.saltStageSec + 1);
    expect(p.saltStage).toBe(0);
  });

  it('코코넛은 허기와 수분을 함께 채운다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Coconut, 1);
    inv.held = Item.Coconut;
    p.hunger = 0.5;
    p.thirst = 0.5;
    expect(sim.eat(p).ok).toBe(true);
    expect(p.thirst).toBeGreaterThan(0.6);
  });

  it('수분이 0이면 체력이 하루에 100 줄어든다', () => {
    const { sim, p } = setup();
    p.thirst = 0;
    p.health = 100;
    sim.vitals.update(sim.clock.dayLength / 2, [{ p, input: { moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false } }]);
    expect(p.health).toBeCloseTo(50, 3);
    expect(p.hurtCause).toBe('갈증');
  });

  it('이전 저장(12)을 올리면 수분이 가득이다', () => {
    const old = { v: 12, players: [{ hunger: 0.5 }], entities: [] };
    const up = migrateSnapshot<{ v: number; players: { thirst: number }[] }>(old);
    expect(up.v).toBe(SAVE_VERSION);
    expect(up.players[0].thirst).toBe(1);
  });
});
