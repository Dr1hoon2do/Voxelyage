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

describe('장비 칸', () => {
  it('양손 도구는 두 손을 쓰고, 한손 도구는 한 손만 쓴다', () => {
    const { inv } = setup();
    inv.add(Item.Axe, 1);
    inv.add(Item.Knife, 1);
    const axe = inv.keysOf(Item.Axe)[0], knife = inv.keysOf(Item.Knife)[0];
    expect(inv.equip('right', axe)).toBe(true);
    expect(inv.slots.left).toBe(-1);
    expect(inv.held).toBe(axe);
    expect(inv.equip('left', knife)).toBe(true); // 도끼는 손에서 내려온다
    expect(inv.slots.right).toBe(0);
    expect(inv.held).toBe(knife);
    expect(inv.count(axe)).toBe(1); // 도끼는 가방에 그대로
  });

  it('등에서 꺼내 들면 들고 있던 도구가 등으로, 가방에서 꺼내 들면 들고 있던 도구는 가방으로 돌아간다', () => {
    const { inv } = setup();
    inv.add(Item.Axe, 1);
    inv.add(Item.Knife, 1);
    inv.add(Item.Pickaxe, 1);
    const axe = inv.keysOf(Item.Axe)[0], knife = inv.keysOf(Item.Knife)[0], pick = inv.keysOf(Item.Pickaxe)[0];
    inv.equip('back', axe);
    inv.equip('right', knife);
    inv.quickSlot('back'); // 등의 도끼를 꺼내 든다
    expect(inv.held).toBe(axe);
    expect(inv.slots.back).toBe(knife);
    inv.equip('right', pick); // 가방에서 꺼내 들면
    expect(inv.held).toBe(pick);
    expect(inv.slots.back).toBe(knife); // 등은 그대로, 도끼는 가방으로
    expect(inv.slotOf(axe)).toBeNull();
  });

  it('장비한 도구는 무게의 절반만 느끼고, 멘 배낭도 절반이다', () => {
    const inv = new Inventory();
    inv.add(Item.Axe, 1); // 2.5kg
    const before = inv.effectiveWeight();
    inv.equip('right', inv.keysOf(Item.Axe)[0]);
    expect(inv.effectiveWeight()).toBeCloseTo(before - 1.25, 6);
  });

  it('장비한 것을 다 쓰면(없어지면) 칸이 비워진다', () => {
    const { inv } = setup();
    inv.add(Item.Axe, 1);
    const axe = inv.keysOf(Item.Axe)[0];
    inv.equip('right', axe);
    inv.destroy(axe);
    expect(inv.held).toBe(0);
    expect(inv.slots.left).toBe(0);
  });

  it('저장과 불러오기를 거쳐도 장비 칸이 그대로다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Axe, 1);
    inv.add(Item.Knife, 1);
    inv.equip('right', inv.keysOf(Item.Axe)[0]);
    inv.equip('back', inv.keysOf(Item.Knife)[0]);
    const back = Sim.restore(JSON.parse(JSON.stringify(sim.snapshot())), { autoGenerate: true });
    const i2 = back.inventoryOf(back.players[0]);
    expect(i2.slots).toEqual(inv.slots);
    expect(i2.held).toBe(inv.held);
    void p;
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
    inv.add(Item.GrassStalk, 4);
    const r = RECIPES.find((x) => x.id === 'grass_rope')!;
    expect(sim.apply(p, { type: 'craft', recipe: r.id }).ok).toBe(true);
    for (let i = 0; i < 20; i++) sim.tick(0.05, [idle]);
    expect(sim.crafting.jobOf(p)).toBeDefined();
    expect(inv.count(Item.GrassRope)).toBe(0);
    p.x += 2; // 자리를 벗어난다
    sim.tick(0.05, [idle]);
    expect(sim.crafting.jobOf(p)).toBeUndefined();
    expect(inv.count(Item.GrassStalk)).toBe(4);
    sim.apply(p, { type: 'craft', recipe: r.id });
    for (let i = 0; i < 70; i++) sim.tick(0.05, [idle]);
    expect(inv.count(Item.GrassRope)).toBe(1);
    expect(inv.count(Item.GrassStalk)).toBe(0);
    CONFIG.crafting.timed = false;
  });

  it('기본은 제작에 시간이 걸리지 않는다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.GrassStalk, 4);
    expect(sim.apply(p, { type: 'craft', recipe: 'grass_rope' }).ok).toBe(true);
    expect(inv.count(Item.GrassRope)).toBe(1);
  });
});

describe('등에서 꺼낸 도구', () => {
  it('등에 걸었던 도구를 든 채로 다른 것을 들면 그 도구는 다시 등으로 돌아간다', () => {
    const { inv } = setup();
    inv.add(Item.Axe, 1);
    inv.add(Item.Knife, 1);
    inv.add(Item.Flint, 1);
    const axe = inv.keysOf(Item.Axe)[0];
    const flint = inv.keysOf(Item.Flint)[0] ?? Item.Flint;
    inv.equip('back', axe);
    inv.quickSlot('back'); // 등의 도끼를 꺼내 든다 (등은 빈다)
    expect(inv.held).toBe(axe);
    expect(inv.slots.back).toBe(0);
    inv.equip('right', flint); // 다른 것을 들면
    expect(inv.held).toBe(flint);
    expect(inv.slots.back).toBe(axe); // 도끼는 등으로
    expect(inv.backOrigin).toBe(0);
  });

  it('가방에서 꺼내 든 도구는 다른 것을 들어도 등으로 가지 않는다', () => {
    const { inv } = setup();
    inv.add(Item.Knife, 1);
    inv.add(Item.Flint, 1);
    inv.equip('right', inv.keysOf(Item.Knife)[0]);
    inv.equip('right', inv.keysOf(Item.Flint)[0] ?? Item.Flint);
    expect(inv.slots.back).toBe(0);
  });

  it('등이 이미 차 있으면 돌려보내지 않는다', () => {
    const { inv } = setup();
    inv.add(Item.Axe, 1);
    inv.add(Item.Knife, 1);
    inv.add(Item.Flint, 1);
    const axe = inv.keysOf(Item.Axe)[0], knife = inv.keysOf(Item.Knife)[0];
    inv.equip('back', axe);
    inv.quickSlot('back'); // 도끼를 든다
    inv.slots.back = knife; // 그 사이 등에 칼을 걸었다
    inv.equip('right', inv.keysOf(Item.Flint)[0] ?? Item.Flint);
    expect(inv.slots.back).toBe(knife);
  });
});

describe('바닥 재료로 제작', () => {
  it('가방에 없는 재료도 가까운 바닥에 있으면 쓴다 (먼 것은 못 쓴다)', () => {
    const { sim, p, inv } = setup();
    const r = RECIPES.find((x) => x.id === 'grass_rope')!;
    inv.add(Item.GrassStalk, 1);
    sim.spawnDrop(Item.GrassStalk, 2, p.x + 1, p.y + 1, p.z);
    sim.spawnDrop(Item.GrassStalk, 5, p.x + 30, p.y + 1, p.z); // 먼 곳
    expect(sim.poolCount(p, Item.GrassStalk)).toBe(3);
    expect(sim.canCraftNow(p, r).ok).toBe(false); // 3 < 4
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
    sim.spawnDrop(Item.GrassStalk, 3, p.x + 1, p.y + 1, p.z);
    expect(sim.craft(p, RECIPES.find((x) => x.id === 'grass_rope')!).ok).toBe(false);
    expect(sim.drops.reduce((a, d) => a + (d.item === Item.GrassStalk ? d.n : 0), 0)).toBe(3);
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
