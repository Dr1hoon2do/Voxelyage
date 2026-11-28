import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Item } from '../src/shared/gameplay/items';
import { Ship } from '../src/shared/ships/ship';
import { buildSloop } from '../src/shared/ships/shipBuilder';
import { CrewMember } from '../src/shared/entity/crewMember';
import { Cannonball } from '../src/shared/entity/cannonball';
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
function world() {
  const sim = new Sim(1, { autoGenerate: true, generate: ocean() });
  const ship = new Ship(sim.nextShipId++);
  buildSloop(ship);
  ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
  sim.ships.push(ship);
  sim.windAngleOverride = -Math.PI / 2;
  const p = sim.addPlayer();
  sim.inventoryOf(p).add(Item.Backpack, 1);
  sim.inventoryOf(p).add(Item.Coin, 2000);
  sim.inventoryOf(p).add(Item.Cannonball, 10);
  sim.inventoryOf(p).add(Item.Gunpowder, 10);
  const pin = () => {
    const w = ship.localToWorld(3.5, 3.2, 6.5, { x: 0, y: 0, z: 0 });
    p.x = w.x; p.y = w.y; p.z = w.z; p.vx = p.vy = p.vz = 0; p.groundShip = ship.id;
  };
  for (let i = 0; i < 240; i++) { sim.tick(TICK_DT, [emptyInput()]); pin(); }
  const step = (secs: number) => { for (let i = 0; i < Math.round(secs / TICK_DT); i++) { sim.tick(TICK_DT, [emptyInput()]); pin(); } };
  return { sim, ship, p, step };
}

describe('NPC 배', () => {
  it('해적선은 대포 둘과 선원 다섯이 타고, 상선은 선원 둘이 탄다', () => {
    const { sim } = world();
    const pirate = sim.traffic.spawn('pirate', 200, 0, 0);
    const trader = sim.traffic.spawn('merchant', -200, 0, 0);
    expect(pirate.cannonCells.length / 3).toBe(2);
    expect(sim.crew.crewOf(pirate.id)).toHaveLength(5);
    expect(sim.crew.crewOf(trader.id)).toHaveLength(2);
    expect(sim.crew.crewOf(pirate.id).every((c) => c.team === 'pirate')).toBe(true);
    expect(sim.traffic.kindOf(pirate.id)).toBe('pirate');
  });

  it('상선은 선원이 돛을 펴고 먼 곳으로 항해한다', () => {
    const { sim, step } = world();
    const trader = sim.traffic.spawn('merchant', 0, 400, 0);
    const x0 = trader.x, z0 = trader.z;
    step(40);
    expect(Math.hypot(trader.x - x0, trader.z - z0)).toBeGreaterThan(30);
    expect(trader.sailGroups[0].set).toBeGreaterThan(0.5);
  });

  it('해적선은 플레이어를 알아채고 쫓아와서 대포를 쏜다', () => {
    const { sim, ship, p, step } = world();
    const pirate = sim.traffic.spawn('pirate', ship.x + 30, ship.z + 190, 0); // 남쪽: 뒷바람을 타고 올라온다
    const d0 = Math.hypot(pirate.x - p.x, pirate.z - p.z);
    let fired = 0;
    let announced = false;
    for (let i = 0; i < 60 * 90; i++) {
      step(1 / 60);
      fired = Math.max(fired, sim.entities.ofType(Cannonball).length);
      if (sim.events.drain().some((e) => e.text.includes('해적선'))) announced = true;
    }
    const d1 = Math.hypot(pirate.x - p.x, pirate.z - p.z);
    expect(announced).toBe(true);
    expect(d1).toBeLessThan(d0 - 60); // 가까워졌다
    expect(fired).toBeGreaterThan(0); // 대포를 쐈다
  });

  it('가까워지면 해적이 건너와 플레이어의 선원과 칼부림을 벌인다', () => {
    const { sim, ship, p, step } = world();
    sim.hireCrew(p); sim.hireCrew(p); sim.hireCrew(p);
    sim.traffic.spawn('pirate', ship.x + 10, ship.z - 4, 0); // 바로 옆
    let maxBoarders = 0, anyHurt = false;
    for (let i = 0; i < 60 * 60; i++) {
      step(1 / 60);
      const all = sim.entities.ofType(CrewMember);
      maxBoarders = Math.max(maxBoarders, all.filter((c) => c.team === 'pirate' && c.ship === ship.id).length);
      if (all.some((c) => c.health < c.maxHealth) || p.health < 100) anyHurt = true;
    }
    expect(maxBoarders).toBeGreaterThan(0); // 건너왔다
    expect(anyHurt).toBe(true); // 칼부림·총격이 오갔다
  });

  it('해적을 모두 쓰러뜨리면 빈 배가 되어 전리품을 남긴다', () => {
    const { sim, step } = world();
    const pirate = sim.traffic.spawn('pirate', 300, 0, 0);
    for (const c of sim.crew.crewOf(pirate.id)) c.takeDamage(999, sim, 'player');
    step(2);
    expect(sim.traffic.isDerelict(pirate.id)).toBe(true);
    expect(sim.drops.some((d) => d.item === Item.Coin)).toBe(true);
  });

  it('플레이어에게서 멀어진 NPC 배는 치워진다', () => {
    const { sim, step } = world();
    const far = sim.traffic.spawn('merchant', 1000, 0, 0);
    step(2);
    expect(sim.getShip(far.id)).toBeUndefined();
    expect(sim.traffic.count).toBe(0);
  });

  it('저장하고 불러오면 NPC 배의 종류가 이어진다', () => {
    const { sim } = world();
    const pirate = sim.traffic.spawn('pirate', 150, 0, 0);
    const back = Sim.restore(structuredClone(sim.snapshot()), { autoGenerate: true, generate: ocean() } as never);
    expect(back.traffic.kindOf(pirate.id)).toBe('pirate');
    expect(back.crew.crewOf(pirate.id)).toHaveLength(5);
  });
});

describe('대포 재사격', () => {
  it('선원 포수는 식는 시간(약 3초)을 지켜서 쏜다', () => {
    const { sim, ship, step } = world();
    const pirate = sim.traffic.spawn('pirate', ship.x + 40, ship.z + 60, 0);
    let shots = 0;
    let seen = new Set<number>();
    for (let i = 0; i < 60 * 20; i++) {
      step(1 / 60);
      for (const b of sim.entities.ofType(Cannonball)) if (!seen.has(b.id)) { seen.add(b.id); shots++; }
    }
    // 대포 둘이 3초 간격 이상으로 쏜다: 20초에 많아야 ~14발
    expect(shots).toBeLessThan(16);
    void pirate;
  });
});

describe('해적선 대포', () => {
  it('해적선마다 힘이 다르고, 탄이 한정돼 있고, 몇 발 쏘면 쉰다', async () => {
    const { gunTierFor, GUN_SPECS, newShipGun } = await import('../src/shared/ships/shipGun');
    expect(gunTierFor(0.1)).toBe('rock');
    expect(gunTierFor(0.7)).toBe('iron');
    expect(gunTierFor(0.95)).toBe('powder');
    expect(GUN_SPECS.rock.damage).toBeLessThan(GUN_SPECS.iron.damage);
    expect(GUN_SPECS.iron.damage).toBeLessThan(GUN_SPECS.powder.damage);
    expect(GUN_SPECS.rock.reload).toBeGreaterThan(GUN_SPECS.powder.reload);
    const sim = new Sim(1, { autoGenerate: true });
    const pirate = sim.traffic.spawn('pirate', 200, 0, 0);
    expect(pirate.gun).not.toBeNull();
    const tiers = new Set([...Array(40).keys()].map((i) => gunTierFor(i / 40)));
    expect(tiers.size).toBe(3);
    // 쏘는 규칙: 연속 사격 뒤 쉬고, 탄이 떨어지면 더 못 쏜다
    const g = newShipGun('rock');
    pirate.gun = g;
    const [cx, cy, cz] = [pirate.cannonCells[0], pirate.cannonCells[1], pirate.cannonCells[2]];
    let fired = 0;
    for (let i = 0; i < 400; i++) {
      sim.time += 1;
      sim.combat.loadCannon(pirate.id, cx, cy, cz);
      if (sim.combat.crewFireCannon(pirate.id, cx, cy, cz, pirate, 1, 0.2, 0, 'pirate', 0)) fired++;
    }
    expect(fired).toBe(GUN_SPECS.rock.ammo);
    expect(g.ammo).toBe(0);
  });
});
