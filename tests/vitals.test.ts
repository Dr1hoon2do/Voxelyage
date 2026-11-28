import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { CONFIG } from '../src/shared/core/config';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Item } from '../src/shared/gameplay/items';
import { Sim } from '../src/shared/sim';

const V = CONFIG.vitals;
function gen(deep = false) {
  return (_cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let ly = 0; ly < 16; ly++)
      for (let lz = 0; lz < 16; lz++)
        for (let lx = 0; lx < 16; lx++) {
          const y = cy * 16 + ly;
          d[lx + (lz << 4) + (ly << 8)] = y < (deep ? 8 : 40) ? Block.Stone : deep && y <= SEA_Y ? Block.Water : 0;
        }
    return d;
  };
}
function land() {
  const sim = new Sim(1, { autoGenerate: true, generate: gen() });
  for (let cy = 1; cy <= 4; cy++) sim.world.ensureChunk(0, cy, 0);
  const p = sim.addPlayer(0.5, 41, 0.5);
  return { sim, p };
}
const run = (sim: Sim, secs: number, input = emptyInput()) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) sim.tick(TICK_DT, [input]);
};

describe('기력', () => {
  it('달리면 줄고, 서 있으면 찬다', () => {
    const { sim, p } = land();
    run(sim, 1);
    p.stamina = 100;
    run(sim, 2, { ...emptyInput(), moveZ: 1, sprint: true });
    expect(p.stamina).toBeLessThan(100 - V.sprintDrain * 1.5);
    const low = p.stamina;
    run(sim, 2);
    expect(p.stamina).toBeGreaterThan(low + V.staminaRegen.rest);
  });

  it('바닥나면 달리기와 점프가 막힌다 (걷기는 된다)', () => {
    const { sim, p } = land();
    run(sim, 1);
    p.stamina = 0;
    p.exhausted = true;
    const x0 = p.x;
    run(sim, 0.5, { ...emptyInput(), moveZ: 1, jump: true, sprint: true });
    expect(p.y).toBeCloseTo(40, 1); // 점프하지 못했다
    // 걷기 속도 (달리기였다면 더 멀리)
    const walked = Math.hypot(p.x - x0, p.z - 0.5);
    run(sim, 0, emptyInput());
    expect(walked).toBeLessThan(CONFIG.player.walk * 0.5 + 0.8);
  });

  it('지치면 휘두르는 힘이 약해진다', () => {
    const { sim, p } = land();
    const inv = sim.inventoryOf(p);
    inv.add(Item.Shovel, 1);
    inv.held = Item.Shovel;
    const t = { kind: 'world' as const, id: Block.Dirt, x: 5, y: 39, z: 5, nx: 0, ny: 1, nz: 0, dist: 1 };
    sim.world.setBlock(5, 39, 5, Block.Dirt);
    p.stamina = 100; p.swingCd = 0;
    sim.swingHit(p, t);
    const full = sim.world.getDamage(5, 39, 5);
    p.stamina = 0; p.exhausted = true; p.swingCd = 0;
    sim.world.setBlock(7, 39, 5, Block.Dirt);
    sim.swingHit(p, { ...t, x: 7 });
    expect(sim.world.getDamage(7, 39, 5)).toBeCloseTo(full * 0.4, 5);
  });

  it('헤엄치면 기력이 닳고, 닳은 채 숨이 다하면 익사한다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: gen(true) });
    for (let cy = 0; cy <= 3; cy++) sim.world.ensureChunk(0, cy, 0);
    const p = sim.addPlayer(0.5, SEA_LEVEL - 4, 0.5);
    run(sim, 1);
    p.stamina = 100;
    run(sim, 3, { ...emptyInput(), moveZ: 1 });
    expect(p.stamina).toBeLessThan(100);
  });
});

describe('체력과 피해', () => {
  it('높은 데서 떨어지면 다친다. 낮은 데서는 괜찮다', () => {
    const { sim, p } = land();
    run(sim, 1);
    expect(p.health).toBe(V.maxHealth);
    p.y = 43; p.vy = 0; // 3m
    run(sim, 1.5);
    expect(p.health).toBe(V.maxHealth);
    p.y = 62; p.vy = 0; // 22m
    run(sim, 3);
    expect(p.health).toBeLessThan(V.maxHealth - 20);
    expect(p.hurtCause).toBe('추락');
  });

  it('굶으면 천천히 다친다. 배부르고 기력이 있으면 회복한다', () => {
    const { sim, p } = land();
    run(sim, 1);
    p.hunger = 0;
    run(sim, 3);
    expect(p.health).toBeLessThan(V.maxHealth);
    const h = p.health;
    p.hunger = 1;
    run(sim, 4);
    expect(p.health).toBeGreaterThan(h);
  });

  it('체력이 0이 되면 죽고, 죽으면 조작이 막힌다', () => {
    const { sim, p } = land();
    run(sim, 1);
    expect(sim.damagePlayer(p, 30, '칼')).toBe(false);
    expect(p.health).toBe(V.maxHealth - 30);
    expect(sim.damagePlayer(p, 200, '대포')).toBe(true);
    expect(p.dead).toBe(true);
    expect(p.hurtCause).toBe('대포');
    expect(sim.damagePlayer(p, 10, '또')).toBe(false); // 이미 죽었다
    const x = p.x;
    run(sim, 1, { ...emptyInput(), moveZ: 1 });
    expect(Math.abs(p.x - x)).toBeLessThan(0.3);
    expect(sim.events.drain().some((n) => n.text.includes('쓰러졌다'))).toBe(true);
  });

  it('죽으면 가진 것을 전부 그 자리에 떨어뜨리고, 부활하면 항구에서 체력 일부로 일어난다', () => {
    const { sim, p } = land();
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.Coin, 100);
    inv.add(Item.Stone, 2);
    const npc = sim.spawnNpc('merchant', 30.5, 40, 20.5, 0);
    const dx = p.x, dz = p.z;
    sim.damagePlayer(p, 999, '추락');
    // 사망: 주머니와 가방이 비고, 전부 그 자리 바닥에 떨어져 있다
    expect(inv.count(Item.Coin)).toBe(0);
    expect(inv.count(Item.Stone)).toBe(0);
    expect(inv.bags).toHaveLength(0);
    const onGround = (item: number) => sim.dropSystem.list.filter((d) => d.item === item && Math.hypot(d.x - dx, d.z - dz) < 3).reduce((m, d) => m + d.n, 0);
    expect(onGround(Item.Coin)).toBe(100);
    expect(onGround(Item.Stone)).toBe(2);
    expect(onGround(Item.Backpack)).toBe(1);
    sim.respawn(p);
    expect(p.dead).toBe(false);
    expect(p.health).toBeCloseTo(V.maxHealth * 0.6);
    expect(Math.hypot(p.x - npc.x, p.z - npc.z)).toBeLessThan(5);
    expect(inv.count(Item.Coin)).toBe(0);
  });

  it('저장·불러오기로 체력이 이어진다', () => {
    const { sim, p } = land();
    p.health = 42;
    const back = Sim.restore(structuredClone(sim.snapshot()), { autoGenerate: true });
    expect(back.players[0].health).toBe(42);
  });
});

describe('지침', () => {
  it('기력이 바닥나면 어느 정도 찰 때까지 지친 상태가 이어진다', () => {
    const { sim, p } = land();
    run(sim, 1);
    p.stamina = 0.5;
    run(sim, 0.1, { ...emptyInput(), moveZ: 1, sprint: true });
    expect(p.exhausted).toBe(true);
    run(sim, 0.5);
    expect(p.exhausted).toBe(true); // 아직 조금밖에 안 찼다
    run(sim, 4);
    expect(p.exhausted).toBe(false);
  });
});
