import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { Item } from '../src/shared/gameplay/items';
import { baseOf } from '../src/shared/gameplay/batch';
import { BlockStateSystem, CONTAINER_REACH } from '../src/shared/systems/blockStates';
import { extractBody } from '../src/shared/ships/shipBuilder';
import { Ship } from '../src/shared/ships/ship';
import { Sim, type Target } from '../src/shared/sim';
import { targetToRef } from '../src/shared/protocol';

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
const setup = () => {
  const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
  sim.world.ensureChunk(0, 2, 0);
  const p = sim.addPlayer(4.5, 40, 4.5);
  const inv = sim.inventoryOf(p);
  inv.add(Item.Backpack, 1);
  sim.world.setBlock(5, 40, 5, Block.Stove);
  return { sim, p, inv };
};
const stoveTarget = (x = 5, y = 40, z = 5): Target => ({ kind: 'world', id: Block.Stove, x, y, z, nx: 0, ny: 1, nz: 0, dist: 1 });
const place = (t: Target) => BlockStateSystem.place(t);

describe('블록 상태: 내용물이 있는 블록', () => {
  it('화덕을 처음 열면 조리칸과 연료칸이 생긴다', () => {
    const { sim, p } = setup();
    const view = sim.blockStates.view(p, place(stoveTarget()))!;
    expect(view.title).toBe('화덕');
    expect(view.slots.map((s) => s.name)).toEqual(['cook', 'fuel']);
    expect(view.slots[0].capacity).toBe(2);
    expect(view.slots[1].capacity).toBe(4);
    expect(sim.world.stateAt(5, 40, 5)).toBeDefined();
  });

  it('상태가 없는 블록은 열 수 없다', () => {
    const { sim, p } = setup();
    sim.world.setBlock(6, 40, 5, Block.Planks);
    expect(sim.blockStates.view(p, place({ ...stoveTarget(6), id: Block.Planks }))).toBeNull();
    expect(sim.blockStates.transfer(p, place({ ...stoveTarget(6), id: Block.Planks }), 'cook', Item.RawFish, 1, 'in').ok).toBe(false);
  });

  it('용도에 맞는 재료만 들어가고, 무게 한도까지만 담긴다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Branch, 20); // 0.5kg 개
    inv.add(Item.RawFish, 5); // 1kg 개
    inv.add(Item.Stone, 1);
    const t = place(stoveTarget());
    expect(sim.blockStates.transfer(p, t, 'cook', Item.Stone, 1, 'in').ok).toBe(false); // 돌은 조리칸에 못 넣는다
    expect(sim.blockStates.transfer(p, t, 'fuel', Item.RawFish, 1, 'in').ok).toBe(false); // 생선은 연료가 아니다
    const fuel = sim.blockStates.transfer(p, t, 'fuel', Item.Branch, 20, 'in');
    expect(fuel.moved).toBe(8); // 4kg / 0.5kg
    expect(inv.count(Item.Branch)).toBe(12);
    expect(sim.blockStates.transfer(p, t, 'fuel', Item.Branch, 1, 'in').ok).toBe(false); // 가득 찼다
    const key = inv.keysOf(Item.RawFish)[0];
    const cook = sim.blockStates.transfer(p, t, 'cook', key, 9, 'in');
    expect(cook.moved).toBe(2); // 2kg / 1kg
    expect(inv.count(Item.RawFish)).toBe(3);
  });

  it('꺼내면 가방으로 돌아오고, 만든 시각이 적힌 음식은 나이를 유지한다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.RawFish, 2);
    const key = inv.keysOf(Item.RawFish)[0];
    expect(key).toBeGreaterThanOrEqual(1000); // 배치 키
    const t = place(stoveTarget());
    sim.blockStates.transfer(p, t, 'cook', key, 2, 'in');
    expect(inv.count(Item.RawFish)).toBe(0);
    const r = sim.blockStates.transfer(p, t, 'cook', key, 1, 'out');
    expect(r.moved).toBe(1);
    expect(inv.count(key)).toBe(1); // 같은 키(만든 시각)로 돌아온다
    expect(sim.blockStates.transfer(p, t, 'cook', key, 5, 'out').moved).toBe(1);
    expect(sim.blockStates.transfer(p, t, 'cook', key, 1, 'out').ok).toBe(false);
  });

  it('멀리 있으면 열지도 옮기지도 못한다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Branch, 2);
    p.x = 5.5 + CONTAINER_REACH + 3;
    expect(sim.blockStates.view(p, place(stoveTarget()))).toBeNull();
    expect(sim.blockStates.transfer(p, place(stoveTarget()), 'fuel', Item.Branch, 1, 'in').text).toBe('너무 멀다');
    expect(sim.use(p, stoveTarget())?.ok).toBe(false);
  });

  it('쓰면 container 결과가 나오고 안내 문구가 있다', () => {
    const { sim, p } = setup();
    expect(sim.use(p, stoveTarget())).toMatchObject({ type: 'container', ok: true });
    expect(sim.useHint(p, stoveTarget())).toContain('화덕');
  });

  it('서버 명령(transfer)으로 옮길 수 있다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Branch, 3);
    const r = sim.apply(p, { type: 'transfer', target: targetToRef(stoveTarget()), slot: 'fuel', item: Item.Branch, n: 2, dir: 'in' });
    expect(r.ok).toBe(true);
    expect(inv.count(Item.Branch)).toBe(1);
    expect(sim.blockStates.view(p, place(stoveTarget()))!.slots[1].items[0].n).toBe(2);
  });

  it('부수면 내용물이 바닥에 떨어지고 상태가 지워진다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Branch, 4);
    sim.blockStates.transfer(p, place(stoveTarget()), 'fuel', Item.Branch, 4, 'in');
    sim.mining.breakTarget(stoveTarget(), p);
    expect(sim.world.getBlock(5, 40, 5)).toBe(Block.Air);
    expect(sim.world.stateAt(5, 40, 5)).toBeUndefined();
    const branches = sim.drops.filter((d) => baseOf(d.item) === Item.Branch).reduce((n, d) => n + d.n, 0);
    expect(branches).toBe(4);
    expect(sim.drops.some((d) => d.item === Item.Stove)).toBe(true); // 화덕 자체도 떨어진다
  });

  it('블록이 바뀐 낡은 상태는 버려진다', () => {
    const { sim, p } = setup();
    sim.blockStates.view(p, place(stoveTarget()));
    sim.world.setBlock(5, 40, 5, Block.Air);
    sim.world.setBlock(5, 40, 5, Block.Planks);
    expect(sim.blockStates.stateAt(place({ ...stoveTarget(), id: Block.Planks }), false)).toBeUndefined();
    expect(sim.world.stateAt(5, 40, 5)).toBeUndefined();
  });
});

describe('블록 상태가 옮겨 다닐 때', () => {
  function stoveShip() {
    const { sim, p, inv } = setup();
    sim.world.setBlock(5, 40, 5, Block.Air);
    sim.world.setBlock(2, 41, 2, Block.Stove);
    sim.world.setBlock(3, 41, 2, Block.Helm);
    inv.add(Item.Branch, 5);
    sim.blockStates.transfer(p, place(stoveTarget(2, 41, 2)), 'fuel', Item.Branch, 5, 'in');
    return { sim, p, inv };
  }

  it('땅의 화덕이 배로 조립되면 내용물이 함께 간다', () => {
    const { sim, p } = stoveShip();
    const res = sim.interactHelm(p, { kind: 'world', id: Block.Helm, x: 3, y: 41, z: 2, nx: 0, ny: 1, nz: 0, dist: 1 });
    expect(res.type).toBe('assembled');
    const ship = sim.ships[sim.ships.length - 1];
    expect(sim.world.stateAt(2, 41, 2)).toBeUndefined();
    const s = ship.body.stateAt(-1, 0, 0)!; // 조타륜 칸이 로컬 원점
    expect(s.slots.fuel[Item.Branch]).toBe(5);
    // 배 위에서도 열 수 있다
    ship.placeAt(5, 42, 5);
    p.x = 5; p.y = 42; p.z = 5;
    const v = sim.blockStates.view(p, { kind: 'ship', ship, x: -1, y: 0, z: 0 });
    expect(v?.slots[1].items[0].n).toBe(5);
  });

  it('배의 화덕을 부수면 내용물이 떨어지고, 저장하고 불러와도 배 위 내용물이 남는다', () => {
    const { sim, p } = stoveShip();
    sim.interactHelm(p, { kind: 'world', id: Block.Helm, x: 3, y: 41, z: 2, nx: 0, ny: 1, nz: 0, dist: 1 });
    const ship = sim.ships[sim.ships.length - 1];
    const copy = Ship.deserialize(JSON.parse(JSON.stringify(ship.serialize())));
    expect(copy.body.stateAt(-1, 0, 0)!.slots.fuel[Item.Branch]).toBe(5);
    ship.placeAt(5, 42, 5);
    sim.mining.breakTarget({ kind: 'ship', ship, id: Block.Stove, x: -1, y: 0, z: 0, nx: 0, ny: 1, nz: 0, dist: 1 }, p);
    expect(ship.body.stateAt(-1, 0, 0)).toBeUndefined();
    expect(sim.drops.filter((d) => baseOf(d.item) === Item.Branch).reduce((n, d) => n + d.n, 0)).toBe(5);
  });

  it('구조 붕괴로 떨어져 나온 잔해로 옮겨 가도 내용물이 남는다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Branch, 3);
    sim.blockStates.transfer(p, place(stoveTarget()), 'fuel', Item.Branch, 3, 'in');
    const ship = extractBody(sim.world, [5, 40, 5], sim.nextShipId++);
    expect(sim.world.stateAt(5, 40, 5)).toBeUndefined();
    expect(ship.body.stateAt(0, 0, 0)!.slots.fuel[Item.Branch]).toBe(3);
  });

  it('월드의 화덕 내용물도 저장하고 불러오면 그대로다', () => {
    const { sim, p, inv } = setup();
    inv.add(Item.Branch, 6);
    sim.blockStates.transfer(p, place(stoveTarget()), 'fuel', Item.Branch, 6, 'in');
    const snap = JSON.parse(JSON.stringify(sim.snapshot()));
    expect(snap.blockStates).toHaveLength(1);
    const copy = Sim.restore(snap, { autoGenerate: true } as never);
    expect(copy.world.stateAt(5, 40, 5)!.slots.fuel[Item.Branch]).toBe(6);
  });

  it('이전 저장(버전 10)은 블록 상태가 비어 있는 것으로 불러온다', () => {
    const { sim } = setup();
    const snap = JSON.parse(JSON.stringify(sim.snapshot()));
    snap.v = 10;
    delete snap.blockStates;
    const copy = Sim.restore(snap, { autoGenerate: true } as never);
    expect(copy.world.states.size).toBe(0);
  });
});
