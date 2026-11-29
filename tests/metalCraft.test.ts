import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';
import { Block } from '../src/shared/world/blocks';
import { RECIPES } from '../src/shared/gameplay/recipes';
import { PARTS } from '../src/shared/gameplay/toolParts';
import { itemCategory } from '../src/shared/gameplay/itemCategories';
import { Merchant } from '../src/shared/npc/merchant';
import { NPC_KINDS } from '../src/shared/npc/kinds';

function setup() {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
  const p = sim.startNewGame();
  const inv = sim.inventoryOf(p);
  inv.add(Item.Backpack, 1);
  return { sim, p, inv };
}
const recipe = (id: string) => RECIPES.find((r) => r.id === id)!;

describe('금속과 무기 제작', () => {
  it('대장간은 맨손으로 쌓고, 광석 녹이기는 대장간 가까이에서만 된다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.CopperOre, 4);
    inv.add(Item.Charcoal, 300);
    expect(sim.canCraftNow(p, recipe('copper_ingot')).ok).toBe(false);
    expect(recipe('forge').station).toBe('hand');
    sim.world.setBlock(Math.floor(p.x) + 1, Math.floor(p.y), Math.floor(p.z), Block.Forge);
    expect(sim.canCraftNow(p, recipe('copper_ingot')).ok).toBe(true);
    expect(sim.craft(p, recipe('copper_ingot')).ok).toBe(true);
    expect(inv.count(Item.CopperIngot)).toBe(1);
    expect(inv.count(Item.CopperOre)).toBe(2);
  });

  it('철 주괴로 커틀러스와 권총, 포탄, 탄환, 대포를 만든다', () => {
    const { sim, p, inv } = setup();
    sim.world.setBlock(Math.floor(p.x) + 1, Math.floor(p.y), Math.floor(p.z), Block.Forge);
    inv.add(Item.IronIngot, 20);
    inv.add(Item.Plank, 6);
    inv.add(Item.Flint, 2);
    for (const id of ['cutlass', 'pistol', 'cannonball', 'bullet', 'cannon']) expect(sim.craft(p, recipe(id)).ok, id).toBe(true);
    expect(inv.count(Item.Cutlass)).toBe(1);
    expect(inv.count(Item.Pistol)).toBe(1);
    expect(inv.count(Item.Cannonball)).toBe(1);
    expect(inv.count(Item.Bullet)).toBe(8);
    expect(inv.count(Item.Cannon)).toBe(1);
    expect(inv.count(Item.IronIngot)).toBe(20 - 2 - 3 - 2 - 1 - 8);
  });

  it('화약, 활, 화살, 통은 맨손으로 만든다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.CharcoalPowder, 40);
    inv.add(Item.Sulfur, 2);
    inv.add(Item.Salt, 2);
    inv.add(Item.Branch, 6);
    inv.add(Item.GrassRope, 6);
    inv.add(Item.Flint, 2);
    expect(sim.craft(p, recipe('gunpowder')).ok).toBe(true);
    expect(inv.count(Item.Gunpowder)).toBe(3);
    expect(sim.craft(p, recipe('bow')).ok).toBe(true);
    expect(sim.craft(p, recipe('arrow')).ok).toBe(true);
    expect(inv.count(Item.Arrow)).toBe(3);
    expect(RECIPES.some((r) => r.output[0] === Item.Barrel)).toBe(true);
  });

  it('구리, 흑요석, 철 주괴는 도구 머리가 되고 부싯돌보다 세다', () => {
    const flint = PARTS[Item.Flint].damage ?? 0;
    expect(PARTS[Item.CopperIngot].damage).toBeGreaterThan(flint);
    expect(PARTS[Item.Obsidian].slot).toBe('head');
    expect(PARTS[Item.IronIngot].hardness).toBeGreaterThan(PARTS[Item.CopperIngot].hardness ?? 0);
  });

  it('활은 화살을 쓰는 원거리 무기다', async () => {
    const { ITEMS } = await import('../src/shared/gameplay/items');
    expect(ITEMS[Item.Bow].weapon?.ammo).toBe(Item.Arrow);
    expect(itemCategory(Item.Bow)).toBe('tool');
    expect(itemCategory(Item.Forge)).toBe('device');
  });

  it('해군 장교만 해적 표식을 사 주고 항구 상인은 사지 않는다', () => {
    const navy = new Merchant(NPC_KINDS.navy_officer.merchant!, 0);
    const port = new Merchant(NPC_KINDS.merchant.merchant!, 0);
    expect(navy.sellPrice(Item.PirateMark, 0)).toBeGreaterThan(0);
    expect(navy.sellPrice(Item.Stone, 0)).toBe(0);
    expect(port.sellPrice(Item.Stone, 0)).toBeGreaterThan(0);
  });

  it('바이옴 특산 블록을 캐면 아이템이 나온다', async () => {
    const { MATERIAL } = await import('../src/shared/world/materials');
    expect(MATERIAL[Block.CopperOre]!.yield![0]).toBe(Item.CopperOre);
    expect(MATERIAL[Block.IronOre]!.yield![0]).toBe(Item.IronOre);
    expect(MATERIAL[Block.Sulfur]!.yield![0]).toBe(Item.Sulfur);
    expect(MATERIAL[Block.Coral]!.bonus![0]).toBe(Item.Pearl);
    expect(MATERIAL[Block.SpiceBush]!.yield![0]).toBe(Item.Spice);
    expect(MATERIAL[Block.TreasureChest]!.yield![0]).toBe(Item.Coin);
  });
});
