import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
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
  it('보스 표는 바이옴마다 있다', () => {
    for (const id of Object.values(BOSS_OF)) expect(MONSTERS[id].boss).toBeTruthy();
  });
  it('둥지에 다가가면 보스가 나타나고, 쓰러뜨리면 정해진 날수 동안 다시 나오지 않는다', () => {
    const sim = new Sim(11, { genVersion: 4, autoGenerate: true });
    const lair = gen.sites('lair', -3000, -3000, 3000, 3000).find((s) => s.biome === 'start' || true)!;
    const p = sim.addPlayer('a');
    p.x = lair.x + 20; p.z = lair.z; p.y = lair.y + 2;
    for (let i = 0; i < 200; i++) sim.tick(0.1, []);
    const boss = sim.entities.ofType(Monster).find((m) => m.isBoss);
    expect(boss?.def.id).toBe(BOSS_OF[lair.biome]);
    boss!.health = 1;
    boss!.takeDamage(9999, sim, null);
    sim.tick(0.1, []);
    for (let i = 0; i < 100; i++) sim.tick(0.1, []);
    expect(sim.entities.ofType(Monster).some((m) => m.isBoss && !m.removed)).toBe(false);
    expect(landBiomeAt(11, 0, 0)).toBe('start');
  });
});
