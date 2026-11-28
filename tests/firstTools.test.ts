import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';
import { RECIPES } from '../src/shared/gameplay/recipes';
import { Block } from '../src/shared/world/blocks';

const rec = (id: string) => RECIPES.find((r) => r.id === id)!;

describe('첫 도구 루프', () => {
  it('맨손으로 시작해서 풀 로프, 부싯돌, 나뭇가지로 도끼를 만들고, 그 도끼로 판자를 켠다', () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
    const p = sim.startNewGame();
    const inv = sim.inventoryOf(p);
    expect(inv.holdable()).toHaveLength(0);
    inv.add(Item.GrassStalk, 4);
    expect(sim.craft(p, rec('grass_rope')).ok).toBe(true);
    expect(inv.count(Item.GrassRope)).toBe(1);
    inv.add(Item.Nettle, 3);
    expect(sim.craft(p, rec('nettle_rope')).ok).toBe(true);
    expect(inv.count(Item.NettleRope)).toBe(1);
    inv.add(Item.GrassStalk, 24);
    for (let i = 0; i < 6; i++) sim.craft(p, rec('grass_rope'));
    expect(sim.craft(p, rec('backpack')).ok).toBe(true); // 통나무는 배낭이 있어야 든다
    inv.add(Item.Flint, 1);
    inv.add(Item.Branch, 1);
    inv.add(Item.PineLog, 1);
    const c = sim.craft(p, rec('plank_pine'));
    expect(c.ok).toBe(false);
    expect(!c.ok && c.reason).toBe('tool');
    expect(sim.craftTool(p, Item.Axe, { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope }).ok).toBe(true);
    expect(sim.craft(p, rec('plank_pine')).ok).toBe(true);
    expect(inv.count(Item.PinePlank)).toBe(2);
  });

  it('잎을 부수면 나뭇가지가 가끔 나온다', () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
    let got = 0;
    for (let i = 0; i < 400; i++) {
      sim.time += 0.37;
      sim.dropSystem.nextId += 7;
      sim.dropSystem.spawnYield(Block.Leaves, undefined, 0, 80, 0);
    }
    for (const d of sim.dropSystem.list) if (d.item === Item.Branch) got += d.n;
    expect(got).toBeGreaterThan(10);
    expect(got).toBeLessThan(80);
  });
});
