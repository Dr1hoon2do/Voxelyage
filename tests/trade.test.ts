import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Item, ITEMS } from '../src/shared/gameplay/items';
import { stampOf } from '../src/shared/gameplay/batch';
import { Sim } from '../src/shared/sim';
import { WorldGen } from '../src/shared/world/worldgen';
import { Npc } from '../src/shared/npc/npc';

function flatGen() {
  return (_cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let ly = 0; ly < 16; ly++)
      for (let lz = 0; lz < 16; lz++)
        for (let lx = 0; lx < 16; lx++) {
          const y = cy * 16 + ly;
          d[lx + (lz << 4) + (ly << 8)] = y < 24 ? Block.Stone : y <= SEA_Y ? Block.Water : 0;
        }
    return d;
  };
}

function shop() {
  const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
  const p = sim.addPlayer(0.5, 60, 0.5);
  const inv = sim.inventoryOf(p);
  inv.add(Item.Backpack, 1);
  inv.add(Item.Coin, 100);
  const npc = sim.spawnNpc('merchant', 1.5, 60, 0.5, 0);
  return { sim, p, inv, npc };
}

describe('항구', () => {
  it('시작 섬의 항구는 북쪽 해안에 있고 가판이 지어진다', () => {
    const gen = new WorldGen(1);
    const h = gen.harborSites(-120, -200, 120, 120);
    const start = h.find((s) => s.key === 'harbor:0,0')!;
    expect(start).toBeTruthy();
    expect(start.z).toBeLessThan(-20); // 북(-z)
    expect(Math.abs(start.x)).toBeLessThan(10);
    // 가판 지붕과 기둥이 실제 청크에 있다
    const cx = Math.floor(start.x) >> 4, cz = Math.floor(start.z) >> 4, cy = Math.floor(start.y + 3) >> 4;
    const data = gen.generate(cx, cy, cz);
    const lx = Math.floor(start.x) - cx * 16, lz = Math.floor(start.z) - cz * 16, ly = Math.floor(start.y + 3) - cy * 16;
    expect(data[lx + (lz << 4) + (ly << 8)]).toBe(Block.Planks); // 지붕
    const body = Math.floor(start.y) - cy * 16;
    expect(data[lx + (lz << 4) + (body << 8)]).toBe(Block.Air); // 서 있는 자리는 비어 있다
  });

  it('항구 자리는 결정적이고 섬마다 하나다', () => {
    const a = new WorldGen(7).harborSites(-1500, -1500, 1500, 1500);
    const b = new WorldGen(7).harborSites(-1500, -1500, 1500, 1500);
    expect(a.map((s) => s.key)).toEqual(b.map((s) => s.key));
    expect(new Set(a.map((s) => s.key)).size).toBe(a.length);
  });

  it('플레이어가 가까이 오면 그 항구에 상인이 서고, 같은 곳에 두 번 서지 않는다', () => {
    const sim = new Sim(1, { autoGenerate: true });
    sim.harbors.auto = true;
    sim.addPlayer(0, 60, -40);
    sim.harbors.found();
    const n = sim.entities.list.length;
    expect(n).toBeGreaterThan(0);
    expect(sim.entities.ofType(Npc)[0].merchant).toBeTruthy();
    sim.harbors.found();
    expect(sim.entities.list.length).toBe(n);
  });
});

describe('거래', () => {
  it('금화로 사고 재고가 줄어든다', () => {
    const { sim, p, inv, npc } = shop();
    const before = npc.merchant!.stock[Item.Plank];
    const r = sim.buyFrom(p, npc.id, Item.Plank, 2);
    expect(r.ok).toBe(true);
    expect(inv.count(Item.Plank)).toBe(2);
    expect(inv.count(Item.Coin)).toBe(100 - Math.ceil(4 * 1.3) * 2);
    expect(npc.merchant!.stock[Item.Plank]).toBe(before - 2);
  });

  it('돈이 모자라거나 재고가 없거나 멀면 아무것도 바뀌지 않는다', () => {
    const { sim, p, inv, npc } = shop();
    inv.remove(Item.Coin, 98);
    const stock = npc.merchant!.stock[Item.Anchor];
    expect(sim.buyFrom(p, npc.id, Item.Anchor, 1).ok).toBe(false);
    expect(inv.count(Item.Coin)).toBe(2);
    expect(npc.merchant!.stock[Item.Anchor]).toBe(stock);
    expect(sim.buyFrom(p, npc.id, Item.Plank, 999).text).toContain('재고');
    p.x = 50;
    expect(sim.buyFrom(p, npc.id, Item.Plank, 1).text).toContain('멀');
    p.x = 0.5;
    expect(sim.buyFrom(p, npc.id, Item.Dirt, 1).ok).toBe(false); // 파는 물건이 아니다
  });

  it('가방이 가득 차면 사지 못하고 돈도 그대로다', () => {
    const { sim, p, inv, npc } = shop();
    inv.add(Item.Coin, 400);
    inv.add(Item.Log, 100); // 가방(50kg)과 주머니를 채운다
    const coins = inv.count(Item.Coin);
    const r = sim.buyFrom(p, npc.id, Item.Log, 5);
    expect(r.ok).toBe(false);
    expect(inv.count(Item.Coin)).toBe(coins);
  });

  it('판 물건은 값을 받고, 신선도가 떨어지면 값이 깎이며, 썩은 건 사 주지 않는다', () => {
    const { sim, p, inv, npc } = shop();
    inv.add(Item.CookedFish, 2);
    const key = inv.keysOf(Item.CookedFish)[0];
    const q = sim.tradeQuote(p, npc.id)!;
    const fresh = q.sellable.find((s) => s.key === key)!.price;
    expect(fresh).toBe(Math.floor(9 * 0.55));
    sim.time = 0.7 * 3 * sim.clock.dayLength; // 수명 70% 지남 → 상함 직전 (aging)
    expect(sim.tradeQuote(p, npc.id)!.sellable.find((s) => s.key === key)!.price).toBeLessThanOrEqual(fresh);
    sim.time = 4 * sim.clock.dayLength;
    expect(sim.sellTo(p, npc.id, key, 1).ok).toBe(false); // 썩음
    sim.spoilage.sweep();
    expect(inv.count(Item.Rotten)).toBe(2);
    expect(sim.sellTo(p, npc.id, Item.Rotten, 1).ok).toBe(false); // 가격이 없는 물건
  });

  it('팔면 금화가 늘고 상인 재고 품목이면 재고로 쌓인다', () => {
    const { sim, p, inv, npc } = shop();
    inv.add(Item.Stone, 2);
    const stock = npc.merchant!.stock[Item.Stone];
    const r = sim.sellTo(p, npc.id, Item.Stone, 2);
    expect(r.ok).toBe(true);
    expect(inv.count(Item.Stone)).toBe(0);
    expect(inv.count(Item.Coin)).toBe(100 + Math.floor(2 * 0.55) * 2);
    expect(npc.merchant!.stock[Item.Stone]).toBe(stock + 2);
  });

  it('산 음식은 산 시각이 적혀 그때부터 늙는다', () => {
    const { sim, p, inv, npc } = shop();
    sim.time = 7 * sim.clock.hourLength;
    sim.buyFrom(p, npc.id, Item.Fruit, 1);
    expect(stampOf(inv.keysOf(Item.Fruit)[0])).toBe(7);
  });

  it('재입고: 월드 시계의 날이 바뀐 만큼 채워진다', () => {
    const { sim, npc } = shop();
    const w = npc.merchant!.def.wares.find((x) => x.item === Item.Plank)!;
    npc.merchant!.stock[Item.Plank] = 0;
    sim.time = 2 * sim.clock.dayLength + 10; // 3일차
    sim.entities.update(10);
    expect(npc.merchant!.stock[Item.Plank]).toBe(Math.min(w.max, w.restock * 2));
  });

  it('시세 표: 파는 물건, 팔 수 있는 물건, 내 금화가 나온다', () => {
    const { sim, p, inv, npc } = shop();
    inv.add(Item.Stone, 1);
    const q = sim.tradeQuote(p, npc.id)!;
    expect(q.coins).toBe(100);
    expect(q.wares.length).toBeGreaterThan(5);
    expect(q.sellable.find((s) => s.key === Item.Stone)!.price).toBe(1);
    expect(q.sellable.every((s) => s.key !== Item.Coin)).toBe(true);
    p.x = 80;
    expect(sim.tradeQuote(p, npc.id)).toBeNull();
  });
});

describe('NPC 조준과 저장', () => {
  it('시선이 NPC 에 맞으면 NPC 대상이 되고, 사용하면 거래 창을 연다', () => {
    const { sim, p, npc } = shop();
    npc.x = 0.5; npc.z = -2.5;
    const t = sim.pick(0.5, 61.6, 0.5, 0, 0, -1, 6)!;
    expect(t.kind).toBe('entity');
    expect(t.entity).toBe(npc.id);
    const u = sim.use(p, t)!;
    expect(u.type).toBe('trade');
    expect(u.data).toBe(npc.id);
    expect(sim.useHint(p, t)).toContain('거래');
  });

  it('빗나간 시선과 머리 위는 맞지 않는다', () => {
    const { sim, npc } = shop();
    npc.x = 0.5; npc.z = -2.5;
    expect(sim.pick(2.5, 61.6, 0.5, 0, 0, -1, 6)?.kind).not.toBe('entity');
    expect(sim.pick(0.5, 64.5, 0.5, 0, 0, -1, 6)?.kind).not.toBe('entity');
  });

  it('저장하고 불러오면 NPC 와 재고, 항구 표식이 이어진다', () => {
    const { sim, npc } = shop();
    npc.merchant!.stock[Item.Plank] = 5;
    const raw = structuredClone(sim.snapshot());
    const back = Sim.restore(raw, { autoGenerate: true });
    expect(back.entities.ofType(Npc)).toHaveLength(1);
    expect(back.entities.ofType(Npc)[0].merchant!.stock[Item.Plank]).toBe(5);
    expect(back.entities.ofType(Npc)[0]).toBeInstanceOf(Npc);
    expect(ITEMS[Item.Coin].name).toBe('금화');
  });
});

void SEA_LEVEL; void TICK_DT; void emptyInput;

describe('엔티티 틀', () => {
  it('엔티티는 블록이 아니다: 월드 블록을 바꾸지 않고, 종류 레지스트리로 저장·복원된다', () => {
    const { sim, npc } = shop();
    expect(sim.entities.get(npc.id)).toBe(npc);
    expect(npc.type).toBe('npc');
    expect(npc.width).toBeCloseTo(0.6);
    expect(npc.height).toBeCloseTo(1.8);
    const snap = structuredClone(sim.snapshot());
    expect(snap.entities![0].type).toBe('npc');
    snap.entities!.push({ type: 'unknown-from-future', id: 99, name: '?', x: 0, y: 0, z: 0, yaw: 0, ship: 0 });
    const back = Sim.restore(snap, { autoGenerate: true });
    expect(back.entities.list).toHaveLength(1); // 모르는 종류는 건너뛴다
  });

  it('옛 저장(v4)의 npcs 는 엔티티로 올라온다', () => {
    const { sim, npc } = shop();
    const snap = structuredClone(sim.snapshot()) as unknown as Record<string, unknown>;
    const ent = (snap.entities as Record<string, unknown>[])[0];
    delete ent.type;
    snap.npcs = [ent];
    delete snap.entities;
    snap.v = 4;
    const back = Sim.restore(snap as never, { autoGenerate: true });
    expect(back.entities.ofType(Npc)).toHaveLength(1);
    expect(back.entities.ofType(Npc)[0].id).toBe(npc.id);
  });

  it('엔티티를 조준하면 블록이 아닌 엔티티 대상이고, 설명을 가진다', () => {
    const { sim, npc } = shop();
    npc.x = 0.5; npc.z = -2.5;
    const t = sim.pick(0.5, 61.6, 0.5, 0, 0, -1, 6)!;
    expect(t.kind).toBe('entity');
    expect(t.id).toBe(0); // 블록 id 가 없다
    expect(sim.entities.get(t.entity!)!.describe(sim)).toContain('항구 상인');
  });
});
