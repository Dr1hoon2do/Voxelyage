import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Inventory, Item } from '../src/shared/gameplay/items';
import { CONFIG } from '../src/shared/core/config';
import { RECIPES } from '../src/shared/gameplay/recipes';

const idle = { moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false };
function setup() {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
  const p = sim.startNewGame();
  return { sim, p, inv: sim.inventoryOf(p) };
}

describe('무게 단계', () => {
  it('12kg까지 편하고 넘으면 -20%, 2.5배(30kg) -50%, 4배(48kg) -75%, 5배(60kg)가 최대', () => {
    const inv = new Inventory();
    inv.add(Item.Cloth, 1); // 3kg
    expect(inv.carryLimit()).toBe(12);
    expect(inv.hardLimit()).toBe(60);
    const at = (kg: number) => {
      inv.pockets = { [Item.Dirt]: 0 };
      inv.pockets[Item.Cloth] = 0;
      inv.pockets[Item.Coin] = 0;
      inv.pockets[Item.Cloth] = kg / ITEMS_MASS.cloth;
      return inv;
    };
    const ITEMS_MASS = { cloth: 3 };
    expect(at(12).overloadTier()).toBe(0);
    expect(at(15).overloadTier()).toBe(1);
    expect(at(15).speedMul()).toBe(0.8);
    expect(at(33).overloadTier()).toBe(2);
    expect(at(33).speedMul()).toBe(0.5);
    expect(at(51).overloadTier()).toBe(3);
    expect(at(51).speedMul()).toBe(0.25);
  });

  it('최대 무게를 넘겨 줍지 못하고, 배낭을 메면 한도가 8kg 늘고 안의 무게는 줄어든다', () => {
    const inv = new Inventory();
    const got = inv.add(Item.Stone, 10); // 15kg씩
    expect(got).toBe(4); // 60kg
    const b = new Inventory();
    b.add(Item.Backpack, 1);
    expect(b.carryLimit()).toBe(20);
    expect(b.hardLimit()).toBe(100);
  });

  it('2.5배 이상이면 달리기와 점프를 못 하고, 4배 이상이면 체력이 초당 2% 줄어든다', () => {
    const { sim, p, inv } = setup();
    inv.pockets[Item.Stone] = 3; // 45kg > 30
    const f = sim.vitals.filterInput(p, { ...idle, sprint: true, jump: true });
    expect(f.sprint).toBe(false);
    expect(f.jump).toBe(false);
    inv.pockets[Item.Stone] = 4; // 60kg > 48
    p.health = 100;
    sim.vitals.update(1, [{ p, input: idle }]);
    expect(p.health).toBeLessThan(100 - 100 * CONFIG.inventory.drainPerSec + 1.5); // 2 깎이고 자연 회복이 조금
    expect(p.hurtCause).toBe('무거운 짐');
  });
});

describe('손과 액션바', () => {
  it('액션바 칸을 고르면 그 칸의 아이템을 오른손에 들고, 왼손 칸은 따로 있다', () => {
    const { inv } = setup();
    inv.add(Item.Axe, 1);
    inv.add(Item.Knife, 1);
    inv.add(Item.Flint, 1);
    const axe = inv.keysOf(Item.Axe)[0], knife = inv.keysOf(Item.Knife)[0];
    expect(inv.setHotbar(2, axe)).toBe(true);
    expect(inv.setHotbar(5, knife)).toBe(true);
    expect(inv.setOffhand(Item.Flint)).toBe(true);
    inv.select(2);
    expect(inv.held).toBe(axe);
    inv.select(5);
    expect(inv.held).toBe(knife);
    inv.useHand('left');
    expect(inv.held).toBe(Item.Flint);
    inv.select(2); // 칸을 고르면 오른손으로 돌아온다
    expect(inv.active).toBe('right');
    expect(inv.count(axe)).toBe(1); // 아이템은 가방에 그대로 (칸은 포인터)
  });

  it('같은 아이템은 한 칸에만 놓이고, 없는 아이템이나 가방은 올릴 수 없다', () => {
    const { inv } = setup();
    inv.add(Item.Knife, 1);
    const knife = inv.keysOf(Item.Knife)[0];
    inv.setHotbar(0, knife);
    inv.setHotbar(3, knife); // 옮겨 간다
    expect(inv.hotbar[0]).toBe(0);
    expect(inv.hotbar[3]).toBe(knife);
    inv.setOffhand(knife);
    expect(inv.hotbar[3]).toBe(0);
    expect(inv.off).toBe(knife);
    expect(inv.setHotbar(1, Item.Cannonball)).toBe(false); // 가진 게 없다
    expect(inv.setHotbar(8, knife)).toBe(false); // 칸은 8개
    inv.add(Item.Backpack, 1);
    expect(inv.setHotbar(1, Item.Backpack)).toBe(false);
    expect(inv.slotOf(knife)).toBe('off');
  });

  it('손에 든 도구는 무게의 절반만 느낀다', () => {
    const inv = new Inventory();
    inv.add(Item.Axe, 1); // 2.5kg
    const before = inv.effectiveWeight();
    inv.setHotbar(0, inv.keysOf(Item.Axe)[0]);
    inv.select(0);
    expect(inv.effectiveWeight()).toBeCloseTo(before - 1.25, 6);
  });

  it('칸에 올린 것을 다 쓰면(없어지면) 칸이 비워진다', () => {
    const { inv } = setup();
    inv.add(Item.Axe, 1);
    const axe = inv.keysOf(Item.Axe)[0];
    inv.setHotbar(0, axe);
    inv.select(0);
    inv.destroy(axe);
    expect(inv.held).toBe(0);
    expect(inv.hotbar[0]).toBe(0);
  });

  it('들기는 쓰는 손에 든다: 이미 액션바에 있으면 그 칸을 고르고, 없으면 고른 칸에 올린다', () => {
    const { inv } = setup();
    inv.add(Item.Axe, 1);
    inv.add(Item.Knife, 1);
    const axe = inv.keysOf(Item.Axe)[0], knife = inv.keysOf(Item.Knife)[0];
    inv.setHotbar(4, axe);
    expect(inv.hold(axe)).toBe(true);
    expect(inv.sel).toBe(4);
    expect(inv.hold(knife)).toBe(true);
    expect(inv.hotbar[4]).toBe(knife);
    inv.useHand('left');
    expect(inv.hold(axe)).toBe(true);
    expect(inv.off).toBe(axe);
  });

  it('저장과 불러오기를 거쳐도 액션바와 왼손이 그대로다', () => {
    const { sim, inv } = setup();
    inv.add(Item.Axe, 1);
    inv.add(Item.Knife, 1);
    inv.setHotbar(1, inv.keysOf(Item.Axe)[0]);
    inv.setHotbar(6, inv.keysOf(Item.Knife)[0]);
    inv.select(6);
    inv.setOffhand(Item.Flint);
    const back = Sim.restore(JSON.parse(JSON.stringify(sim.snapshot())), { autoGenerate: true });
    const i2 = back.inventoryOf(back.players[0]);
    expect(i2.hotbar).toEqual(inv.hotbar);
    expect(i2.sel).toBe(6);
    expect(i2.held).toBe(inv.held);
  });

  it('액션바가 생기기 전 저장은 오른손 아이템을 첫 칸으로, 왼손 아이템을 왼손 칸으로 옮긴다', () => {
    const inv = Inventory.from({ pockets: { [Item.Flint]: 1, [Item.Stone]: 1 }, bags: [], held: Item.Stone, slots: { left: Item.Flint, right: Item.Stone, back: 0 }, active: 'right' });
    expect(inv.hotbar[0]).toBe(Item.Stone);
    expect(inv.off).toBe(Item.Flint);
    expect(inv.held).toBe(Item.Stone);
  });
});

describe('줍기와 제작 시간', () => {
  it('바닥 아이템은 명령으로 줍고, 멀면 못 줍고, 무게 한도까지만 든다', () => {
    const { sim, p, inv } = setup();
    const d = sim.spawnDrop(Item.Stone, 10, p.x, p.y + 1, p.z);
    expect(sim.dropSystem.nearby(p)).toHaveLength(1);
    const r = sim.apply(p, { type: 'pickup', drop: d.id });
    expect(r.ok).toBe(true);
    expect(inv.count(Item.Stone)).toBe(4); // 60kg
    expect(sim.drops[0].n).toBe(6);
    const far = sim.spawnDrop(Item.Dirt, 1, p.x + 50, p.y, p.z);
    expect(sim.apply(p, { type: 'pickup', drop: far.id }).ok).toBe(false);
  });

  it('제작 시간을 켜면 시간이 걸리고, 움직이면 끊겨 재료가 그대로다', () => {
    CONFIG.crafting.timed = true;
    const { sim, p, inv } = setup();
    inv.add(Item.GrassStalk, 3);
    const r = RECIPES.find((x) => x.id === 'grass_rope')!;
    expect(sim.apply(p, { type: 'craft', recipe: r.id }).ok).toBe(true);
    for (let i = 0; i < 20; i++) sim.tick(0.05, [idle]);
    expect(sim.crafting.jobOf(p)).toBeDefined();
    expect(inv.count(Item.GrassRope)).toBe(0);
    p.x += 2; // 자리를 벗어난다
    sim.tick(0.05, [idle]);
    expect(sim.crafting.jobOf(p)).toBeUndefined();
    expect(inv.count(Item.GrassStalk)).toBe(3);
    sim.apply(p, { type: 'craft', recipe: r.id });
    for (let i = 0; i < 70; i++) sim.tick(0.05, [idle]);
    expect(inv.count(Item.GrassRope)).toBe(1);
    expect(inv.count(Item.GrassStalk)).toBe(0);
    CONFIG.crafting.timed = false;
  });

  it('기본은 제작에 시간이 걸리지 않는다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.GrassStalk, 3);
    expect(sim.apply(p, { type: 'craft', recipe: 'grass_rope' }).ok).toBe(true);
    expect(inv.count(Item.GrassRope)).toBe(1);
  });
});

describe('바닥 재료로 제작', () => {
  it('가방에 없는 재료도 가까운 바닥에 있으면 쓴다 (먼 것은 못 쓴다)', () => {
    const { sim, p, inv } = setup();
    const r = RECIPES.find((x) => x.id === 'grass_rope')!;
    inv.add(Item.GrassStalk, 1);
    sim.spawnDrop(Item.GrassStalk, 1, p.x + 1, p.y + 1, p.z);
    sim.spawnDrop(Item.GrassStalk, 5, p.x + 30, p.y + 1, p.z); // 먼 곳
    expect(sim.poolCount(p, Item.GrassStalk)).toBe(2);
    expect(sim.canCraftNow(p, r).ok).toBe(false); // 2 < 3
    sim.spawnDrop(Item.GrassStalk, 1, p.x, p.y + 1, p.z + 1);
    expect(sim.canCraftNow(p, r).ok).toBe(true);
    expect(sim.apply(p, { type: 'craft', recipe: r.id }).ok).toBe(true);
    expect(inv.count(Item.GrassRope)).toBe(1);
    expect(inv.count(Item.GrassStalk)).toBe(0);
    expect(sim.drops.filter((d) => d.item === Item.GrassStalk && d.x < p.x + 10).length).toBe(0); // 쓴 바닥 더미는 사라졌다
    expect(sim.drops.some((d) => d.n === 5)).toBe(true); // 먼 더미는 그대로
  });

  it('제작이 실패하면 바닥 재료는 그대로다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Backpack, 1);
    sim.spawnDrop(Item.GrassStalk, 2, p.x + 1, p.y + 1, p.z);
    expect(sim.craft(p, RECIPES.find((x) => x.id === 'grass_rope')!).ok).toBe(false);
    expect(sim.drops.reduce((a, d) => a + (d.item === Item.GrassStalk ? d.n : 0), 0)).toBe(2);
    expect(inv.count(Item.GrassStalk)).toBe(0);
  });

  it('도구 부품도 바닥에서 쓴다', () => {
    const { sim, p, inv } = setup();
    sim.spawnDrop(Item.Flint, 1, p.x + 1, p.y + 1, p.z);
    sim.spawnDrop(Item.Branch, 1, p.x + 1, p.y + 1, p.z);
    inv.add(Item.GrassRope, 1);
    const r = sim.craftTool(p, Item.Axe, { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope });
    expect(r.ok).toBe(true);
    expect(inv.count(Item.Axe)).toBe(1);
    expect(sim.drops.length).toBe(0);
  });
});
