import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';
import { SPECIES } from '../src/shared/entity/landAnimal';
import { RECIPES } from '../src/shared/gameplay/recipes';

function setup() {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
  const p = sim.startNewGame();
  sim.fauna.auto = false;
  return { sim, p, inv: sim.inventoryOf(p) };
}
const run = (sim: Sim, sec: number) => {
  for (let i = 0; i < sec * 20; i++) sim.tick(0.05, [{ moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false }]);
};
const dropsOf = (sim: Sim, item: number) => sim.drops.filter((d) => d.item % 1000 === item).reduce((a, d) => a + d.n, 0);

describe('사냥', () => {
  it('멧돼지는 가까이 가면 달려들어 문다', () => {
    const { sim, p } = setup();
    const b = sim.fauna.spawnLandAt('boar', p.x, p.y, p.z + 6);
    p.health = 100;
    run(sim, 6);
    expect(Math.hypot(b.x - p.x, b.z - p.z)).toBeLessThan(2);
    expect(p.health).toBeLessThan(100);
    expect(p.hurtCause).toBe('멧돼지');
  });

  it('닭과 소는 사람이 다가오면 도망간다', () => {
    const { sim, p } = setup();
    const c = sim.fauna.spawnLandAt('cow', p.x, p.y, p.z + 4);
    const d0 = Math.hypot(c.x - p.x, c.z - p.z);
    run(sim, 4);
    expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeGreaterThan(d0 + 2);
    expect(p.health).toBe(100);
  });

  it('칼이 없으면 고기만, 칼이 있으면 가죽과 뼈도 나온다', () => {
    const a = setup();
    const cow = a.sim.fauna.spawnLandAt('cow', a.p.x, a.p.y, a.p.z + 3);
    cow.takeDamage(999, a.sim, 'player', a.p.id);
    expect(dropsOf(a.sim, Item.RawMeat)).toBe(SPECIES.cow.meat);
    expect(dropsOf(a.sim, Item.Hide)).toBe(0);
    const b = setup();
    b.inv.add(Item.Knife, 1);
    const cow2 = b.sim.fauna.spawnLandAt('cow', b.p.x, b.p.y, b.p.z + 3);
    cow2.takeDamage(999, b.sim, 'player', b.p.id);
    expect(dropsOf(b.sim, Item.Hide)).toBe(SPECIES.cow.hide);
    expect(dropsOf(b.sim, Item.Bone)).toBe(SPECIES.cow.bone);
  });

  it('작살은 찌르면 길게 닿고 날이 닳고, 던지면 맞은 자리에 떨어져 줍는다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Flint, 1);
    inv.add(Item.Branch, 1);
    inv.add(Item.GrassRope, 1);
    expect(sim.craftTool(p, Item.Spear, { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope }).ok).toBe(true);
    const key = inv.keysOf(Item.Spear)[0];
    inv.held = key;
    const hp0 = sim.items.get(key)!.durability;
    const boar = sim.fauna.spawnLandAt('boar', p.x, p.y, p.z - 3); // 정면(-z), 짧은 칼 거리 밖
    boar.yaw = 0;
    expect(sim.attack(p, 0, -0.3, -0.954).hit).toBe(true);
    expect(boar.health).toBeLessThan(SPECIES.boar.hp);
    expect(sim.items.get(key)!.durability).toBeLessThan(hp0);
    p.swingCd = 0;
    const before = boar.health;
    const r = sim.combat.throwSpear(p, 0, -0.3, -0.954);
    expect(r.ok).toBe(true);
    expect(boar.health).toBeLessThan(before);
    expect(inv.count(key)).toBe(0);
    expect(sim.drops.some((d) => d.item === key)).toBe(true);
  });

  it('가죽 물통과 뼈 막대를 만든다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Backpack, 1);
    inv.add(Item.Knife, 1);
    inv.add(Item.Hide, 1);
    inv.add(Item.GrassRope, 1);
    inv.add(Item.Bone, 2);
    expect(sim.craft(p, RECIPES.find((r) => r.id === 'leather_flask')!).ok).toBe(true);
    expect(sim.craft(p, RECIPES.find((r) => r.id === 'bone_rod')!).ok).toBe(true);
    expect(inv.count(Item.LeatherFlask)).toBe(1);
    expect(inv.count(Item.BoneRod)).toBe(1);
  });
});

describe('공격 속도와 넉백', () => {
  it('휘두르는 시간마다 이어서 때리면 거절 없이 매번 맞는다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Knife, 1);
    inv.held = inv.keysOf(Item.Knife)[0];
    const cow = sim.fauna.spawnLandAt('cow', p.x, p.y, p.z - 2);
    let hits = 0;
    for (let i = 0; i < 4; i++) {
      if (sim.attack(p, 0, -0.3, -0.954).hit) hits++;
      run(sim, 0.45); // 칼 한 번 휘두르는 시간
      cow.x = p.x; cow.z = p.z - 2; // 밀려난 것을 되돌려 놓는다
    }
    expect(hits).toBe(4);
  });

  it('맞으면 뒤로 밀리고, 가벼운 동물이 더 많이 밀린다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Knife, 1);
    inv.held = inv.keysOf(Item.Knife)[0];
    const chicken = sim.fauna.spawnLandAt('chicken', p.x, p.y, p.z - 1.5);
    const cow = sim.fauna.spawnLandAt('cow', p.x - 1.5, p.y, p.z - 1.5);
    const dist = (e: { z: number }) => Math.abs(e.z - (p.z - 1.5));
    chicken.knockback(0, -1, 1);
    cow.knockback(0, -1, 1);
    run(sim, 0.6);
    expect(dist(chicken)).toBeGreaterThan(dist(cow));
    expect(dist(cow)).toBeGreaterThan(0.1);
  });
});
