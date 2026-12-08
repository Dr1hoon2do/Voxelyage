import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Npc } from '../src/shared/npc/npc';
import { Item } from '../src/shared/gameplay/items';
import { Monster } from '../src/shared/entity/monster';
import { BOSS_OF, MONSTERS } from '../src/shared/entity/monsterDefs';
import { createWorldGen } from '../src/shared/world/generators';
import { landBiomeAt } from '../src/shared/world/landBiomes';

describe('육지 세계 v4', () => {
  const gen = createWorldGen(11, 4);
  it('시작 자리 가까이에 마을이 있고, 어느 바이옴에나 둥지가 있다', () => {
    const v = gen.sites('village', -400, -400, 400, 400);
    expect(v.length).toBeGreaterThan(0);
    expect(v[0].npcs.some((n) => n.kind === 'guildmaster')).toBe(true);
    const l = gen.sites('lair', -3000, -3000, 3000, 3000);
    expect(new Set(l.map((s) => s.biome)).size).toBeGreaterThanOrEqual(3);
    expect(gen.sites('dungeon', -3000, -3000, 3000, 3000).length).toBeGreaterThan(0);
  });
  it('시작 자리는 어느 시드에서나 마른 땅이고 가까이에 마을이 선다', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const g = createWorldGen(seed, 4), s = g.startSite()!;
      expect(g.surfaceAt(s.x, s.z)).toBeGreaterThanOrEqual(41);
      expect(g.isFreshColumn(s.x, s.z)).toBe(false);
      expect(g.sites('village', s.x - 150, s.z - 150, s.x + 150, s.z + 150).length).toBeGreaterThan(0);
    }
  });
  it('보스 표는 바이옴마다 있다', () => {
    for (const id of Object.values(BOSS_OF)) expect(MONSTERS[id].boss).toBeTruthy();
  });
  it('둥지에 다가가면 보스가 나타나고, 쓰러뜨리면 정해진 날수 동안 다시 나오지 않는다', () => {
    const sim = new Sim(11, { genVersion: 4, autoGenerate: true });
    const lair = gen.sites('lair', -3000, -3000, 3000, 3000).find((s) => s.biome === 'start' || true)!;
    const p = sim.addPlayer();
    sim.vitals.damage = () => false; // 다른 몬스터에게 쓰러지지 않게
    p.x = lair.x + 20; p.z = lair.z; p.y = lair.y + 2;
    for (let i = 0; i < 200; i++) sim.tick(0.1, []);
    const boss = sim.entities.ofType(Monster).find((m) => m.isBoss);
    expect(boss?.def.id).toBe(BOSS_OF[lair.biome]);
    boss!.health = 1;
    boss!.takeDamage(9999, sim, 'player', p.id);
    sim.tick(0.1, []);
    for (let i = 0; i < 100; i++) sim.tick(0.1, []);
    expect(sim.entities.ofType(Monster).some((m) => m.isBoss && !m.removed)).toBe(false);
    expect(landBiomeAt(11, 0, 0)).toBe('start');
  });

  it('시작 마을에 사람들이 서고, 길드 접수원이 사냥 의뢰를 내놓고, 해당 몬스터를 잡으면 보상을 받는다', () => {
    const sim = new Sim(11, { genVersion: 4, autoGenerate: true });
    const p = sim.startNewGame();
    for (let i = 0; i < 60; i++) sim.tick(0.1, []);
    const npcs = sim.entities.ofType(Npc);
    const guild = npcs.find((n) => n.kind === 'guildmaster')!;
    expect(guild).toBeTruthy();
    expect(npcs.some((n) => n.kind === 'blacksmith') && npcs.some((n) => n.kind === 'villager')).toBe(true);
    p.x = guild.x; p.z = guild.z + 1; p.y = guild.y;
    const hunt = sim.quests.offers(guild, p).find((o) => o.kind === 'hunt')!;
    expect(hunt.reward.coins).toBeGreaterThan(0);
    expect(sim.acceptQuest(p, guild.id, hunt.id).ok).toBe(true);
    const coins = sim.inventoryOf(p).count(Item.Coin);
    for (let i = 0; i < hunt.kills!.need; i++) {
      const m = sim.monsters.spawnAt(hunt.kills!.kind!, p.x + 2, p.y, p.z);
      m.takeDamage(99999, sim, 'player', p.id);
    }
    expect(sim.progress.of(p.id).quests.some((q) => q.id === hunt.id)).toBe(false);
    expect(sim.inventoryOf(p).count(Item.Coin)).toBeGreaterThan(coins);
    expect(sim.reputation.get(p.id, 'guild')).toBeGreaterThan(0);
  });

  it('길드 납품 의뢰: 재료를 가져가 전달하면 보상을 받는다', () => {
    const sim = new Sim(11, { genVersion: 4, autoGenerate: true });
    const p = sim.startNewGame();
    for (let i = 0; i < 60; i++) sim.tick(0.1, []);
    const guild = sim.entities.ofType(Npc).find((n) => n.kind === 'guildmaster')!;
    p.x = guild.x; p.z = guild.z + 1; p.y = guild.y;
    const g = sim.quests.offers(guild, p).find((o) => o.kind === 'gather')!;
    expect(sim.acceptQuest(p, guild.id, g.id).ok).toBe(true);
    expect(sim.turnInQuests(p, guild.id).ok).toBe(false);
    sim.inventoryOf(p).add(g.cargo!.item, g.cargo!.n);
    expect(sim.turnInQuests(p, guild.id).ok).toBe(true);
    expect(sim.inventoryOf(p).count(g.cargo!.item)).toBe(0);
  });

  it('쓰러지면 가장 가까운 마을에서 깨어난다', () => {
    const sim = new Sim(11, { genVersion: 4, autoGenerate: true });
    const p = sim.startNewGame();
    for (let i = 0; i < 60; i++) sim.tick(0.1, []);
    p.x += 300; p.z += 200;
    sim.vitals.damage(p, 9999, '시험');
    sim.respawn(p);
    const g = sim.entities.ofType(Npc).find((n) => n.kind === 'guildmaster')!;
    expect(Math.hypot(p.x - g.x, p.z - g.z)).toBeLessThan(80);
  });

  it('저장하고 다시 열어도 마을 사람은 두 번 서지 않고, 쓰러뜨린 보스는 날수가 찰 때까지 안 나온다', () => {
    const sim = new Sim(11, { genVersion: 4, autoGenerate: true });
    sim.startNewGame();
    for (let i = 0; i < 60; i++) sim.tick(0.1, []);
    const count = sim.entities.ofType(Npc).filter((n) => n.kind === 'guildmaster').length;
    sim.monsters.restore({ slain: { 'lair:x': sim.clock.day }, ready: {} });
    const back = Sim.restore(JSON.parse(JSON.stringify(sim.snapshot())), { autoGenerate: true });
    for (let i = 0; i < 60; i++) back.tick(0.1, []);
    expect(back.entities.ofType(Npc).filter((n) => n.kind === 'guildmaster').length).toBe(count);
    expect(back.monsters.snapshot().slain['lair:x']).toBe(sim.clock.day);
  });

  it('던전 핵: 건드리면 두 물결이 몰려나오고, 모두 쓰러뜨리면 처음엔 후한 보상, 다음엔 보통 보상', () => {
    const sim = new Sim(11, { genVersion: 4, autoGenerate: true });
    const p = sim.startNewGame();
    const d = sim.gen.sites('dungeon', -3000, -3000, 3000, 3000)[0];
    p.x = d.x + 4; p.z = d.z; p.y = d.y;
    expect(sim.monsters.useCore(p, d.x, d.z).ok).toBe(true);
    const run = () => {
      for (let w = 0; w < 2; w++) {
        const mobs = sim.entities.ofType(Monster).filter((m) => m.trial);
        expect(mobs.length).toBe(5);
        for (const m of mobs) m.takeDamage(99999, sim, 'player', p.id);
        sim.entities.update(0.05);
      }
    };
    const coins = () => sim.inventoryOf(p).count(Item.Coin);
    const c0 = coins();
    run();
    const first = coins() - c0;
    expect(first).toBeGreaterThanOrEqual(150);
    expect(sim.entities.ofType(Monster).some((m) => m.trial)).toBe(false);
    expect(sim.monsters.useCore(p, d.x, d.z).ok).toBe(false); // 식는 중
    sim.clock.advance(sim.clock.dayLength);
    expect(sim.monsters.useCore(p, d.x, d.z).ok).toBe(true);
    const c1 = coins();
    run();
    const again = coins() - c1;
    expect(again).toBeGreaterThan(0);
    expect(again).toBeLessThan(first);
  });
});
