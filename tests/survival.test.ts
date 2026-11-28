import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { CONFIG } from '../src/shared/core/config';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Inventory, Item, ITEMS } from '../src/shared/gameplay/items';
import { batchKey, baseOf, stampOf } from '../src/shared/gameplay/batch';
import { itemLabel, remaining, stageOf } from '../src/shared/gameplay/freshness';
import { RECIPES } from '../src/shared/gameplay/recipes';
import { Sim } from '../src/shared/sim';
import { WorldClock } from '../src/shared/systems/worldClock';
import { SAVE_VERSION, migrateSnapshot } from '../src/shared/saveFormat';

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
const run = (sim: Sim, secs: number) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
};

describe('월드 시계', () => {
  it('하루는 현실 20분이고 24시간이다', () => {
    const c = new WorldClock();
    expect(c.dayLength).toBe(1200);
    c.advance(600);
    expect(c.day).toBe(1);
    expect(c.hour).toBeCloseTo(12);
    c.advance(600);
    expect(c.day).toBe(2);
    expect(c.hour).toBeCloseTo(0);
    expect(c.hourStamp).toBe(24);
    c.setHour(8.5);
    expect(c.label()).toBe('2일차 08:30');
  });

  it('밤낮: 한밤에는 어둡고 한낮에는 밝다', () => {
    const c = new WorldClock();
    c.setHour(2);
    expect(c.isNight).toBe(true);
    expect(c.daylight).toBe(0);
    c.setHour(13);
    expect(c.isNight).toBe(false);
    expect(c.daylight).toBe(1);
  });

  it('시뮬레이션이 흐르면 월드 시계도 흐르고 저장·불러오기로 이어진다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.addPlayer(0, 60, 0);
    run(sim, 2);
    expect(sim.clock.seconds).toBeCloseTo(2, 1);
    const back = Sim.restore(structuredClone(sim.snapshot()), { autoGenerate: true });
    expect(back.clock.seconds).toBeCloseTo(sim.clock.seconds, 5);
  });

  it('새 게임은 아침 8시에 시작한다', () => {
    const sim = new Sim(1, { autoGenerate: true });
    sim.setupNewGame();
    expect(Math.floor(sim.clock.hour)).toBe(CONFIG.time.startHour);
  });
});

describe('배치 키와 유통기한', () => {
  it('키는 기본 id 와 만든 시각을 담고, 정의는 기본 아이템에서 찾는다', () => {
    const k = batchKey(Item.Fruit, 30);
    expect(baseOf(k)).toBe(Item.Fruit);
    expect(stampOf(k)).toBe(30);
    expect(ITEMS[k].name).toBe('열매');
    expect(stampOf(Item.Stone)).toBe(-1);
  });

  it('상하는 아이템은 담을 때 만든 시각이 적히고, 같은 시각끼리만 쌓인다', () => {
    const clock = new WorldClock();
    const inv = new Inventory();
    inv.clock = clock;
    inv.add(Item.Backpack, 1);
    inv.add(Item.Fruit, 2);
    clock.advance(clock.hourLength * 5);
    inv.add(Item.Fruit, 3);
    inv.add(Item.Stone, 1);
    expect(inv.keysOf(Item.Fruit)).toHaveLength(2);
    expect(inv.count(Item.Fruit)).toBe(5); // 기본 id 로 세면 합쳐서
    expect(inv.count(Item.Stone)).toBe(1);
    expect(inv.keysOf(Item.Stone)).toEqual([Item.Stone]); // 상하지 않는 것은 키가 그대로
  });

  it('기본 id 로 꺼내면 오래된 더미부터 쓴다', () => {
    const clock = new WorldClock();
    const inv = new Inventory();
    inv.clock = clock;
    inv.add(Item.Backpack, 1);
    inv.add(Item.Fruit, 2);
    clock.advance(clock.hourLength * 5);
    inv.add(Item.Fruit, 2);
    const [old, fresh] = inv.keysOf(Item.Fruit);
    inv.remove(Item.Fruit, 3);
    expect(inv.count(old)).toBe(0);
    expect(inv.count(fresh)).toBe(1);
  });

  it('남은 수명은 월드 시계로 계산된다: 시간이 흐르면 신선 → 보통 → 상함 → 썩음', () => {
    const k = batchKey(Item.CookedFish, 0); // 수명 3일 = 72시간
    expect(stageOf(k, 0)).toBe('fresh');
    expect(stageOf(k, 40)).toBe('aging');
    expect(stageOf(k, 60)).toBe('stale');
    expect(stageOf(k, 72)).toBe('rotten');
    expect(remaining(k, 36)).toBeCloseTo(0.5);
    expect(remaining(Item.Stone, 100)).toBeNull();
    expect(itemLabel(k, 0)).toContain('3.0일');
  });

  it('가공할수록 오래 간다', () => {
    const life = (i: number) => ITEMS[i].shelfLife!;
    expect(life(Item.RawFish)).toBeLessThan(life(Item.CookedFish));
    expect(life(Item.CookedFish)).toBeLessThan(life(Item.SmokedFish));
    expect(life(Item.SmokedFish)).toBeLessThan(life(Item.SaltedFish));
  });

  it('유통기한이 지나면 썩은 음식으로 바뀐다 (가방 안, 바닥 모두). 세어 두지 않은 시간도 정확하다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    const p = sim.addPlayer(0, 60, 0);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.RawFish, 2);
    sim.spawnDrop(Item.RawFish, 1, 30, 50, 30);
    expect(sim.spoilage.sweep()).toBe(0);
    sim.time += 1.2 * sim.clock.dayLength + 60; // 1.2일을 넘긴다 (한 틱씩 돌리지 않고 시계만 앞으로)
    sim.spoilage.sweep();
    expect(inv.count(Item.RawFish)).toBe(0);
    expect(inv.count(Item.Rotten)).toBe(2);
    expect(sim.drops[0].item).toBe(Item.Rotten);
  });

  it('바닥에 떨어진 음식도 떨어진 때부터 늙는다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.time = 5 * sim.clock.hourLength;
    const d = sim.spawnDrop(Item.Fruit, 1, 0, 50, 0);
    expect(stampOf(d.item)).toBe(5);
  });

  it('옛 저장(음식에 만든 시각이 없는 것)은 4 버전으로 올라오고 허기가 채워진다', () => {
    const old = { v: 3, seed: 1, time: 0, nextShipId: 1, ships: [], players: [{ id: 1, x: 0, y: 0, z: 0 }] };
    const up = migrateSnapshot<{ v: number; players: { hunger: number }[]; entities: unknown[] }>(old);
    expect(up.v).toBe(SAVE_VERSION);
    expect(up.players[0].hunger).toBe(1);
    expect(up.entities).toEqual([]);
  });
});

describe('허기와 먹기', () => {
  it('시간이 흐르면 허기가 줄고, 굶으면 느려진다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    const p = sim.addPlayer(0, 60, 0);
    sim.time += 0; // 시작
    for (let i = 0; i < 20; i++) sim.hunger.update(sim.clock.dayLength * 0.1); // 게임 이틀 (0.1일 × 20)
    expect(p.hunger).toBeCloseTo(1 - 2 / CONFIG.survival.hungerDays, 5);
    expect(sim.thirst.debuffMul(p)).toBeLessThan(1 + 1e-9);
    p.hunger = 0;
    expect(sim.thirst.debuffMul(p)).toBeCloseTo(1 - CONFIG.survival.debuffZero, 9);
  });

  it('손에 든 음식을 먹으면 허기가 차고 한 개 줄어든다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    const p = sim.addPlayer(0, 60, 0);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.CookedFish, 2);
    p.hunger = 0.3;
    expect(sim.eat(p).ok).toBe(false); // 손에 든 것이 없다
    inv.held = inv.keysOf(Item.CookedFish)[0];
    expect(sim.eat(p).ok).toBe(true);
    expect(p.hunger).toBeCloseTo(0.65, 5);
    expect(inv.count(Item.CookedFish)).toBe(1);
    p.hunger = 1;
    expect(sim.eat(p).text).toContain('배가 부르다');
  });

  it('상한 음식은 덜 든든하고, 썩은 음식을 먹으면 탈이 난다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    const p = sim.addPlayer(0, 60, 0);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.CookedFish, 1); // 0시에 만듦
    sim.time = 0.85 * 3 * sim.clock.dayLength; // 수명의 85% 지남 → 상함
    inv.held = inv.keysOf(Item.CookedFish)[0];
    p.hunger = 0.2;
    sim.eat(p);
    expect(p.hunger).toBeCloseTo(0.2 + 0.35 * 0.6, 5);
    inv.add(Item.Rotten, 1);
    inv.held = Item.Rotten;
    const h = p.hunger;
    expect(sim.eat(p).text).toContain('탈');
    expect(p.hunger).toBeLessThan(h);
  });
});

describe('낚시', () => {
  function pond() {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    for (let cz = -3; cz <= 0; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(0, cy, cz);
    const p = sim.addPlayer(0.5, SEA_LEVEL + 0.5, 0.5);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.FishingRod, 1);
    inv.held = Item.FishingRod;
    return { sim, p, inv };
  }
  const hold = (p: { x: number; y: number; z: number; vx: number; vy: number; vz: number }) => {
    p.x = 0.5; p.z = 0.5; p.y = SEA_LEVEL + 0.5; p.vx = p.vy = p.vz = 0;
  };
  const DIR = [0, 0.05, -0.9987];

  it('던진 찌는 날아가 포물선을 그리며 떨어지고, 물에 닿으면 수면에 뜬다', () => {
    const { sim, p } = pond();
    expect(sim.useRod(p, DIR[0], DIR[1], DIR[2])).toBe(true);
    const c0 = sim.fishing.castOf(p)!;
    expect(c0.state).toBe('flying');
    const startY = c0.y;
    let maxY = startY, minZ = c0.z;
    for (let i = 0; i < 60 * 3 && sim.fishing.castOf(p)?.state === 'flying'; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      hold(p);
      const c = sim.fishing.castOf(p);
      if (c) { maxY = Math.max(maxY, c.y); minZ = Math.min(minZ, c.z); }
    }
    const c = sim.fishing.castOf(p)!;
    expect(c.state).toBe('waiting');
    expect(maxY).toBeGreaterThan(startY); // 올라갔다가 (포물선)
    expect(c.z).toBeLessThan(-4); // 멀리 날아갔고
    expect(c.y).toBeCloseTo(SEA_LEVEL - 0.12, 1); // 수면에 떠 있다
    expect(c.splashes).toBe(1); // 물보라 신호
  });

  it('낚싯대를 들고 던지면 입질이 오고, 때맞춰 당기면 생선을 얻는다', () => {
    const { sim, p, inv } = pond();
    sim.useRod(p, DIR[0], DIR[1], DIR[2]);
    let bite = false;
    for (let i = 0; i < 60 * 20 && !bite; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      hold(p);
      bite = sim.fishing.castOf(p)?.state === 'bite';
    }
    expect(bite).toBe(true);
    sim.useRod(p, DIR[0], DIR[1], DIR[2]);
    expect(inv.count(Item.RawFish)).toBeGreaterThanOrEqual(1);
    expect(sim.events.drain().some((n) => n.text.includes('생선'))).toBe(true);
  });

  it('입질을 놓치면 아무것도 못 얻는다. 낚싯대가 아니면 쓰이지 않는다', () => {
    const { sim, p, inv } = pond();
    sim.useRod(p, DIR[0], DIR[1], DIR[2]);
    for (let i = 0; i < 60 * 20; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      hold(p);
    }
    expect(sim.fishing.castOf(p)).toBeUndefined();
    expect(inv.count(Item.RawFish)).toBe(0);
    inv.held = 0;
    expect(sim.useRod(p, DIR[0], DIR[1], DIR[2])).toBe(false);
  });

  it('땅에 떨어지면 줄을 거둔다. 날아가는 중에 다시 쓰면 거둔다', () => {
    const { sim, p } = pond();
    sim.world.setBlock(0, SEA_LEVEL + 1, -2, Block.Stone);
    sim.world.setBlock(0, SEA_LEVEL, -2, Block.Stone);
    sim.world.setBlock(0, SEA_LEVEL + 2, -2, Block.Stone);
    sim.useRod(p, 0, 0.05, -1);
    for (let i = 0; i < 90; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      hold(p);
    }
    expect(sim.fishing.castOf(p)).toBeUndefined();
    sim.events.drain();
    sim.useRod(p, DIR[0], DIR[1], DIR[2]);
    sim.useRod(p, DIR[0], DIR[1], DIR[2]); // 날아가는 중 다시 사용
    expect(sim.fishing.castOf(p)).toBeUndefined();
  });
});

describe('화덕과 요리', () => {
  it('화덕 근처에서만 구울 수 있다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(0.5, 41, 0.5);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.RawFish, 3);
    inv.add(Item.Plank, 1);
    const cook = RECIPES.find((r) => r.id === 'cook_fish')!;
    expect(sim.craft(p, cook)).toEqual({ ok: false, reason: 'station' });
    sim.world.setBlock(2, 40, 0, Block.Stove);
    expect(sim.stationsNear(p)).toContain('stove');
    expect(sim.craft(p, cook).ok).toBe(true);
    expect(inv.count(Item.CookedFish)).toBe(3);
    expect(inv.count(Item.RawFish)).toBe(0);
  });

  it('구운 생선의 만든 시각은 굽는 순간의 시계다 (생선의 나이는 이어지지 않는다)', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(0.5, 41, 0.5);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Backpack, 1);
    inv.add(Item.RawFish, 3);
    inv.add(Item.Plank, 1);
    sim.world.setBlock(2, 40, 0, Block.Stove);
    sim.time = 10 * sim.clock.hourLength;
    sim.craft(p, RECIPES.find((r) => r.id === 'cook_fish')!);
    expect(stampOf(inv.keysOf(Item.CookedFish)[0])).toBe(10);
  });

  it('잎을 캐면 가끔 열매가 나온다', async () => {
    const { MATERIAL } = await import('../src/shared/world/materials');
    expect(MATERIAL[Block.Leaves]!.bonus?.[0]).toBe(Item.Coconut);
  });
});

describe('등불', () => {
  it('판자와 돛천으로 만들 수 있고, 배 위 어디에든 놓인다', () => {
    const sim = new Sim(1, { autoGenerate: true });
    const { player, ship } = sim.setupNewGame();
    const inv = sim.inventoryOf(player);
    inv.add(Item.Plank, 1);
    inv.add(Item.Cloth, 1);
    expect(sim.craft(player, RECIPES.find((r) => r.id === 'lamp')!).ok).toBe(true);
    expect(inv.count(Item.Lamp)).toBe(1);
    inv.held = Item.Lamp;
    const eye = { x: player.x, y: player.y + 1.62, z: player.z };
    const t = sim.pick(eye.x, eye.y, eye.z, 0, -0.6, -0.8, 6)!;
    expect(t.kind).toBe('ship');
    expect(sim.placeHeld(player, t)).toBe('ok');
    expect(ship.body.getBlock(t.x + t.nx, t.y + t.ny, t.z + t.nz)).toBe(Block.Lamp);
    expect(inv.count(Item.Lamp)).toBe(0);
  });
});
