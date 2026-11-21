import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/blocks';
import { CONFIG } from '../src/shared/config';
import { Inventory, ITEMS, Item, starterKit } from '../src/shared/items';
import { MATERIAL, damagePerSecond, secondsToBreak } from '../src/shared/materials';
import { Ship } from '../src/shared/ship';
import { Sim, type Target } from '../src/shared/sim';
import { World } from '../src/shared/world';

/** 평지: y<=36 돌, 37~39 흙, 그 위 공기 */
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
const flat = () => new Sim(1, { autoGenerate: true, generate: groundGen() });
const target = (x: number, y: number, z: number, id: number, kind: 'world' | 'ship' = 'world', ship?: Ship): Target => ({
  kind, ship, id, x, y, z, nx: 0, ny: 1, nz: 0, dist: 1,
});

describe('작업 시간 (현실 ÷ 40)', () => {
  it('삽으로 흙 한 칸은 약 1분, 맨손은 약 4분', () => {
    expect(secondsToBreak(Block.Dirt, 'shovel')).toBeCloseTo(59.7, 0);
    expect(secondsToBreak(Block.Dirt, 'hand')).toBeGreaterThan(secondsToBreak(Block.Dirt, 'shovel') * 3);
    expect(secondsToBreak(Block.Dirt, 'hand') / 60).toBeGreaterThan(3.5);
  });
  it('곡괭이로 돌 한 칸은 약 3분 20초, 맨손은 사실상 불가능', () => {
    expect(secondsToBreak(Block.Stone, 'pick') / 60).toBeCloseTo(3.3, 0);
    expect(secondsToBreak(Block.Stone, 'hand') / 3600).toBeGreaterThan(2);
  });
  it('도끼로 통나무는 약 10초(20번), 잎은 맨손으로도 몇 초', () => {
    expect(secondsToBreak(Block.Log, 'axe')).toBeCloseTo(10, 0);
    expect(secondsToBreak(Block.Leaves, 'hand')).toBeLessThan(15);
  });
  it('시간 배율을 바꾸면 비례한다', () => {
    const base = secondsToBreak(Block.Dirt, 'shovel');
    CONFIG.work.timeScale = 80;
    expect(secondsToBreak(Block.Dirt, 'shovel')).toBeCloseTo(base / 2, 5);
    CONFIG.work.timeScale = 40;
  });
  it('모든 재료가 부서지면 재료를 낸다', () => {
    for (const id of [Block.Grass, Block.Dirt, Block.Sand, Block.Stone, Block.Planks, Block.Log, Block.Leaves, Block.Sail, Block.Helm, Block.Lamp]) {
      expect(MATERIAL[id]?.yield).toBeDefined();
      expect(damagePerSecond(id, 'hand')).toBeGreaterThan(0);
    }
  });
});

describe('피해 누적', () => {
  it('중간에 멈춰도 피해가 남고, 이어 하면 합쳐진다', () => {
    const sim = flat();
    const p = sim.addPlayer();
    sim.inventories.set(p.id, starterKit());
    sim.inventoryOf(p).held = Item.Shovel;
    const t = target(5, 39, 5, Block.Dirt);
    sim.world.ensureChunk(0, 2, 0);
    for (let i = 0; i < 300; i++) sim.workTarget(p, t, 0.1); // 30초
    const d1 = sim.world.getDamage(5, 39, 5);
    expect(d1).toBeCloseTo(30 / 59.7, 2);
    // 다른 곳을 잠깐 파다가 돌아와도 처음 블록의 피해는 그대로
    for (let i = 0; i < 100; i++) sim.workTarget(p, target(8, 39, 8, Block.Dirt), 0.1);
    expect(sim.world.getDamage(5, 39, 5)).toBeCloseTo(d1, 6);
    for (let i = 0; i < 100; i++) sim.workTarget(p, t, 0.1);
    expect(sim.world.getDamage(5, 39, 5)).toBeCloseTo(40 / 59.7, 2);
  });

  it('삽으로 약 1분 만에 부서지고 흙 2개가 가방에 들어온다', () => {
    const sim = flat();
    const p = sim.addPlayer();
    sim.inventories.set(p.id, starterKit());
    const inv = sim.inventoryOf(p);
    inv.held = Item.Shovel;
    const t = target(5, 39, 5, Block.Dirt);
    sim.world.ensureChunk(0, 2, 0);
    let secs = 0;
    let broken = false;
    while (!broken && secs < 400) {
      broken = sim.workTarget(p, t, 0.1).broken;
      secs += 0.1;
    }
    expect(broken).toBe(true);
    expect(secs).toBeGreaterThan(58);
    expect(secs).toBeLessThan(62);
    expect(sim.world.getBlock(5, 39, 5)).toBe(Block.Air);
    expect(inv.count(Item.Dirt)).toBe(2);
  });

  it('맨손은 같은 블록을 훨씬 오래 판다', () => {
    const sim = flat();
    const p = sim.addPlayer();
    sim.inventoryOf(p).held = 0;
    const t = target(5, 39, 5, Block.Dirt);
    sim.world.ensureChunk(0, 2, 0);
    for (let i = 0; i < 300; i++) sim.workTarget(p, t, 0.1);
    expect(sim.world.getDamage(5, 39, 5)).toBeLessThan(0.15); // 30초에 15% 미만 (삽이면 50%)
  });

  it('블록이 바뀌면 피해는 사라진다', () => {
    const w = new World({ autoGenerate: true, generate: groundGen() });
    w.ensureChunk(0, 2, 0);
    w.addDamage(3, 39, 3, 0.6);
    expect(w.getDamage(3, 39, 3)).toBeCloseTo(0.6);
    w.setBlock(3, 39, 3, Block.Stone);
    expect(w.getDamage(3, 39, 3)).toBe(0);
  });

  it('균열 단계가 바뀔 때만 다시 그리도록 표시하고, 언로드해도 피해가 유지된다', () => {
    const w = new World({ autoGenerate: true, generate: groundGen() });
    const c = w.ensureChunk(0, 2, 0)!;
    w.touched.clear();
    w.addDamage(3, 39, 3, 0.01);
    expect(w.touched.size).toBe(0); // 1/8 단계 미만: 다시 그리지 않는다
    w.addDamage(3, 39, 3, 0.2);
    expect(w.touched.has(c)).toBe(true);
    w.unload(c);
    expect(w.chunks.size).toBe(0);
    w.ensureChunk(0, 2, 0);
    expect(w.getDamage(3, 39, 3)).toBeCloseTo(0.21, 5);
    // 저장 목록에는 피해가 있는 청크만, 피해가 없어지면 null
    expect(w.takeDamageDirty().some(([, d]) => d !== null)).toBe(true);
    w.setBlock(3, 39, 3, 0);
    expect(w.takeDamageDirty().every(([, d]) => d === null)).toBe(true);
  });

  it('선박 블록도 피해가 쌓이고, 저장·불러오기와 조립에서 유지된다', () => {
    const sim = flat();
    const p = sim.addPlayer();
    sim.inventories.set(p.id, starterKit());
    sim.inventoryOf(p).held = Item.Axe;
    const ship = new Ship(9);
    ship.body.setBlock(0, 0, 0, Block.Planks);
    ship.body.setBlock(1, 0, 0, Block.Helm);
    ship.placeAt(0, 45, 0);
    const t = target(0, 0, 0, Block.Planks, 'ship', ship);
    for (let i = 0; i < 50; i++) sim.workTarget(p, t, 0.1); // 5초 / 6.7초
    const d = ship.body.getDamage(0, 0, 0);
    expect(d).toBeCloseTo(5 / 6.67, 2);
    const copy = Ship.deserialize(ship.serialize());
    expect(copy.body.getDamage(0, 0, 0)).toBeCloseTo(d, 6);
    // 월드에서 조립될 때 피해도 따라간다
    sim.world.ensureChunk(0, 2, 0);
    sim.world.setBlock(2, 41, 2, Block.Planks);
    sim.world.setBlock(3, 41, 2, Block.Helm);
    sim.world.addDamage(2, 41, 2, 0.4);
    const res = sim.interactHelm(p, target(3, 41, 2, Block.Helm));
    expect(res.type).toBe('assembled');
    const made = sim.ships[sim.ships.length - 1];
    expect(made.body.getDamage(-1, 0, 0)).toBeCloseTo(0.4, 5);
  });
});

describe('무게 소지', () => {
  it('시작 키트: 도구는 주머니, 재료는 착용한 배낭에 담긴다', () => {
    const inv = starterKit();
    expect(inv.worn()?.item).toBe(Item.Backpack);
    expect(inv.pockets[Item.Shovel]).toBe(1);
    expect(Object.keys(inv.worn()!.contents)).toHaveLength(0); // 빈 배낭
    expect(inv.speedMul()).toBe(1);
  });

  it('착용한 가방 안의 물건은 감소율만큼만 무게가 된다', () => {
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    inv.add(Item.Stone, 3); // 45kg
    const worn = inv.effectiveWeight();
    expect(worn).toBeCloseTo(1.5 + 45 * (1 - 0.45), 5);
    inv.unwear();
    expect(inv.effectiveWeight()).toBeCloseTo(1.5 + 45, 5); // 벗으면 전부 무겁다
  });

  it('질량에 비례하고 종류 수와 상관없다', () => {
    const a = new Inventory();
    a.add(Item.Backpack, 1);
    a.add(Item.Stone, 2); // 30kg
    const b = new Inventory();
    b.add(Item.Backpack, 1);
    b.add(Item.Plank, 1); // 18
    b.add(Item.Cloth, 4); // 12
    expect(a.effectiveWeight()).toBeCloseTo(b.effectiveWeight(), 5);
  });

  it('용량을 넘기면 담기지 않고, 일부만 담기기도 한다', () => {
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    expect(inv.add(Item.Log, 1)).toBe(1); // 40kg: 배낭(50)
    expect(inv.add(Item.Log, 1)).toBe(0 + (inv.room(Item.Log) > 0 ? 1 : 0)); // 남은 용량에 맞게
    const full = new Inventory();
    full.add(Item.Backpack, 1);
    expect(full.add(Item.Stone, 100)).toBeLessThan(100);
    expect(full.addAll([[Item.Stone, 100]])).toBe(false);
    expect(full.count(Item.Stone)).toBeLessThan(5); // 실패하면 아무것도 바뀌지 않는다
  });

  it('무거울수록 느려지고 점프가 낮아진다', () => {
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    const light = inv.speedMul();
    inv.add(Item.Stone, 3);
    inv.unwear();
    inv.pockets[Item.Stone] = 0;
    inv.add(Item.Stone, 0);
    expect(light).toBe(1);
    inv.bags[0].contents[Item.Stone] = 3; // 벗은 배낭에 45kg
    expect(inv.speedMul()).toBeLessThan(0.95);
    expect(inv.speedMul()).toBeGreaterThan(0.35);
    expect(inv.jumpMul()).toBeLessThan(1);
  });

  it('짐이 꽉 차면 블록이 99.5%에서 멈추고, 비우면 마저 부서진다', () => {
    const sim = flat();
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer();
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    inv.add(Item.Log, 1); // 40kg
    inv.pockets[Item.Dirt] = 0;
    sim.inventories.set(p.id, inv);
    inv.add(Item.Shovel, 1);
    inv.held = Item.Shovel;
    // 용량: 배낭 50 (로그 40 → 10 남음), 주머니 12 (삽 3 → 9 남음): 흙 2개(36kg)는 안 들어간다
    const t = target(5, 39, 5, Block.Dirt);
    let blocked = false;
    for (let i = 0; i < 2500 && !sim.workTarget(p, t, 0.1).broken; i++) {
      if (sim.world.getDamage(5, 39, 5) >= 0.99) {
        blocked = true;
        break;
      }
    }
    expect(blocked).toBe(true);
    expect(sim.world.getBlock(5, 39, 5)).toBe(Block.Dirt);
    let again = false;
    for (let i = 0; i < 20; i++) again = sim.workTarget(p, t, 0.1).blocked || again; // 99.5%에서 더 오르지 않는다
    expect(again).toBe(true);
    expect(sim.world.getDamage(5, 39, 5)).toBeLessThan(1);
    inv.remove(Item.Log, 1); // 비운다
    expect(sim.workTarget(p, t, 0.1).broken).toBe(true);
    expect(inv.count(Item.Dirt)).toBe(2);
  });

  it('재료를 놓으면 필요한 개수만큼 줄고, 부족하면 못 놓는다', () => {
    const sim = flat();
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(0.5, 41, 0.5);
    const inv = starterKit();
    inv.add(Item.Plank, 2);
    sim.inventories.set(p.id, inv);
    inv.held = Item.Plank;
    const t = target(5, 39, 5, Block.Dirt); // 위(ny=1)에 놓는다
    expect(sim.placeHeld(p, t)).toBe('ok');
    expect(sim.world.getBlock(5, 40, 5)).toBe(Block.Planks);
    expect(inv.count(Item.Plank)).toBe(1);
    inv.held = Item.Stone;
    expect(sim.placeHeld(p, t)).toBe('short');
    inv.held = 0;
    expect(sim.placeHeld(p, t)).toBe('noitem');
    inv.add(Item.Stone, 1);
    inv.held = Item.Stone;
    expect(sim.placeHeld(p, target(5, 39, 5, Block.Dirt))).toBe('short'); // 돌은 2개 필요
    expect(ITEMS[Item.Stone].perBlock).toBe(2);
  });

  it('인벤토리가 저장·복원된다', () => {
    const sim = flat();
    const p = sim.addPlayer();
    sim.inventories.set(p.id, starterKit());
    sim.inventoryOf(p).add(Item.Plank, 2);
    const copy = Sim.restore(JSON.parse(JSON.stringify(sim.snapshot())), { autoGenerate: true });
    const inv = copy.inventories.get(p.id)!;
    expect(inv.worn()!.contents[Item.Plank]).toBe(2);
    expect(inv.held).toBe(Item.Axe);
  });
});
