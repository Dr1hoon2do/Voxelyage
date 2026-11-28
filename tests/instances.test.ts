import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_Y } from '../src/shared/core/constants';
import { CONFIG } from '../src/shared/core/config';
import { Inventory, Item, ITEMS, defineItem, starterKit } from '../src/shared/gameplay/items';
import { INSTANCE_BASE, ItemStore, isInstanceKey } from '../src/shared/gameplay/itemInstances';
import { formatAmount } from '../src/shared/gameplay/units';
import { baseOf } from '../src/shared/gameplay/batch';
import { reduceDamage } from '../src/shared/world/damage';
import { Sim, type Target } from '../src/shared/sim';

// 시험용 아이템: 물통(개별 아이템)과 g 단위 재료
const TEST_BOTTLE = 990;
const TEST_RESIN = 991;
defineItem({ id: TEST_BOTTLE, name: '시험 물통', mass: 0.3, kind: 'material', hex: 0x88aacc, instance: true });
defineItem({ id: TEST_RESIN, name: '시험 송진', mass: 0.001, kind: 'material', hex: 0xcc9944, unit: 'g' });

const groundGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const y = cy * 16 + ly;
        d[lx + (lz << 4) + (ly << 8)] = y <= 36 ? Block.Stone : y <= 39 ? Block.Dirt : y <= SEA_Y - 100 ? Block.Water : 0;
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
const T = (x: number, y: number, z: number, id: number): Target => ({ kind: 'world', id, x, y, z, nx: 0, ny: 0, nz: 1, dist: 1 });
const swingAt = (sim: Sim, p: ReturnType<Sim['addPlayer']>, t: Target) => {
  p.swingCd = 0;
  p.stamina = 100;
  return sim.swingHit(p, t);
};

describe('개별 아이템(도구)', () => {
  it('도구는 고유 키로 담기고, 기본 id 로도 센다', () => {
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    expect(inv.add(Item.Axe, 2)).toBe(2);
    expect(inv.count(Item.Axe)).toBe(2);
    const keys = inv.keysOf(Item.Axe);
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
    for (const k of keys) {
      expect(isInstanceKey(k)).toBe(true);
      expect(k).toBeGreaterThanOrEqual(INSTANCE_BASE);
      expect(baseOf(k)).toBe(Item.Axe);
      expect(ITEMS[k].name).toBe('도끼');
      expect(inv.count(k)).toBe(1);
    }
    expect(inv.has(Item.Axe)).toBe(true);
  });

  it('기본 부품(부싯돌, 나뭇가지, 풀 로프)에서 능력치가 계산된다', () => {
    const inv = new Inventory();
    inv.add(Item.Axe, 1);
    const inst = inv.store.get(inv.keysOf(Item.Axe)[0])!;
    expect(inst.parts).toEqual({ head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope });
    expect(inst.damage).toBe(8);
    expect(inst.maxDurability).toBe(1000);
    expect(inst.durability).toBe(1000);
    expect(inst.strength).toBe(5);
    expect(inst.hardness).toBe(4);
  });

  it('칼은 도끼보다 머리 피해가 약하다(8 × 0.625 = 5)', () => {
    const inv = new Inventory();
    inv.add(Item.Knife, 1);
    expect(inv.store.get(inv.keysOf(Item.Knife)[0])!.damage).toBe(5);
  });

  it('held 에 기본 id 를 넣어도 가진 도구가 손에 잡힌다', () => {
    const inv = new Inventory();
    inv.add(Item.Axe, 1);
    inv.held = Item.Axe;
    expect(inv.heldKey()).toBe(inv.keysOf(Item.Axe)[0]);
    expect(inv.tool().cls).toBe('axe');
    expect(inv.tool().instance).toBeDefined();
    inv.held = 0;
    expect(inv.tool().cls).toBe('hand');
  });

  it('도구를 하나 꺼내도 나머지는 남고, 다 꺼내면 손이 비는 맨손이 된다', () => {
    const inv = new Inventory();
    inv.add(Item.Shovel, 2);
    inv.held = inv.keysOf(Item.Shovel)[0];
    inv.remove(Item.Shovel, 1);
    expect(inv.count(Item.Shovel)).toBe(1);
    inv.remove(Item.Shovel, 1);
    expect(inv.count(Item.Shovel)).toBe(0);
    expect(inv.held).toBe(0);
  });

  it('도구 한 자루의 표시 이름에 내구도가 붙는다', () => {
    const inv = new Inventory();
    inv.add(Item.Axe, 1);
    const key = inv.keysOf(Item.Axe)[0];
    expect(inv.labelOf(key, null)).toContain('내구 100%');
    inv.store.get(key)!.durability = 250;
    expect(inv.labelOf(key, null)).toContain('내구 25%');
  });

  it('담을 자리가 없으면 만든 도구를 버려서 저장소에 남지 않는다', () => {
    const inv = new Inventory();
    const before = inv.store.size;
    expect(inv.add(Item.Pickaxe, 20)).toBeLessThan(20); // 주머니(12kg)에는 4kg 곡괭이가 3개까지
    expect(inv.store.size - before).toBe(inv.count(Item.Pickaxe));
    expect(inv.fitsAll([[Item.Pickaxe, 20]])).toBe(false);
    expect(inv.store.size - before).toBe(inv.count(Item.Pickaxe)); // 시험하다 만든 것은 남지 않는다
  });
});

describe('도구 만들기(부품 조합)', () => {
  it('부품을 하나씩 써서 새 도구를 만든다 (접착제는 선택)', () => {
    const { sim, p, inv } = flat();
    inv.add(Item.Flint, 2);
    inv.add(Item.Branch, 2);
    inv.add(Item.GrassRope, 2);
    const r = sim.craftTool(p, Item.Axe, { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope });
    expect(r.ok).toBe(true);
    expect(inv.count(Item.Flint)).toBe(1);
    expect(inv.count(Item.Branch)).toBe(1);
    expect(inv.count(Item.GrassRope)).toBe(1);
    expect(inv.count(Item.Axe)).toBe(2); // 시작 도구 1 + 새로 만든 1
    expect(isInstanceKey(r.key!)).toBe(true);
  });

  it('부품이 모자라거나 자리가 틀리면 아무것도 바뀌지 않는다', () => {
    const { sim, p, inv } = flat();
    inv.add(Item.Flint, 1);
    inv.add(Item.Branch, 1);
    const size = sim.items.size;
    expect(sim.craftTool(p, Item.Axe, { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope }).text).toContain('모자란다');
    expect(sim.craftTool(p, Item.Axe, { head: Item.Branch, handle: Item.Branch, lashing: Item.GrassRope }).ok).toBe(false);
    expect(sim.craftTool(p, Item.Axe, { head: Item.Flint, handle: Item.Branch }).ok).toBe(false);
    expect(sim.craftTool(p, Item.Plank, { head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope }).ok).toBe(false);
    expect(inv.count(Item.Flint)).toBe(1);
    expect(inv.count(Item.Branch)).toBe(1);
    expect(sim.items.size).toBe(size);
  });

  it('서버 명령으로도 만들 수 있다', () => {
    const { sim, p, inv } = flat();
    inv.add(Item.Flint, 1);
    inv.add(Item.Branch, 1);
    inv.add(Item.GrassRope, 1);
    const r = sim.apply(p, { type: 'craftTool', tool: Item.Knife, head: Item.Flint, handle: Item.Branch, lashing: Item.GrassRope });
    expect(r.ok).toBe(true);
    expect(inv.count(Item.Knife)).toBe(0); // 제작은 시간이 걸린다
    for (let i = 0; i < 140; i++) sim.tick(0.05, [{ moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false }]);
    expect(inv.count(Item.Knife)).toBe(1);
  });
});

describe('도구 마모', () => {
  it('때릴 때마다 계산 전 피해가 도구의 강도와 경도로 줄어든 만큼 닳는다', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Axe;
    sim.world.setBlock(5, 40, 6, Block.Log);
    const inst = inv.tool().instance!;
    swingAt(sim, p, T(5, 40, 6, Block.Log));
    // 도끼 피해 8 × 목재 2배 = 16 → 강도 5, 경도 4: 16 × 10/15 - 4
    expect(1000 - inst.durability).toBeCloseTo(reduceDamage(16, 5, 4), 6);
    expect(1000 - inst.durability).toBeCloseTo(6.6667, 3);
  });

  it('통나무 한 칸(17번)을 베면 내구도 약 113 이 닳는다', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Axe;
    sim.world.setBlock(5, 40, 6, Block.Log);
    const inst = inv.tool().instance!;
    let broken = false;
    for (let i = 0; i < 40 && !broken; i++) broken = swingAt(sim, p, T(5, 40, 6, Block.Log)).broken;
    expect(broken).toBe(true);
    expect(1000 - inst.durability).toBeCloseTo(17 * (160 / 15 - 4), 3);
  });

  it('상처도 못 낸 타격에도 도구는 닳는다 (도끼로 돌 블록)', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Axe;
    sim.world.setBlock(5, 40, 6, Block.Stone);
    const inst = inv.tool().instance!;
    const r = swingAt(sim, p, T(5, 40, 6, Block.Stone));
    expect(r.blocked).toBe(true);
    expect(inst.durability).toBeLessThan(1000);
  });

  it('맨손과 허공은 닳지 않고, 닳는 정도 배율을 0 으로 하면 안 닳는다', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Axe;
    const inst = inv.tool().instance!;
    CONFIG.tools.wearScale = 0;
    try {
      sim.world.setBlock(5, 40, 6, Block.Log);
      swingAt(sim, p, T(5, 40, 6, Block.Log));
      expect(inst.durability).toBe(1000);
    } finally {
      CONFIG.tools.wearScale = 1;
    }
    inv.held = 0;
    swingAt(sim, p, T(5, 40, 6, Block.Log));
    expect(inst.durability).toBe(1000);
  });

  it('내구도가 다하면 도구가 부서져 사라지고 손이 빈다', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Axe;
    sim.world.setBlock(5, 40, 6, Block.Log);
    const inst = inv.tool().instance!;
    const key = inst.key;
    const axes = inv.count(Item.Axe);
    inst.durability = 3;
    swingAt(sim, p, T(5, 40, 6, Block.Log));
    expect(inv.count(Item.Axe)).toBe(axes - 1);
    expect(inv.count(key)).toBe(0);
    expect(sim.items.has(key)).toBe(false);
    expect(inv.held).toBe(0);
    expect(sim.events.drain().some((e) => e.text.includes('부서졌다'))).toBe(true);
  });

  it('수리하면 내구도가 늘고 최대를 넘지 않는다', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Axe;
    const inst = inv.tool().instance!;
    inst.durability = 100;
    expect(sim.repairTool(p, inst.key, 300)).toBe(300);
    expect(inst.durability).toBe(400);
    expect(sim.repairTool(p, inst.key, 5000)).toBe(600);
    expect(inst.durability).toBe(1000);
    expect(sim.repairTool(p, 12345, 10)).toBe(0); // 개별 아이템이 아니다
  });

  it('개별 도구의 머리 피해로 채굴 속도가 정해진다 (머리 피해가 다른 도구)', () => {
    const { sim, p, inv } = flat();
    inv.held = Item.Axe;
    const inst = inv.tool().instance!;
    inst.damage = 4; // 약한 머리: 4 × 2 = 8 → 경도 10 에 막힌다
    sim.world.setBlock(5, 40, 6, Block.Log);
    expect(swingAt(sim, p, T(5, 40, 6, Block.Log)).blocked).toBe(true);
    inst.damage = 8;
    expect(swingAt(sim, p, T(5, 40, 6, Block.Log)).blocked).toBe(false);
  });
});

describe('저장과 줍기', () => {
  it('저장하고 불러와도 부품과 내구도가 그대로다', () => {
    const { sim, inv } = flat();
    inv.held = Item.Axe;
    const inst = inv.tool().instance!;
    inst.durability = 321;
    const copy = Sim.restore(JSON.parse(JSON.stringify(sim.snapshot())), { autoGenerate: true, generate: groundGen() } as never);
    const inv2 = copy.inventoryOf(copy.players[0]);
    expect(inv2.count(Item.Axe)).toBe(1);
    const back = inv2.tool().instance!;
    expect(back.durability).toBe(321);
    expect(back.maxDurability).toBe(1000);
    expect(back.parts).toEqual(inst.parts);
    expect(inv2.held).toBe(inst.key);
  });

  it('어디에도 없는 개별 아이템은 저장하지 않는다', () => {
    const { sim } = flat();
    const orphan = sim.items.createDefault(Item.Axe);
    const snap = sim.snapshot();
    expect(snap.items!.some((i) => i.key === orphan.key)).toBe(false);
    expect(snap.items!.length).toBe(3); // 시작 도구 3개 (삽, 도끼, 곡괭이)
  });

  it('이전 저장(도구가 기본 id 로 들어 있음)은 개별 도구로 바뀐다', () => {
    const { sim } = flat();
    const snap = JSON.parse(JSON.stringify(sim.snapshot()));
    snap.v = 9;
    delete snap.items;
    const [, invSnap] = snap.inventories[0];
    for (const k of Object.keys(invSnap.pockets)) if (Number(k) >= INSTANCE_BASE) delete invSnap.pockets[k];
    invSnap.pockets[Item.Axe] = 1;
    invSnap.pockets[Item.Shovel] = 1;
    invSnap.held = Item.Axe;
    delete invSnap.slots; // 장비 칸이 생기기 전 저장
    const copy = Sim.restore(snap, { autoGenerate: true } as never);
    const inv = copy.inventoryOf(copy.players[0]);
    expect(inv.count(Item.Axe)).toBe(1);
    expect(inv.count(Item.Shovel)).toBe(1);
    expect(isInstanceKey(inv.held)).toBe(true);
    expect(baseOf(inv.held)).toBe(Item.Axe);
    expect(inv.tool().instance!.durability).toBe(1000);
  });

  it('바닥에 던졌다 주워도 같은 도구(같은 내구도)이고, 두 도구는 합쳐지지 않는다', () => {
    const { sim, p, inv } = flat();
    const [a, b] = [inv.keysOf(Item.Axe)[0], inv.keysOf(Item.Shovel)[0]];
    sim.items.get(a)!.durability = 77;
    inv.remove(a, 1);
    inv.remove(b, 1);
    sim.spawnDrop(a, 1, 5.5, 40, 5.5);
    sim.spawnDrop(b, 1, 5.5, 40, 5.5);
    expect(sim.drops).toHaveLength(2);
    sim.collectDrops(p, 5);
    expect(inv.count(a)).toBe(1);
    expect(inv.count(b)).toBe(1);
    expect(sim.items.get(a)!.durability).toBe(77);
    // 바닥에 있는 것도 저장된다
    inv.remove(a, 1);
    sim.spawnDrop(a, 1, 8.5, 40, 8.5);
    expect(sim.snapshot().items!.some((i) => i.key === a)).toBe(true);
  });
});

describe('거래', () => {
  function shop() {
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(5.5, 40, 5.5);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.Coin, 200);
    const npc = sim.spawnNpc('merchant', 6.5, 40, 5.5, 0);
    return { sim, p, inv, npc };
  }

  it('상인에게서 산 도구는 새 개별 도구다 (도구 부품은 이제 월드에서 줍는다)', () => {
    const { sim, p, inv, npc } = shop();
    expect(sim.buyFrom(p, npc.id, Item.Axe, 1).ok).toBe(true);
    expect(isInstanceKey(inv.keysOf(Item.Axe)[0])).toBe(true);
    expect(sim.buyFrom(p, npc.id, Item.Flint, 3).ok).toBe(false);
  });

  it('닳은 도구는 내구도 비율만큼 값이 깎이고, 판 도구는 저장소에서 사라진다', () => {
    const { sim, p, inv, npc } = shop();
    inv.add(Item.Axe, 1);
    const key = inv.keysOf(Item.Axe)[0];
    const full = sim.tradeQuote(p, npc.id)!.sellable.find((s) => s.key === key)!.price;
    sim.items.get(key)!.durability = 500;
    const half = sim.tradeQuote(p, npc.id)!.sellable.find((s) => s.key === key)!;
    expect(half.price).toBe(Math.floor(full / 2));
    expect(half.label).toContain('내구 50%');
    const coins = inv.count(Item.Coin);
    expect(sim.sellTo(p, npc.id, key, 1).ok).toBe(true);
    expect(inv.count(Item.Coin)).toBe(coins + half.price);
    expect(inv.count(key)).toBe(0);
    expect(sim.items.has(key)).toBe(false);
  });
});

describe('개별 아이템의 무게(물통)와 무게 단위(g)', () => {
  it('물통은 담긴 물만큼 무거워진다 (1ml = 1g)', () => {
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    inv.add(TEST_BOTTLE, 1);
    const key = inv.keysOf(TEST_BOTTLE)[0];
    const empty = inv.effectiveWeight();
    inv.store.get(key)!.fluid = { kind: 'fresh', ml: 500 };
    expect(inv.effectiveWeight() - empty).toBeCloseTo(0.5 * (1 - 0.45), 6); // 착용한 가방 안이라 감소율 적용
    expect(inv.store.massOf(key)).toBeCloseTo(0.3 + 0.5, 6);
  });

  it('물이 든 물통은 저장하고 불러와도 담긴 양과 종류가 유지된다', () => {
    const { sim, inv } = (() => {
      const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
      const p = sim.addPlayer(5.5, 40, 5.5);
      return { sim, inv: sim.inventoryOf(p) };
    })();
    inv.add(Item.Backpack, 1);
    inv.add(TEST_BOTTLE, 1);
    const key = inv.keysOf(TEST_BOTTLE)[0];
    sim.items.get(key)!.fluid = { kind: 'salt', ml: 250 };
    const copy = Sim.restore(JSON.parse(JSON.stringify(sim.snapshot())), { autoGenerate: true } as never);
    expect(copy.items.get(key)!.fluid).toEqual({ kind: 'salt', ml: 250 });
  });

  it('g 단위 아이템은 1개가 1g 이고 수백 개씩 들어간다', () => {
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    expect(inv.add(TEST_RESIN, 750)).toBe(750);
    expect(inv.count(TEST_RESIN)).toBe(750);
    expect(inv.effectiveWeight()).toBeCloseTo(0.75 + 0.75 * (1 - 0.45), 6);
    expect(inv.remove(TEST_RESIN, 250)).toBe(true);
    expect(inv.count(TEST_RESIN)).toBe(500);
  });

  it('수량 표시: 개수는 ×n, g 아이템은 g 와 kg', () => {
    expect(formatAmount(Item.Plank, 3)).toBe('×3');
    expect(formatAmount(TEST_RESIN, 250)).toBe('250g');
    expect(formatAmount(TEST_RESIN, 1000)).toBe('1kg');
    expect(formatAmount(TEST_RESIN, 1250)).toBe('1.25kg');
  });
});

describe('ItemStore', () => {
  it('일련번호가 겹치지 않고, mark 이후에 만든 것만 지운다', () => {
    const store = new ItemStore();
    const a = store.createDefault(Item.Axe);
    const mark = Math.floor((store.createDefault(Item.Axe).key - INSTANCE_BASE) / 1000);
    const c = store.createDefault(Item.Shovel);
    expect(new Set([a.key, c.key]).size).toBe(2);
    store.deleteSince(mark);
    expect(store.has(a.key)).toBe(true);
    expect(store.has(c.key)).toBe(false);
  });
});
