import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { Inventory, Item, starterKit } from '../src/shared/gameplay/items';
import { SWING_TIME, damagePerSwing, secondsToBreak } from '../src/shared/world/materials';
import { emptyInput } from '../src/shared/player';
import { Ship } from '../src/shared/ships/ship';
import { Sim, type Target } from '../src/shared/sim';

const groundGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const y = cy * 16 + ly;
        d[lx + (lz << 4) + (ly << 8)] = y <= 36 ? Block.Stone : y <= 39 ? Block.Dirt : 0;
      }
  return d;
};
const flat = () => {
  const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
  sim.world.ensureChunk(0, 2, 0);
  const p = sim.addPlayer(5.5, 40, 5.5);
  sim.inventories.set(p.id, starterKit());
  return { sim, p, inv: sim.inventoryOf(p) };
};
const T = (x: number, y: number, z: number, id: number, kind: 'world' | 'ship' = 'world', ship?: Ship): Target => ({
  kind, ship, id, x, y, z, nx: 0, ny: 1, nz: 0, dist: 1,
});
/** 쿨다운을 기다린 뒤 한 번 내려친다. 지난 게임 시간(초)과 결과를 돌려준다 */
function swingUntilBroken(sim: Sim, p: ReturnType<Sim['addPlayer']>, t: Target, max = 5000) {
  let swings = 0;
  let broken = false;
  while (!broken && swings < max) {
    p.swingCd = 0; p.stamina = 100;
    const r = sim.swingHit(p, t);
    swings++;
    broken = r.broken;
  }
  return { swings, broken };
}

describe('공격 모션 (스윙)', () => {
  it('휘두르는 시간이 도구마다 다르고, 한 번의 피해는 초당 피해 × 휘두르는 시간이다', () => {
    expect(SWING_TIME.axe).toBeLessThan(SWING_TIME.pick);
    for (const [id, cls] of [[Block.Dirt, 'shovel'], [Block.Planks, 'axe'], [Block.Stone, 'pick']] as const) {
      expect(damagePerSwing(id, cls)).toBeCloseTo(SWING_TIME[cls] / secondsToBreak(id, cls), 10);
    }
  });

  it('삽으로 흙 한 칸: 약 92번 휘둘러 약 1분', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Shovel;
    const { swings, broken } = swingUntilBroken(sim, p, T(5, 39, 5, Block.Dirt));
    expect(broken).toBe(true);
    expect(swings * SWING_TIME.shovel).toBeGreaterThan(58);
    expect(swings * SWING_TIME.shovel).toBeLessThan(62);
    expect(swings).toBeGreaterThan(88);
    expect(swings).toBeLessThan(96);
    expect(sim.world.getBlock(5, 39, 5)).toBe(Block.Air);
    expect(inv.count(Item.Dirt)).toBe(0);
    sim.collectDrops(p);
    expect(inv.count(Item.Dirt)).toBe(2);
  });

  it('도끼로 통나무는 20번 (나무 체력 기준)', () => {
    const a = flat();
    a.inv.held = Item.Axe;
    a.sim.world.setBlock(5, 40, 5, Block.Log);
    const n = swingUntilBroken(a.sim, a.p, T(5, 40, 5, Block.Log)).swings;
    expect(n).toBeGreaterThanOrEqual(20);
    expect(n).toBeLessThanOrEqual(21);
  });

  it('도끼로 판자는 14번, 맨손은 훨씬 많이', () => {
    const a = flat();
    a.inv.held = Item.Axe;
    a.sim.world.setBlock(5, 40, 5, Block.Planks);
    const axe = swingUntilBroken(a.sim, a.p, T(5, 40, 5, Block.Planks)).swings;
    expect(axe).toBeGreaterThanOrEqual(13); // 피해는 Float32 로 저장되어 13 또는 14
    expect(axe).toBeLessThanOrEqual(14);
    const b = flat();
    b.inv.held = 0;
    b.sim.world.setBlock(5, 40, 5, Block.Planks);
    const hand = swingUntilBroken(b.sim, b.p, T(5, 40, 5, Block.Planks)).swings;
    expect(hand).toBeGreaterThan(axe * 6);
  });

  it('쿨다운 중의 타격은 무시되고, 시간이 지나면 다시 칠 수 있다', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Shovel;
    const t = T(5, 39, 5, Block.Dirt);
    const first = sim.swingHit(p, t);
    expect(first.ok).toBe(true);
    const d1 = sim.world.getDamage(5, 39, 5);
    expect(d1).toBeCloseTo(damagePerSwing(Block.Dirt, 'shovel'), 5);
    expect(sim.swingHit(p, t).ok).toBe(false); // 바로 또 치기: 무시
    expect(sim.world.getDamage(5, 39, 5)).toBeCloseTo(d1, 10);
    for (let i = 0; i < Math.round(SWING_TIME.shovel / TICK_DT) + 2; i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(sim.swingHit(p, t).ok).toBe(true);
    expect(sim.world.getDamage(5, 39, 5)).toBeCloseTo(d1 * 2, 5);
  });

  it('피해는 타격마다 쌓이고, 다른 블록을 치다 와도 처음 블록의 피해가 남는다', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Shovel;
    for (let i = 0; i < 60; i++) {
      p.swingCd = 0; p.stamina = 100;
      sim.swingHit(p, T(5, 39, 5, Block.Dirt));
    }
    const d = sim.world.getDamage(5, 39, 5);
    expect(d).toBeCloseTo(60 * damagePerSwing(Block.Dirt, 'shovel'), 5);
    for (let i = 0; i < 40; i++) {
      p.swingCd = 0; p.stamina = 100;
      sim.swingHit(p, T(8, 39, 8, Block.Dirt));
    }
    expect(sim.world.getDamage(5, 39, 5)).toBeCloseTo(d, 10);
    expect(sim.world.getDamage(8, 39, 8)).toBeCloseTo(40 * damagePerSwing(Block.Dirt, 'shovel'), 5);
  });

  it('선박 블록도 같은 방식으로 때린다', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Axe;
    const ship = new Ship(3);
    ship.body.setBlock(0, 0, 0, Block.Planks);
    ship.body.setBlock(1, 0, 0, Block.Planks);
    ship.placeAt(5, 45, 5);
    sim.ships.push(ship);
    const t = T(0, 0, 0, Block.Planks, 'ship', ship);
    for (let i = 0; i < 8; i++) {
      p.swingCd = 0; p.stamina = 100;
      sim.swingHit(p, t);
    }
    expect(ship.body.getDamage(0, 0, 0)).toBeCloseTo(8 / 13.33, 3);
  });

  it('짐이 꽉 차 있어도 마지막 타격에서 부서지고, 재료는 바닥에 더미로 남는다', () => {
    const { sim, p } = flat();
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    inv.add(Item.Log, 1);
    inv.add(Item.Shovel, 1);
    inv.held = Item.Shovel;
    sim.inventories.set(p.id, inv);
    const t = T(5, 39, 5, Block.Dirt);
    let broken = false;
    for (let i = 0; i < 400 && !broken; i++) {
      p.swingCd = 0; p.stamina = 100;
      const r = sim.swingHit(p, t);
      expect(r.blocked).toBe(false);
      broken = r.broken;
    }
    expect(broken).toBe(true);
    expect(sim.world.getBlock(5, 39, 5)).toBe(Block.Air);
    expect(sim.drops[0].item).toBe(Item.Dirt);
  });
});
