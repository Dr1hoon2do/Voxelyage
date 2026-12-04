import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Item } from '../src/shared/gameplay/items';
import { Ship } from '../src/shared/ships/ship';
import { buildSloop } from '../src/shared/ships/shipBuilder';
import { DeckNav } from '../src/shared/ships/deckNav';
import { stationsOf } from '../src/shared/ships/shipStations';
import { CrewMember } from '../src/shared/entity/crewMember';
import { Sim } from '../src/shared/sim';

function ocean() {
  return (_cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let ly = 0; ly < 16; ly++)
      for (let lz = 0; lz < 16; lz++)
        for (let lx = 0; lx < 16; lx++) {
          const y = cy * 16 + ly;
          d[lx + (lz << 4) + (ly << 8)] = y < 8 ? Block.Stone : y <= SEA_Y ? Block.Water : 0;
        }
    return d;
  };
}
function setup(windAngle = -Math.PI / 2) {
  const sim = new Sim(1, { autoGenerate: true, generate: ocean() });
  const ship = new Ship(sim.nextShipId++);
  buildSloop(ship);
  ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
  sim.ships.push(ship);
  sim.windAngleOverride = windAngle; // -π/2 = -z 방향으로 부는 뒷바람
  const p = sim.addPlayer();
  const inv = sim.inventoryOf(p);
  inv.add(Item.Backpack, 1);
  inv.add(Item.Coin, 1000);
  for (let i = 0; i < 240; i++) sim.tick(TICK_DT, [emptyInput()]);
  // 플레이어는 갑판 한가운데에 고정해 둔다 (시험에서 배가 움직여도 배 밖으로 떨어지지 않게)
  const pin = () => {
    const w = ship.localToWorld(3.5, 3.2, 6.5, { x: 0, y: 0, z: 0 });
    p.x = w.x; p.y = w.y; p.z = w.z; p.vx = p.vy = p.vz = 0; p.groundShip = ship.id;
  };
  pin();
  const step = (secs: number) => {
    for (let i = 0; i < Math.round(secs / TICK_DT); i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      pin();
    }
  };
  step(1);
  return { sim, ship, p, step };
}

describe('갑판 길찾기와 자리', () => {
  it('배에는 조타·돛·노·닻 자리가 있고 모두 걸어갈 수 있는 칸이다', () => {
    const { ship } = setup();
    const st = stationsOf(ship);
    const kinds = new Set(st.map((s) => s.kind));
    expect([...kinds].sort()).toEqual(['anchor', 'helm', 'oar', 'sail']);
    const nav = new DeckNav(ship);
    for (const s of st) expect(nav.walkable(s.stand[0], s.stand[1], s.stand[2])).toBe(true);
    const helm = st.find((s) => s.kind === 'helm')!;
    for (const s of st) expect(nav.path(helm.stand, s.stand)).not.toBeNull();
  });
});

describe('고용과 지시', () => {
  it('고용하면 금화를 내고 배 위(선박 좌표)에 선원이 선다', () => {
    const { sim, ship, p } = setup();
    const r = sim.hireCrew(p);
    expect(r.ok).toBe(true);
    const crew = sim.entities.ofType(CrewMember);
    expect(crew).toHaveLength(1);
    expect(crew[0].ship).toBe(ship.id);
    expect(sim.inventoryOf(p).count(Item.Coin)).toBe(880);
    expect(new DeckNav(ship).walkable(Math.floor(crew[0].x), Math.floor(crew[0].y + 0.05), Math.floor(crew[0].z))).toBe(true);
  });

  it('선원이 없으면 지시할 수 없고, 배 밖에서도 못 한다', () => {
    const { sim, p } = setup();
    expect(sim.commandCrew(p, { type: 'sails_full' }).text).toContain('선원이 없다');
    sim.hireCrew(p);
    p.groundShip = 0;
    expect(sim.commandCrew(p, { type: 'sails_full' }).text).toContain('배 위');
  });

  it('"돛을 펴라"면 선원이 돛 자리로 걸어가 줄을 당겨 돛을 편다', () => {
    const { sim, ship, p, step } = setup();
    ship.sailSet = 0;
    sim.hireCrew(p);
    expect(sim.commandCrew(p, { type: 'sails_full' }).ok).toBe(true);
    step(6);
    const c = sim.entities.ofType(CrewMember)[0];
    expect(c.station).toMatch(/^sail:/);
    step(30);
    expect(ship.sailGroups[0].set).toBeGreaterThan(0.95);
    step(3);
    expect(sim.crew.ordersOf(ship.id).sails).toBe('keep'); // 임무 끝
    expect(c.station).toBeNull();
  });

  it('"노를 저어라": 노 자리에 서서 젓고, 멈추라면 멈춘다. 한 명이면 한 자루', () => {
    const { sim, ship, p, step } = setup();
    sim.hireCrew(p);
    sim.commandCrew(p, { type: 'row_fwd' });
    step(8);
    expect([...ship.oarCmd].filter((v) => v > 0.5)).toHaveLength(1);
    sim.hireCrew(p);
    step(8);
    expect([...ship.oarCmd].filter((v) => v > 0.5)).toHaveLength(2);
    sim.commandCrew(p, { type: 'row_stop' });
    step(3);
    expect([...ship.oarCmd].every((v) => v === 0)).toBe(true);
  });

  it('"닻을 내려라/올려라"', () => {
    const { sim, ship, p, step } = setup();
    sim.hireCrew(p);
    sim.commandCrew(p, { type: 'anchor_drop' });
    step(8);
    expect(sim.anchorSystem.anchorOf(ship.id)).toBeTruthy();
    sim.commandCrew(p, { type: 'anchor_raise' });
    step(30);
    expect(sim.anchorSystem.anchorOf(ship.id)).toBeFalsy();
  });

  it('배가 움직이고 기울어도 선원은 갑판에서 떨어지지 않는다', () => {
    const { sim, ship, p, step } = setup();
    sim.hireCrew(p);
    sim.hireCrew(p);
    sim.commandCrew(p, { type: 'sails_full' });
    sim.commandCrew(p, { type: 'row_fwd' });
    for (let i = 0; i < 60 * 20; i++) {
      step(1 / 60);
      for (const c of sim.entities.ofType(CrewMember)) {
        // 갑판 가장자리의 난간에 올라서는 것은 괜찮지만 배 밖·아래로 떨어지지는 않는다
        expect(c.x).toBeGreaterThan(ship.minX - 0.5);
        expect(c.x).toBeLessThan(ship.maxX + 1.5);
        expect(c.z).toBeGreaterThan(ship.minZ - 0.5);
        expect(c.z).toBeLessThan(ship.maxZ + 1.5);
        expect(c.y).toBeGreaterThan(ship.minY);
      }
    }
  });
});

describe('자동 항해', () => {
  it('뒷바람으로 목적지까지 간다 (선원이 키와 돛 각도를 맞춘다)', () => {
    const { sim, ship, p, step } = setup();
    sim.hireCrew(p);
    sim.hireCrew(p);
    sim.hireCrew(p);
    const goal = { x: ship.x + 30, z: ship.z - 160 }; // 약간 비껴서 앞쪽(-z)
    sim.commandCrew(p, { type: 'goto', x: goal.x, z: goal.z });
    let arrived = false;
    for (let i = 0; i < 60 * 150 && !arrived; i++) {
      step(1 / 60);
      if (!sim.crew.ordersOf(ship.id).goto) arrived = true;
    }
    expect(arrived).toBe(true);
    expect(Math.hypot(ship.x - goal.x, ship.z - goal.z)).toBeLessThan(40);
  });

  it('맞바람이라 돛으로 못 가는 배(사각돛)는 돛을 접고 양쪽 노를 저어 간다', () => {
    const { sim, ship, p, step } = setup(Math.PI / 2); // +z 로 부는 바람: -z(앞)쪽 목적지는 맞바람
    sim.hireCrew(p);
    sim.hireCrew(p);
    sim.hireCrew(p);
    const goal = { x: ship.x, z: ship.z - 140 };
    sim.commandCrew(p, { type: 'goto', x: goal.x, z: goal.z });
    step(20);
    expect(ship.sailGroups[0].set).toBeLessThan(0.1); // 돛은 접혀 있다
    const rowers = [...ship.oarCmd].filter((v) => v > 0.4);
    expect(rowers.length).toBe(2); // 한쪽만 젓지 않는다 (양쪽 하나씩)
    let arrived = false;
    for (let i = 0; i < 60 * 100 && !arrived; i++) {
      step(1 / 60);
      if (!sim.crew.ordersOf(ship.id).goto) arrived = true;
    }
    expect(arrived).toBe(true);
    expect(Math.hypot(ship.x - goal.x, ship.z - goal.z)).toBeLessThan(40);
  });

  it('정지 명령: 돛을 접고 대기한다', () => {
    const { sim, ship, p, step } = setup();
    sim.hireCrew(p);
    sim.hireCrew(p);
    sim.commandCrew(p, { type: 'goto', x: ship.x, z: ship.z - 300 });
    step(20);
    sim.commandCrew(p, { type: 'halt' });
    expect(sim.crew.ordersOf(ship.id).goto).toBeNull();
    step(30);
    expect(ship.sailGroups[0].set).toBeLessThan(0.05);
  });
});

describe('저장', () => {
  it('선원과 지침이 저장·불러오기로 이어진다', () => {
    const { sim, ship, p } = setup();
    sim.hireCrew(p);
    sim.commandCrew(p, { type: 'goto', x: 10, z: -200 });
    const back = Sim.restore(structuredClone(sim.snapshot()), { autoGenerate: true, generate: ocean() } as never);
    expect(back.entities.ofType(CrewMember)).toHaveLength(1);
    expect(back.entities.ofType(CrewMember)[0].ship).toBe(ship.id);
    expect(back.crew.ordersOf(ship.id).goto).toEqual({ x: 10, z: -200 });
  });
});

describe('목적지 표시', () => {
  it('다른 곳을 찍으면 이전 목적지가 바뀌고, 배 위치를 찍으면 지워진다', () => {
    const { sim, ship, p } = setup();
    sim.hireCrew(p);
    sim.commandCrew(p, { type: 'goto', x: ship.x + 100, z: ship.z });
    sim.commandCrew(p, { type: 'goto', x: ship.x, z: ship.z - 100 });
    expect(sim.crew.ordersOf(ship.id).goto).toEqual({ x: ship.x, z: ship.z - 100 });
    sim.commandCrew(p, { type: 'goto', x: ship.x + 2, z: ship.z + 1 });
    expect(sim.crew.ordersOf(ship.id).goto).toBeNull();
  });

  it('선원이 없는 배에 남은 목적지는 지워진다', () => {
    const { sim, ship, step } = setup();
    sim.crew.ordersOf(ship.id).goto = { x: ship.x + 100, z: ship.z };
    for (let i = 0; i < 120; i++) step(1 / 60);
    expect(sim.crew.ordersOf(ship.id).goto).toBeNull();
  });
});
