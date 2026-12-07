import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { Inventory, ITEMS, Item, starterKit } from '../src/shared/gameplay/items';
import { baseOf } from '../src/shared/gameplay/batch';
import { MATERIAL, SWING_TIME, damagePerSecond, damagePerSwing, secondsToBreak, swingsToBreak } from '../src/shared/world/materials';
import { Ship } from '../src/shared/ships/ship';
import { Sim, type Target } from '../src/shared/sim';
import { World } from '../src/shared/world/world';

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

describe('작업 시간 (타격 횟수 × 휘두르는 시간)', () => {
  it('삽으로 흙 한 칸은 10번, 맨손은 150번', () => {
    expect(swingsToBreak(Block.Dirt, 'shovel')).toBe(10);
    expect(secondsToBreak(Block.Dirt, 'shovel')).toBeCloseTo(10 * SWING_TIME.shovel, 5);
    expect(swingsToBreak(Block.Dirt, 'hand')).toBe(150);
  });
  it('임시 곡괭이로 돌 한 칸은 60번, 맨손은 경도 때문에 상처도 못 낸다', () => {
    expect(swingsToBreak(Block.Stone, 'pick')).toBe(60);
    expect(damagePerSwing(Block.Stone, 'hand')).toBe(0);
    expect(secondsToBreak(Block.Stone, 'hand')).toBe(Infinity);
  });
  it('도끼로 통나무는 17번(8.5초), 맨손으로는 못 벤다. 잎은 맨손으로 4번', () => {
    expect(swingsToBreak(Block.Log, 'axe')).toBe(17);
    expect(secondsToBreak(Block.Log, 'axe')).toBeCloseTo(8.5, 5);
    expect(damagePerSwing(Block.Log, 'hand')).toBe(0);
    expect(swingsToBreak(Block.Leaves, 'hand')).toBe(4);
  });
  it('맞는 분류의 도구가 아니면 배율을 못 받는다 (삽으로 나무, 도끼로 흙)', () => {
    expect(damagePerSwing(Block.Log, 'shovel')).toBe(0); // 8 - 10 → 0
    expect(damagePerSwing(Block.Dirt, 'axe')).toBeCloseTo(8 / 150, 10);
    expect(damagePerSwing(Block.Dirt, 'shovel')).toBeCloseTo(16 / 150, 10);
  });
  it('구조물(선박·잔해)의 블록은 같은 재료라도 강도가 -5 라서 피해를 2배로 받는다', () => {
    // 도끼 16 → 강도 -5: 16 × 10/5 = 32 → 경도 10 → 22
    expect(damagePerSwing(Block.Planks, 'axe', 1, true)).toBeCloseTo(22 / 100, 10);
    expect(swingsToBreak(Block.Planks, 'axe', 1, true)).toBe(5);
    expect(swingsToBreak(Block.Planks, 'axe', 1, false)).toBe(17);
    // 맨손은 구조물이어도 경도에 막힌다 (1 × 2 = 2 < 10)
    expect(damagePerSwing(Block.Planks, 'hand', 1, true)).toBe(0);
  });
  it('모든 재료가 부서지면 재료를 낸다', () => {
    for (const id of [Block.Grass, Block.Dirt, Block.Sand, Block.Stone, Block.Planks, Block.Log, Block.Leaves, Block.Sail, Block.Helm, Block.Lamp]) {
      expect(MATERIAL[id]?.yield).toBeDefined();
    }
  });
  it('부드러운 재료(흙, 모래, 잎, 천, 등불)는 맨손으로도 부서진다', () => {
    for (const id of [Block.Grass, Block.Dirt, Block.Sand, Block.Leaves, Block.Sail, Block.Lamp]) {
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
    const dps = damagePerSecond(Block.Dirt, 'shovel');
    for (let i = 0; i < 30; i++) sim.workTarget(p, t, 0.1); // 3초
    const d1 = sim.world.getDamage(5, 39, 5);
    expect(d1).toBeCloseTo(3 * dps, 3);
    // 다른 곳을 잠깐 파다가 돌아와도 처음 블록의 피해는 그대로
    for (let i = 0; i < 20; i++) sim.workTarget(p, target(8, 39, 8, Block.Dirt), 0.1);
    expect(sim.world.getDamage(5, 39, 5)).toBeCloseTo(d1, 6);
    for (let i = 0; i < 20; i++) sim.workTarget(p, t, 0.1);
    expect(sim.world.getDamage(5, 39, 5)).toBeCloseTo(5 * dps, 3);
  });

  it('삽으로 약 6초(10번) 만에 부서지고 흙 2개가 가방에 들어온다', () => {
    const sim = flat();
    const p = sim.addPlayer(5.5, 40, 5.5);
    sim.inventories.set(p.id, starterKit());
    const inv = sim.inventoryOf(p);
    inv.held = Item.Shovel;
    const t = target(5, 39, 5, Block.Dirt);
    sim.world.ensureChunk(0, 2, 0);
    let secs = 0;
    let broken = false;
    while (!broken && secs < 60) {
      broken = sim.workTarget(p, t, 0.1).broken;
      secs += 0.1;
    }
    expect(broken).toBe(true);
    expect(secs).toBeGreaterThan(5.5);
    expect(secs).toBeLessThan(6.7);
    expect(sim.world.getBlock(5, 39, 5)).toBe(Block.Air);
    expect(inv.count(Item.Dirt)).toBe(0); // 바닥에 더미로 떨어진다
    expect(sim.drops).toHaveLength(1);
    sim.collectDrops(p);
    expect(inv.count(Item.Dirt)).toBe(2);
  });

  it('맨손은 같은 블록을 훨씬 오래 판다', () => {
    const sim = flat();
    const p = sim.addPlayer();
    sim.inventoryOf(p).held = 0;
    sim.skills.gain = () => undefined; // 숙련이 오르지 않는 기본 속도를 잰다
    const t = target(5, 39, 5, Block.Dirt);
    sim.world.ensureChunk(0, 2, 0);
    for (let i = 0; i < 300; i++) sim.workTarget(p, t, 0.1); // 30초
    const hand = sim.world.getDamage(5, 39, 5);
    expect(hand).toBeCloseTo(30 * damagePerSecond(Block.Dirt, 'hand'), 3);
    expect(hand).toBeLessThan(0.35); // 삽이면 30초에 5번도 넘게 부순다
  });

  it('경도 이하라 상처도 못 내면 blocked 로 알리고 피해가 쌓이지 않는다', () => {
    const sim = flat();
    const p = sim.addPlayer(5.5, 40, 5.5);
    sim.inventories.set(p.id, starterKit());
    sim.inventoryOf(p).held = 0; // 맨손
    sim.world.setBlock(5, 40, 5, Block.Log);
    p.swingCd = 0;
    const r = sim.swingHit(p, target(5, 40, 5, Block.Log));
    expect(r.ok).toBe(true);
    expect(r.blocked).toBe(true);
    expect(r.broken).toBe(false);
    expect(sim.world.getDamage(5, 40, 5)).toBe(0);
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
    expect(w.touched.size).toBe(0); // 1/4 단계 미만: 다시 그리지 않는다
    w.addDamage(3, 39, 3, 0.3);
    expect(w.touched.has(c)).toBe(true);
    w.unload(c);
    expect(w.chunks.size).toBe(0);
    w.ensureChunk(0, 2, 0);
    expect(w.getDamage(3, 39, 3)).toBeCloseTo(0.31, 5);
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
    for (let i = 0; i < 15; i++) sim.workTarget(p, t, 0.1); // 1.5초
    const d = ship.body.getDamage(0, 0, 0);
    expect(d).toBeCloseTo(1.5 * damagePerSecond(Block.Planks, 'axe', 1, true), 3); // 구조물이라 같은 판자의 월드 블록보다 빨리 상한다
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
    expect(inv.count(Item.Shovel)).toBe(1); // 도구는 하나하나 고유 키를 가진 개별 아이템이다
    expect(Object.keys(inv.pockets).some((k) => Number(k) >= 1_000_000_000)).toBe(true);
    expect(Object.keys(inv.worn()!.contents)).toHaveLength(0); // 빈 배낭
    expect(inv.speedMul()).toBe(1);
  });

  it('착용한 가방 안의 물건은 감소율만큼만 무게가 된다', () => {
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    inv.add(Item.Stone, 3); // 45kg
    const worn = inv.effectiveWeight();
    expect(worn).toBeCloseTo(1.5 * 0.5 + 45 * (1 - 0.45), 5); // 멘 배낭은 무게가 절반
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
    expect(inv.add(Item.Log, 1)).toBe(1);
    expect(inv.hardLimit()).toBe(100); // 배낭을 메면 (12 + 8) x 5
    const full = new Inventory();
    full.add(Item.Backpack, 1);
    const got = full.add(Item.Stone, 100);
    expect(got).toBeLessThan(100);
    expect(full.effectiveWeight()).toBeLessThanOrEqual(100);
    expect(full.addAll([[Item.Stone, 100]])).toBe(false);
    expect(full.count(Item.Stone)).toBe(got); // 실패하면 아무것도 바뀌지 않는다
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

  it('짐이 꽉 차 있어도 블록은 부서지고, 재료는 바닥에 남는다 (들어가는 만큼만 줍는다)', () => {
    const sim = flat();
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(5.5, 40, 5.5);
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    inv.add(Item.Shovel, 1);
    inv.held = Item.Shovel;
    inv.add(Item.Stone, 100); // 최대 무게(100)까지 채운다: 흙(몸이 느끼는 9.9kg) 1개도 안 들어간다
    sim.inventories.set(p.id, inv);
    sim.breakTarget(target(5, 39, 5, Block.Dirt), p);
    expect(sim.world.getBlock(5, 39, 5)).toBe(Block.Air);
    expect(sim.drops).toHaveLength(1);
    expect(sim.drops[0].n).toBe(2);
    const r = sim.collectDrops(p);
    expect(r.picked).toHaveLength(0);
    expect(r.left).toBe(2);
    inv.remove(Item.Stone, inv.count(Item.Stone)); // 비운다
    const r2 = sim.collectDrops(p);
    expect(r2.picked).toEqual([[Item.Dirt, 2]]);
    expect(sim.drops).toHaveLength(0);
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
    expect(baseOf(inv.held)).toBe(Item.Axe); // 손에는 도끼 고유 키
    expect(inv.tool().cls).toBe('axe');
  });
});
