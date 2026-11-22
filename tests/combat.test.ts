import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Item } from '../src/shared/gameplay/items';
import { Ship } from '../src/shared/ships/ship';
import { buildSloop } from '../src/shared/ships/shipBuilder';
import { CrewMember } from '../src/shared/entity/crewMember';
import { Bullet } from '../src/shared/entity/bullet';
import { Cannonball } from '../src/shared/entity/cannonball';
import { Npc } from '../src/shared/npc/npc';
import { isHostile } from '../src/shared/combat/teams';
import { lookDir } from '../src/shared/systems/combat';
import { Sim } from '../src/shared/sim';

function landGen() {
  return (_cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let i = 0; i < 4096; i++) if (cy * 16 + (i >> 8) < 40) d[i] = Block.Stone;
    return d;
  };
}
function oceanGen() {
  return (_cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let i = 0; i < 4096; i++) {
      const y = cy * 16 + (i >> 8);
      d[i] = y < 8 ? Block.Stone : y <= SEA_Y ? Block.Water : 0;
    }
    return d;
  };
}
function land() {
  const sim = new Sim(1, { autoGenerate: true, generate: landGen() });
  for (let cx = -3; cx <= 3; cx++) for (let cz = -4; cz <= 3; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
  const p = sim.addPlayer(0.5, 40, 0.5);
  const inv = sim.inventoryOf(p);
  inv.add(Item.Backpack, 1);
  return { sim, p, inv };
}
const run = (sim: Sim, secs: number) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
};
function dummy(sim: Sim, x: number, z: number, team = 'pirate'): CrewMember {
  const c = new CrewMember(sim.entities.newId(), 0, 0, '허수아비', x, 40, z, 0, team);
  c.ship = 0;
  c.removed = false;
  return sim.entities.spawn(c);
}
/** 배 없는 땅 위의 적: 선원은 배가 없으면 사라지므로 Npc 를 적 팀으로 쓴다 */
function foeNpc(sim: Sim, x: number, z: number): Npc {
  const n = sim.spawnNpc('merchant', x, 40, z, 0);
  n.team = 'pirate';
  n.wander = 0.1;
  return n;
}

describe('편과 적대', () => {
  it('해적은 플레이어와 상인을 노리고, 상인은 먼저 덤비지 않는다. 같은 편은 노리지 않는다', () => {
    expect(isHostile('pirate', 'player')).toBe(true);
    expect(isHostile('player', 'pirate')).toBe(true);
    expect(isHostile('pirate', 'merchant')).toBe(true);
    expect(isHostile('merchant', 'pirate')).toBe(false);
    expect(isHostile('player', 'player')).toBe(false);
    expect(isHostile('player', 'merchant')).toBe(false);
  });
});

describe('근접 공격', () => {
  it('칼로 reach 안의 적을 베면 피해를 주고, 멀면 헛친다. 쿨다운이 있다', () => {
    const { sim, p, inv } = land();
    inv.add(Item.Cutlass, 1);
    inv.held = Item.Cutlass;
    const n = foeNpc(sim, 0.5, -1.8);
    const hp = n.health;
    const r = sim.attack(p, 0, 0, -1);
    expect(r).toMatchObject({ ok: true, hit: true });
    expect(n.health).toBe(hp - 22);
    expect(sim.attack(p, 0, 0, -1).ok).toBe(false); // 쿨다운
    run(sim, 1);
    n.z = -4; // 멀다
    const miss = sim.attack(p, 0, 0, -1);
    expect(miss).toMatchObject({ ok: true, hit: false });
    expect(n.health).toBe(hp - 22);
  });

  it('맨손·도구도 약하게나마 때리고, 죽으면 사라진다', () => {
    const { sim, p } = land();
    const n = foeNpc(sim, 0.5, -1.5);
    n.health = 3;
    sim.attack(p, 0, 0, -1);
    expect(n.dead).toBe(true);
    run(sim, 0.1);
    expect(sim.entities.get(n.id)).toBeUndefined();
  });

  it('같은 편(내 선원)은 치지 않는다', () => {
    const { sim, p, inv } = land();
    inv.add(Item.Cutlass, 1);
    inv.held = Item.Cutlass;
    const c = dummy(sim, 0.5, -1.5, 'player');
    sim.attack(p, 0, 0, -1);
    expect(c.health).toBe(c.maxHealth);
  });

  it('벽 너머는 칠 수 없다', () => {
    const { sim, p, inv } = land();
    inv.add(Item.Cutlass, 1);
    inv.held = Item.Cutlass;
    sim.world.setBlock(0, 41, -1, Block.Stone);
    sim.world.setBlock(0, 42, -1, Block.Stone);
    const n = foeNpc(sim, 0.5, -2.0);
    sim.attack(p, 0, 0.0, -1);
    expect(n.health).toBe(n.maxHealth);
  });
});

describe('총', () => {
  it('탄환을 소비해 쏘고, 날아가 맞으면 피해를 준다. 탄환이 없으면 못 쏜다', () => {
    const { sim, p, inv } = land();
    inv.add(Item.Pistol, 1);
    inv.add(Item.Bullet, 2);
    inv.held = Item.Pistol;
    const n = foeNpc(sim, 0.5, -14);
    const d = lookDir(0, 0.0);
    expect(sim.attack(p, d.x, d.y, d.z).ok).toBe(true);
    expect(inv.count(Item.Bullet)).toBe(1);
    expect(sim.entities.ofType(Bullet)).toHaveLength(1);
    run(sim, 0.6);
    expect(n.health).toBeLessThan(n.maxHealth - 20);
    expect(sim.entities.ofType(Bullet)).toHaveLength(0);
    // 쿨다운 뒤 마지막 한 발, 그다음은 탄환 없음
    run(sim, 1.5);
    sim.attack(p, d.x, d.y, d.z);
    run(sim, 1.5);
    expect(sim.attack(p, d.x, d.y, d.z).ok).toBe(false);
    expect(sim.events.drain().some((e) => e.text.includes('탄환'))).toBe(true);
  });

  it('총알은 벽에 막히고, 내 편은 맞지 않는다', () => {
    const { sim, p, inv } = land();
    inv.add(Item.Pistol, 1);
    inv.add(Item.Bullet, 5);
    inv.held = Item.Pistol;
    for (let y = 40; y <= 43; y++) for (let x = -2; x <= 2; x++) sim.world.setBlock(x, y, -6, Block.Stone);
    const n = foeNpc(sim, 0.5, -14);
    const mate = dummy(sim, 0.5, -3, 'player');
    sim.attack(p, 0, 0, -1);
    run(sim, 0.8);
    expect(n.health).toBe(n.maxHealth);
    expect(mate.health).toBe(mate.maxHealth);
  });
});

describe('대포', () => {
  function deck() {
    const sim = new Sim(1, { autoGenerate: true, generate: oceanGen() });
    const ship = new Ship(sim.nextShipId++);
    buildSloop(ship);
    ship.body.setBlock(2, 3, 3, Block.Cannon);
    ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
    sim.ships.push(ship);
    sim.windAngleOverride = -Math.PI / 2;
    const p = sim.addPlayer();
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    for (let i = 0; i < 240; i++) sim.tick(TICK_DT, [emptyInput()]);
    const w = ship.localToWorld(3.5, 3.2, 6.5, { x: 0, y: 0, z: 0 });
    p.x = w.x; p.y = w.y; p.z = w.z; p.groundShip = ship.id;
    return { sim, ship, p, inv };
  }
  const target = (ship: Ship) => ({ kind: 'ship' as const, ship, x: 2, y: 3, z: 3, nx: 0, ny: 1, nz: 0, dist: 1, id: Block.Cannon });

  it('포탄과 화약이 있어야 장전하고, 장전하면 쏠 수 있다. 쏘면 다시 비워진다', () => {
    const { sim, ship, p, inv } = deck();
    const t = target(ship);
    expect(sim.use(p, t)!.ok).toBe(false); // 재료 없음
    inv.add(Item.Cannonball, 2);
    inv.add(Item.Gunpowder, 2);
    expect(sim.use(p, t)!.text).toContain('장전');
    expect(inv.count(Item.Cannonball)).toBe(1);
    expect(inv.count(Item.Gunpowder)).toBe(1);
    expect(sim.combat.cannonLoaded(t)).toBe(true);
    p.yaw = 0; p.pitch = 0.1;
    const shot = sim.use(p, t)!;
    expect(shot.text).toBe('발사!');
    expect(sim.entities.ofType(Cannonball)).toHaveLength(1);
    expect(sim.combat.cannonLoaded(t)).toBe(false);
    expect(sim.use(p, t)!.text).toContain('장전'); // 다시 장전
  });

  it('포탄은 포물선으로 날아가 바다에 떨어져 물보라를 낸다', () => {
    const { sim, ship, p, inv } = deck();
    inv.add(Item.Cannonball, 1);
    inv.add(Item.Gunpowder, 1);
    const t = target(ship);
    sim.use(p, t);
    p.yaw = 0; p.pitch = 0.08;
    sim.use(p, t);
    sim.effects.drain();
    run(sim, 6);
    const fx = sim.effects.drain();
    expect(fx.some((f) => f.kind === 'splash')).toBe(true);
    expect(sim.entities.ofType(Cannonball)).toHaveLength(0);
  });

  it('폭발은 가까운 적에게 큰 피해를 주고, 약한 블록은 부순다. 같은 편은 안 다친다', () => {
    const { sim } = land();
    for (let y = 40; y <= 41; y++) for (let x = 8; x <= 11; x++) sim.world.setBlock(x, y, 0, Block.Planks);
    const foe = foeNpc(sim, 10.5, 2.5);
    const mate = dummy(sim, 11.5, 2.5, 'player');
    sim.combat.explode(10.5, 41, 0.5, 2.6, 85, 'player');
    expect(foe.health).toBeLessThan(foe.maxHealth - 30);
    expect(mate.health).toBe(mate.maxHealth);
    let left = 0;
    for (let y = 40; y <= 41; y++) for (let x = 8; x <= 11; x++) if (sim.world.getBlock(x, y, 0) === Block.Planks) left++;
    expect(left).toBeLessThan(8); // 폭발 반경 안의 판자 일부가 부서졌다
    const far = foeNpc(sim, 30.5, 0.5);
    sim.combat.explode(10.5, 41, 0.5, 2.6, 85, 'player');
    expect(far.health).toBe(far.maxHealth);
  });

  it('포탄이 적 배의 판자를 맞히면 구멍이 나고 선원이 다친다', () => {
    const { sim, ship, p } = deck();
    const count = () => { let n = 0; for (const c of ship.body.chunks.values()) for (let i = 0; i < 4096; i++) if (c.data[i]) n++; return n; };
    const before = count();
    const w = ship.localToWorld(-6, 3, 5, { x: 0, y: 0, z: 0 });
    sim.combat.fireCannon(w.x, w.y, w.z, 1, 0.02, 0, 'pirate', 0, 0); // 옆에서 뱃전으로
    for (let i = 0; i < 90; i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(count()).toBeLessThan(before);
    void p;
  });
});

describe('선원 전투', () => {
  function boat() {
    const sim = new Sim(1, { autoGenerate: true, generate: oceanGen() });
    const ship = new Ship(sim.nextShipId++);
    buildSloop(ship);
    ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
    sim.ships.push(ship);
    sim.windAngleOverride = -Math.PI / 2;
    const p = sim.addPlayer();
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.Coin, 2000);
    const pin = () => {
      const w = ship.localToWorld(3.5, 3.2, 6.5, { x: 0, y: 0, z: 0 });
      p.x = w.x; p.y = w.y; p.z = w.z; p.vx = p.vy = p.vz = 0; p.groundShip = ship.id;
    };
    for (let i = 0; i < 240; i++) { sim.tick(TICK_DT, [emptyInput()]); pin(); }
    const step = (secs: number) => { for (let i = 0; i < Math.round(secs / TICK_DT); i++) { sim.tick(TICK_DT, [emptyInput()]); pin(); } };
    return { sim, ship, p, step };
  }

  it('내 선원은 배에 오른 해적과 싸워 이긴다 (수적 우세)', () => {
    const { sim, ship, p, step } = boat();
    sim.hireCrew(p); sim.hireCrew(p); sim.hireCrew(p);
    const mine = sim.entities.ofType(CrewMember);
    // 해적 한 명을 같은 배에 태운다
    const cell = [3, 3, 9];
    const pirate = new CrewMember(sim.entities.newId(), 0, ship.id, '해적', cell[0] + 0.5, cell[1], cell[2] + 0.5, 0, 'pirate');
    sim.entities.spawn(pirate);
    step(20);
    expect(pirate.dead || pirate.removed).toBe(true);
    expect(mine.some((c) => !c.dead && !c.removed)).toBe(true);
    // 전투 중에도 모두 배 위에 있다
    for (const c of mine) if (!c.removed) { expect(c.y).toBeGreaterThan(ship.minY); expect(c.x).toBeGreaterThan(ship.minX - 1); expect(c.x).toBeLessThan(ship.maxX + 2); }
  });

  it('해적 선원은 플레이어도 공격해서 쓰러뜨릴 수 있다', () => {
    const { sim, ship, p, step } = boat();
    p.health = 40;
    const pirate = new CrewMember(sim.entities.newId(), 0, ship.id, '해적', 3.5, 3, 9.5, 0, 'pirate');
    sim.entities.spawn(pirate);
    step(25);
    expect(p.health).toBeLessThan(40);
  });

  it('해적이 죽으면 금화를 떨어뜨린다', () => {
    const { sim, ship, step } = boat();
    const pirate = new CrewMember(sim.entities.newId(), 0, ship.id, '해적', 3.5, 3, 9.5, 0, 'pirate');
    sim.entities.spawn(pirate);
    pirate.takeDamage(999, sim, 'player');
    step(0.2);
    expect(sim.drops.some((d) => d.item === Item.Coin)).toBe(true);
  });
});
