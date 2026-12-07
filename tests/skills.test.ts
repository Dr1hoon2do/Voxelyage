import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { Item } from '../src/shared/gameplay/items';
import { Sim, type Target } from '../src/shared/sim';
import { MAX_LEVEL, addXp, xpNeeded } from '../src/shared/skills/skillDefs';
import { GameHost } from '../src/shared/net/host';
import { GameGuest } from '../src/shared/net/guest';
import { loopbackPair } from '../src/shared/net/link';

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
const flat = () => new Sim(1, { autoGenerate: true, generate: groundGen() });
const target = (x: number, y: number, z: number, id: number): Target => ({ kind: 'world', id, x, y, z, nx: 0, ny: 1, nz: 0, dist: 1 });

describe('숙련: 레벨 규칙', () => {
  it('필요 경험치는 레벨마다 선형으로 늘고, 최대 레벨에서는 더 오르지 않는다', () => {
    expect(xpNeeded(0)).toBe(30);
    expect(xpNeeded(1)).toBe(50);
    expect(xpNeeded(MAX_LEVEL)).toBe(0);
    const s = { lv: 0, xp: 0 };
    expect(addXp(s, 30)).toBe(1);
    expect(s).toEqual({ lv: 1, xp: 0 });
    expect(addXp(s, 2000)).toBeGreaterThan(1);
    expect(s.lv).toBe(MAX_LEVEL);
    expect(addXp(s, 10)).toBe(0);
  });
});

describe('숙련: 행동으로 쌓인다', () => {
  it('나무를 치면 벌목, 돌은 채광, 흙은 굴착 경험치가 쌓이고 레벨이 효과를 낸다', () => {
    const sim = flat();
    const p = sim.addPlayer(0, 40, 0);
    sim.inventoryOf(p).add(Item.Axe, 1);
    sim.inventoryOf(p).hold(Item.Axe);
    sim.world.setBlock(2, 40, 2, Block.Log);
    const t = target(2, 40, 2, Block.Log);
    const before = sim.mining.workTarget(p, t, 0.1).rate;
    for (let i = 0; i < 3; i++) sim.mining.workTarget(p, t, 0.1);
    expect(sim.skills.state(p, 'woodcutting').xp + sim.skills.state(p, 'woodcutting').lv).toBeGreaterThan(0);
    sim.progress.of(p.id).skills.woodcutting = { lv: 10, xp: 0 };
    const after = sim.mining.workTarget(p, target(2, 40, 2, Block.Log), 0.1).rate;
    expect(after).toBeCloseTo(before * 1.5, 5);
  });

  it('쓰러지면 모든 분야의 진행 경험치를 잃고 레벨은 남는다', () => {
    const sim = flat();
    const p = sim.addPlayer(0, 40, 0);
    sim.progress.of(p.id).skills.mining = { lv: 3, xp: 40 };
    sim.progress.of(p.id).skills.blunt = { lv: 1, xp: 10 };
    sim.vitals.damage(p, 999, '시험');
    expect(p.dead).toBe(true);
    expect(sim.skills.state(p, 'mining')).toEqual({ lv: 3, xp: 0 });
    expect(sim.skills.state(p, 'blunt')).toEqual({ lv: 1, xp: 0 });
  });

  it('크리에이티브에서는 경험치가 쌓이지 않는다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen(), creative: true });
    const p = sim.addPlayer(0, 40, 0);
    sim.skills.gain(p, 'mining', 500);
    expect(sim.skills.level(p, 'mining')).toBe(0);
  });

  it('저장하고 불러오면 숙련이 그대로다', () => {
    const sim = flat();
    const p = sim.addPlayer(0, 40, 0);
    sim.skills.gain(p, 'bow', 35);
    const back = Sim.restore(JSON.parse(JSON.stringify(sim.snapshot())), { autoGenerate: true, generate: groundGen() });
    expect(back.skills.state(back.players[0], 'bow')).toEqual(sim.skills.state(p, 'bow'));
  });
});

describe('숙련: 멀티플레이', () => {
  it('호스트가 쌓은 숙련이 접속자 화면에 온다', async () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3 });
    const host = new GameHost(sim, { build: 't', rules: { maxPlayers: 4, pvp: false }, sendEvery: 1 });
    const [a, b] = loopbackPair();
    host.accept(b);
    const g = await GameGuest.join(a, { nick: '갑', password: 'pw', build: 't', kdfIterations: 1000 });
    const me = sim.players.find((p) => p.id === g.playerId)!;
    sim.skills.gain(me, 'fishing', 35);
    for (let i = 0; i < 3; i++) {
      host.step();
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    expect(g.sim.skills.state(g.me, 'fishing').lv).toBe(1);
  });
});
