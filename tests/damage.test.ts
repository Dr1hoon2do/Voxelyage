import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { STRENGTH_FLOOR, STRUCTURE_STRENGTH, effectiveStrength, reduceDamage } from '../src/shared/world/damage';
import { Item } from '../src/shared/gameplay/items';
import { MATERIAL, blockDamageFraction, impactDamage, swingsToBreak } from '../src/shared/world/materials';
import { Ship } from '../src/shared/ships/ship';
import { Sim, type Target } from '../src/shared/sim';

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
const flat = () => {
  const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
  sim.world.ensureChunk(0, 2, 0);
  return sim;
};
const T = (x: number, y: number, z: number, id: number, kind: 'world' | 'ship' = 'world', ship?: Ship): Target => ({
  kind, ship, id, x, y, z, nx: 0, ny: 1, nz: 0, dist: 1,
});

describe('피해 계산: 강도 → 경도 → 체력', () => {
  it('강도 0 이면 피해가 그대로이고, 강도가 높을수록 비율로 줄어든다', () => {
    expect(reduceDamage(100, 0, 0)).toBe(100);
    expect(reduceDamage(100, 10, 0)).toBe(50);
    expect(reduceDamage(100, 30, 0)).toBe(25);
  });

  it('경도 이하의 피해는 0 이고, 넘는 만큼만 들어간다', () => {
    expect(reduceDamage(10, 0, 10)).toBe(0);
    expect(reduceDamage(9, 0, 10)).toBe(0);
    expect(reduceDamage(16, 0, 10)).toBe(6);
  });

  it('강도를 먼저 적용하고 경도를 나중에 뺀다', () => {
    // 20 × 10/20 = 10 → 경도 5 → 5   (경도를 먼저 빼면 15 × 0.5 = 7.5 가 된다)
    expect(reduceDamage(20, 10, 5)).toBe(5);
  });

  it('강도는 -9 아래로 내려가지 않아서 피해가 아무리 커도 10배까지만 늘어난다', () => {
    expect(STRENGTH_FLOOR).toBe(-9);
    expect(reduceDamage(10, -9, 0)).toBe(100);
    expect(reduceDamage(10, -50, 0)).toBe(100);
    expect(effectiveStrength(-50)).toBe(-9);
  });

  it('구조물은 강도에 -5 가 더해져 피해가 2배가 된다', () => {
    expect(STRUCTURE_STRENGTH).toBe(-5);
    expect(reduceDamage(10, 0, 0, true)).toBe(20);
    expect(reduceDamage(10, 0, 0, false)).toBe(10);
    // 강도가 이미 낮은 블록은 하한 -9 에서 멈춘다
    expect(reduceDamage(10, -6, 0, true)).toBe(100);
  });

  it('음수나 0 인 피해는 0 이다', () => {
    expect(reduceDamage(0, 0, 0)).toBe(0);
    expect(reduceDamage(-5, 0, 0)).toBe(0);
  });
});

describe('블록 능력치와 도구', () => {
  it('야자수 기준(체력 100, 경도 10, 강도 0)을 부싯돌 도끼 피해 16 으로 치면 17번에 쓰러진다', () => {
    expect(MATERIAL[Block.Log]).toMatchObject({ hp: 100, hardness: 10, strength: 0, tag: 'wood' });
    expect(blockDamageFraction(Block.Log, 16)).toBeCloseTo(0.06, 10);
    expect(swingsToBreak(Block.Log, 'axe')).toBe(17);
  });

  it('돌은 임시 곡괭이로도 어렵고(60번) 맨손은 못 부순다', () => {
    expect(MATERIAL[Block.Stone]).toMatchObject({ hp: 400, hardness: 20, strength: 2, tag: 'stone' });
    expect(swingsToBreak(Block.Stone, 'pick')).toBe(60);
    expect(swingsToBreak(Block.Stone, 'hand')).toBe(Infinity);
  });

  it('곡괭이는 돌에만 배율을 받고 나무는 못 벤다. 도끼는 흙을 8로 판다', () => {
    expect(swingsToBreak(Block.Log, 'pick')).toBe(Infinity);
    expect(swingsToBreak(Block.Dirt, 'axe')).toBe(19); // 8 / 150
  });

  it('방향 변형 블록(조타륜)은 기준 블록과 같은 능력치를 쓴다', () => {
    for (const id of [Block.HelmE, Block.HelmS, Block.HelmW]) expect(MATERIAL[id]).toBe(MATERIAL[Block.Helm]);
  });
});

describe('충돌 피해', () => {
  it('작은 충격은 경도에 막혀 피해가 0 이다', () => {
    expect(impactDamage(Block.Planks, 2000)).toBe(0);
    expect(impactDamage(Block.Planks, 2000, true)).toBe(0);
  });

  it('큰 충격은 구조물(선박)의 판자가 월드의 같은 판자보다 훨씬 많이 다친다', () => {
    const world = impactDamage(Block.Planks, 20000);
    const ship = impactDamage(Block.Planks, 20000, true);
    expect(world).toBeGreaterThan(0);
    expect(ship).toBeGreaterThan(world * 2);
  });
});

describe('폭발 피해', () => {
  it('같은 거리에서 선박 판자는 부서지고 월드의 판자는 상처만 입는다 (구조물은 강도 -5)', () => {
    const sim = flat();
    // 월드 판자: 폭발 중심 칸에서 x 로 2칸
    sim.world.setBlock(8, 41, 0, Block.Planks);
    sim.combat.explode(10.5, 41.5, 0.5, 2.6, 85, 'player');
    expect(sim.world.getBlock(8, 41, 0)).toBe(Block.Planks);
    const worldHurt = sim.world.getDamage(8, 41, 0);
    expect(worldHurt).toBeGreaterThan(0.3);
    expect(worldHurt).toBeLessThan(1);
    // 선박 판자: 같은 거리(칸 2개)
    const ship = new Ship(5);
    ship.body.setBlock(0, 0, 0, Block.Planks);
    ship.placeAt(30, 45, 30);
    sim.ships.push(ship);
    const c = ship.localToWorld(2.5, 0.5, 0.5, { x: 0, y: 0, z: 0 });
    sim.combat.explode(c.x, c.y, c.z, 2.6, 85, 'player');
    expect(ship.body.getBlock(0, 0, 0)).toBe(0); // 부서졌다
  });

  it('반경 가장자리에서는 경도 이하로 약해져 상처도 안 난다', () => {
    const sim = flat();
    sim.world.setBlock(7, 41, 0, Block.Planks); // 중심에서 3칸 (반경 2.6 밖)
    sim.combat.explode(10.5, 41.5, 0.5, 2.6, 85, 'player');
    expect(sim.world.getBlock(7, 41, 0)).toBe(Block.Planks);
    expect(sim.world.getDamage(7, 41, 0)).toBe(0);
  });
});

describe('피해 단계별 드랍(stepDrops)', () => {
  it('누적 피해가 단계를 넘길 때마다 아이템이 나오고, 부서질 때 남은 단계가 한꺼번에 나온다', () => {
    const sim = flat();
    const original = MATERIAL[Block.Dirt]!;
    MATERIAL[Block.Dirt] = { ...original, stepDrops: [{ step: 0.25, item: Item.Cloth, n: 1 }] };
    try {
      const t = T(5, 39, 5, Block.Dirt);
      const cloth = () => sim.drops.filter((d) => d.item === Item.Cloth).reduce((n, d) => n + d.n, 0);
      sim.mining.hurt(t, 0.1);
      expect(cloth()).toBe(0);
      sim.mining.hurt(t, 0.2); // 0.3: 25% 를 넘었다
      expect(cloth()).toBe(1);
      sim.mining.hurt(t, 0.3); // 0.6: 50% 를 넘었다
      expect(cloth()).toBe(2);
      const r = sim.mining.hurt(t, 1); // 부서진다: 75%, 100% 몫이 남아 있다
      expect(r.broken).toBe(true);
      expect(cloth()).toBe(4);
      expect(sim.world.getBlock(5, 39, 5)).toBe(Block.Air);
    } finally {
      MATERIAL[Block.Dirt] = original;
    }
  });

  it('피해가 0 이하면 아무 일도 없다', () => {
    const sim = flat();
    const r = sim.mining.hurt(T(5, 39, 5, Block.Dirt), 0);
    expect(r.broken).toBe(false);
    expect(sim.world.getDamage(5, 39, 5)).toBe(0);
  });
});
