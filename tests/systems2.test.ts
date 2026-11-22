import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Inventory, Item } from '../src/shared/gameplay/items';
import { remaining, stageOf } from '../src/shared/gameplay/freshness';
import { Ship } from '../src/shared/ships/ship';
import { buildSloop } from '../src/shared/ships/shipBuilder';
import { Npc } from '../src/shared/npc/npc';
import { applyCommand, targetToRef, type ClientCommand } from '../src/shared/protocol';
import { WorldClock } from '../src/shared/systems/worldClock';
import { Sim } from '../src/shared/sim';

function ocean() {
  return (_cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let i = 0; i < 4096; i++) {
      const y = cy * 16 + (i >> 8);
      d[i] = y < 8 ? Block.Stone : y <= SEA_Y ? Block.Water : 0;
    }
    return d;
  };
}

describe('보존통', () => {
  it('통에 넣은 음식은 느리게 상한다 (같은 시간에 신선도가 덜 떨어진다)', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: ocean() });
    const p = sim.addPlayer(0, 60, 0);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.Barrel, 1);
    inv.add(Item.CookedFish, 1); // 통이 우선 (보존)
    const barrel = inv.bags.find((b) => b.item === Item.Barrel)!;
    expect(Object.keys(barrel.contents)).toHaveLength(1);
    inv.add(Item.Backpack, 1);
    // 같은 때 만든 구운 생선 하나를 가방에도
    const pack = inv.bags.find((b) => b.item === Item.Backpack)!;
    const key = Number(Object.keys(barrel.contents)[0]);
    pack.contents[key] = 1;
    for (let h = 0; h < 6; h++) {
      sim.time += sim.clock.hourLength * 6;
      sim.spoilage.sweep();
    }
    const now = sim.clock.hourStamp;
    const kBarrel = Number(Object.keys(barrel.contents)[0]);
    const kPack = Number(Object.keys(pack.contents)[0]);
    expect(remaining(kBarrel, now)!).toBeGreaterThan(remaining(kPack, now)! + 0.15);
    expect(['fresh', 'aging']).toContain(stageOf(kBarrel, now));
  });

  it('통은 몸에 매지 않고, 배낭이 있어도 착용 상태가 바뀌지 않는다', () => {
    const inv = new Inventory();
    inv.add(Item.Barrel, 1);
    expect(inv.worn()).toBeUndefined();
    inv.add(Item.Backpack, 1);
    expect(inv.worn()?.item).toBe(Item.Backpack);
  });

  it('통 안의 시간 보정은 저장·불러오기로 이어진다', () => {
    const clock = new WorldClock();
    const inv = new Inventory();
    inv.clock = clock;
    inv.add(Item.Barrel, 1);
    inv.bags[0].at = 10;
    inv.bags[0].slow = 0.4;
    const back = Inventory.from(structuredClone(inv.snapshot()));
    expect(back.bags[0].at).toBe(10);
    expect(back.bags[0].slow).toBe(0.4);
  });
});

describe('수리', () => {
  it('금이 간 배 블록에 판자를 대면 고쳐지고 판자가 한 개 든다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: ocean() });
    const ship = new Ship(sim.nextShipId++);
    buildSloop(ship);
    ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
    sim.ships.push(ship);
    const p = sim.addPlayer(40, 60, 40);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.Plank, 2);
    inv.held = Item.Plank;
    ship.body.addDamage(2, 2, 6, 0.6);
    const t = { kind: 'ship' as const, ship, x: 2, y: 2, z: 6, nx: 0, ny: 1, nz: 0, dist: 1, id: Block.Planks };
    expect(sim.useHint(p, t)).toContain('수리');
    const r = sim.use(p, t)!;
    expect(r.type).toBe('repaired');
    expect(ship.body.getDamage(2, 2, 6)).toBe(0);
    expect(inv.count(Item.Plank)).toBe(1);
    expect(sim.use(p, t)).toBeNull(); // 멀쩡하면 평소 동작(블록 놓기)
  });
});

describe('명령 프로토콜', () => {
  function shop() {
    const sim = new Sim(1, { autoGenerate: true, generate: (_x, cy) => { const d = new Uint8Array(4096); for (let i = 0; i < 4096; i++) if (cy * 16 + (i >> 8) < 40) d[i] = Block.Stone; return d; } });
    for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    const p = sim.addPlayer(0.5, 40, 0.5);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.Coin, 100);
    const npc = sim.spawnNpc('merchant', 1.5, 40, 0.5, 0);
    return { sim, p, inv, npc };
  }

  it('명령은 JSON 으로 직렬화되고, 서버가 같은 결과로 실행한다', () => {
    const { sim, p, inv, npc } = shop();
    const cmd: ClientCommand = JSON.parse(JSON.stringify({ type: 'buy', npc: npc.id, item: Item.Plank, n: 2 }));
    const r = sim.apply(p, cmd);
    expect(r.ok).toBe(true);
    expect(inv.count(Item.Plank)).toBe(2);
    const bad = sim.apply(p, { type: 'buy', npc: npc.id, item: Item.Plank, n: 9999 });
    expect(bad.ok).toBe(false);
  });

  it('조준 대상은 id 참조로 보내고 서버가 풀어서 쓴다. 없는 배는 거절한다', () => {
    const { sim, p } = shop();
    const t = sim.pick(0.5, 41.6, 0.5, 1, 0, 0, 6)!;
    expect(t.kind).toBe('entity');
    const ref = JSON.parse(JSON.stringify(targetToRef(t)));
    const r = sim.apply(p, { type: 'use', target: ref });
    expect(r.type).toBe('trade');
    expect(sim.apply(p, { type: 'use', target: { ...ref, kind: 'ship', ship: 999 } }).ok).toBe(false);
  });

  it('손에 없는 것을 들거나 갖지 않은 것을 버리려는 요청은 거절한다. 죽은 플레이어는 부활만 할 수 있다', () => {
    const { sim, p, inv } = shop();
    expect(sim.apply(p, { type: 'hold', item: Item.Pistol }).ok).toBe(false);
    expect(sim.apply(p, { type: 'drop', item: Item.Pistol, n: 1, dir: [0, -1] }).ok).toBe(false);
    inv.add(Item.Stone, 2);
    expect(sim.apply(p, { type: 'drop', item: Item.Stone, n: 5, dir: [0, -1] }).ok).toBe(true);
    expect(inv.count(Item.Stone)).toBe(0); // 가진 만큼만 버려진다
    sim.damagePlayer(p, 999, '시험');
    expect(sim.apply(p, { type: 'hold', item: Item.Stone }).ok).toBe(false);
    expect(sim.apply(p, { type: 'respawn' }).ok).toBe(true);
    for (let i = 0; i < 5; i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(p.dead).toBe(false);
  });

  it('모든 명령 종류가 처리된다 (알 수 없는 종류는 거절)', () => {
    const { sim, p } = shop();
    expect(applyCommand(sim, p, { type: 'nope' } as never).ok).toBe(false);
    for (const c of [{ type: 'eat' }, { type: 'collect' }, { type: 'readMap' }, { type: 'craft', recipe: 'plank' }] as ClientCommand[]) expect(typeof applyCommand(sim, p, c).ok).toBe('boolean');
    void Npc;
  });
});
