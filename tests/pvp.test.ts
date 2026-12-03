import { describe, expect, it } from 'vitest';
import { Sim, SPAWN_RADIUS } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';
import { CONFIG } from '../src/shared/core/config';

function duel(pvp: boolean) {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 3, room: { maxPlayers: 4, pvp } });
  const a = sim.startNewGame();
  for (let i = 0; i < 5; i++) sim.world.ensureChunk(Math.floor(a.x / 16), Math.floor(a.y / 16) + (i - 2), Math.floor(a.z / 16));
  const b = sim.spawnPlayer();
  // b 를 a 바로 앞(북쪽 1.5 m)에 세운다
  b.x = a.x; b.z = a.z - 1.5; b.y = a.y;
  a.yaw = 0;
  a.pitch = 0;
  return { sim, a, b };
}

describe('PvP', () => {
  it('PvP 방에서는 근접 공격이 다른 플레이어에게 들어가고, 아닌 방에서는 들어가지 않는다', () => {
    for (const pvp of [true, false]) {
      const { sim, a, b } = duel(pvp);
      const hp = b.health;
      const r = sim.attack(a, 0, 0, -1);
      expect(r.ok).toBe(true);
      if (pvp) {
        expect(b.health).toBeLessThan(hp);
        expect(b.hurtCause).toBe('다른 플레이어');
      } else expect(b.health).toBe(hp);
      expect(a.health).toBe(CONFIG.vitals.maxHealth); // 자기 자신은 다치지 않는다
    }
  });

  it('PvP에서 죽으면 가진 것을 그 자리에 떨어뜨린다', () => {
    const { sim, a, b } = duel(true);
    sim.inventoryOf(b).add(Item.Stone, 2);
    b.health = 1;
    sim.attack(a, 0, 0, -1);
    expect(b.dead).toBe(true);
    expect(sim.inventoryOf(b).count(Item.Stone)).toBe(0);
    expect(sim.drops.some((d) => d.item === Item.Stone)).toBe(true);
  });

  it('총알도 PvP에서만 다른 플레이어를 맞힌다', () => {
    for (const pvp of [true, false]) {
      const { sim, a, b } = duel(pvp);
      const hp = b.health;
      sim.combat.spawnBullet(30, 80, 0, 'player', 0, a.id, 0, a.x, a.y + CONFIG.player.eye, a.z, 0, 0, -1);
      for (let i = 0; i < 20; i++) sim.tick(1 / 60, [{ moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false }, { moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false }]);
      expect(b.health < hp).toBe(pvp);
    }
  });

  it('방 설정이 저장에 들어가고 다시 불러오면 그대로다', () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3, room: { maxPlayers: 3, pvp: true } });
    sim.startNewGame();
    const back = Sim.restore(JSON.parse(JSON.stringify(sim.snapshot())), { autoGenerate: true });
    expect(back.room).toEqual({ maxPlayers: 3, pvp: true });
  });
});

describe('접속자 시작 위치', () => {
  it('시작 자리에서 반경 30 m 안의 뭍에 서고, 접속 순서마다 자리가 다르다', () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3 });
    const first = sim.startNewGame();
    const site = sim.gen.startSite()!;
    const spots: [number, number][] = [];
    for (let i = 0; i < 4; i++) {
      const p = sim.spawnPlayer();
      expect(Math.hypot(p.x - site.x - 0.5, p.z - site.z - 0.5)).toBeLessThanOrEqual(SPAWN_RADIUS + 1);
      expect(p.y).toBeGreaterThan(40); // 바다가 아니라 뭍
      spots.push([Math.floor(p.x), Math.floor(p.z)]);
    }
    expect(new Set(spots.map((s) => s.join())).size).toBeGreaterThan(1);
    void first;
  });
});
