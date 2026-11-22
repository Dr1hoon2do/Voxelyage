import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Sim } from '../src/shared/sim';
import { Npc } from '../src/shared/npc/npc';

/** y < 40 은 돌, 그 위는 공기. x > 20 은 물웅덩이 (y 38~39 가 물) */
function landGen() {
  return (cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let ly = 0; ly < 16; ly++)
      for (let lz = 0; lz < 16; lz++)
        for (let lx = 0; lx < 16; lx++) {
          const y = cy * 16 + ly, x = cx * 16 + lx;
          let id = y < 40 ? Block.Stone : 0;
          if (x > 20 && y >= 38 && y < 40) id = Block.Water;
          d[lx + (lz << 4) + (ly << 8)] = id;
        }
    return d;
  };
}
function world() {
  const sim = new Sim(5, { autoGenerate: true, generate: landGen() });
  for (let cx = -2; cx <= 3; cx++) for (let cz = -2; cz <= 2; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
  return sim;
}
const run = (sim: Sim, secs: number) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
};

describe('NPC 이동', () => {
  it('공중에서 시작해도 떨어져 땅에 선다', () => {
    const sim = world();
    sim.addPlayer(0, 41, 30);
    const n = sim.spawnNpc('merchant', 0.5, 46, 0.5, 0);
    run(sim, 2);
    expect(n.y).toBeCloseTo(40, 1);
  });

  it('집 둘레를 어슬렁거리지만 반경을 벗어나지 않는다. 서 있기만 하지 않는다', () => {
    const sim = world();
    sim.addPlayer(0, 41, 60); // 멀리 (플레이어를 바라보지 않는다)
    const n = sim.spawnNpc('merchant', 0.5, 40, 0.5, 0);
    let moved = 0, maxR = 0, walking = 0;
    let lx = n.x, lz = n.z;
    for (let i = 0; i < 60 * 90; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      moved += Math.hypot(n.x - lx, n.z - lz);
      lx = n.x; lz = n.z;
      maxR = Math.max(maxR, Math.hypot(n.x - n.homeX, n.z - n.homeZ));
      if (n.speed > 0.5) walking++;
      expect(n.y).toBeCloseTo(40, 1); // 평지: 항상 땅에 붙어 있다
    }
    expect(moved).toBeGreaterThan(5);
    expect(walking).toBeGreaterThan(60);
    expect(maxR).toBeLessThanOrEqual(n.wander + 0.6);
  });

  it('물에는 들어가지 않는다', () => {
    const sim = world();
    sim.addPlayer(0, 41, 60);
    const n = sim.spawnNpc('merchant', 19.5, 40, 0.5, 0);
    n.wander = 9;
    for (let i = 0; i < 60 * 120; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      expect(n.x).toBeLessThan(21.2);
    }
  });

  it('벽(한 칸 위 블록)은 오르고 두 칸 벽은 못 넘는다', () => {
    const sim = world();
    sim.addPlayer(0, 41, 60);
    sim.world.setBlock(3, 40, 0, Block.Stone); // 한 칸 턱
    for (let y = 40; y <= 42; y++) for (let z = -3; z <= 3; z++) sim.world.setBlock(6, y, z, Block.Stone); // 높은 벽 3칸
    const n = sim.spawnNpc('merchant', 1.5, 40, 0.5, 0);
    n.wander = 8;
    // 직접 걷기를 시험한다: 턱 쪽으로
    const body = (sim.entities as unknown as { body: { step(n: unknown, dt: number, vx: number, vz: number): void } }).body;
    for (let i = 0; i < 90; i++) body.step(n, TICK_DT, 2, 0);
    expect(n.x).toBeGreaterThan(3.5); // 턱을 올랐다
    expect(n.x).toBeLessThan(6 - 0.3 + 0.1); // 벽 앞에서 막혔다
    expect(n.y).toBeGreaterThanOrEqual(40);
  });

  it('가까이 온 플레이어를 바라보고 서서 마주 본다', () => {
    const sim = world();
    const p = sim.addPlayer(0.5, 40, 4.5); // 정남쪽 4 m
    const n = sim.spawnNpc('merchant', 0.5, 40, 0.5, Math.PI / 2);
    p.x = 0.5; p.z = 2.5; // 2 m: 말 거는 거리
    for (let i = 0; i < 120; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      p.x = 0.5; p.z = 2.5; p.vx = p.vz = 0;
    }
    // 플레이어는 +z 쪽 → 전방 (−sin, −cos) 이 +z 를 가리키려면 yaw = π
    expect(Math.abs(Math.abs(n.yaw) - Math.PI)).toBeLessThan(0.15);
    expect(n.speed).toBeLessThan(0.3);
  });

  it('멀리서 플레이어를 보면 머리만 돌린다', () => {
    const sim = world();
    const p = sim.addPlayer(4.5, 40, 0.5);
    const n = sim.spawnNpc('merchant', 0.5, 40, 0.5, Math.PI); // 남(+z) 쪽을 본다 → 플레이어는 +x(오른쪽/왼쪽)
    for (let i = 0; i < 20; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      p.x = 4.5; p.z = 0.5;
    }
    expect(Math.abs(n.headYaw)).toBeGreaterThan(0.3);
  });

  it('저장하면 집 위치가 이어진다', () => {
    const sim = world();
    const n = sim.spawnNpc('merchant', 0.5, 40, 0.5, 0);
    n.homeX = 7;
    const back = Sim.restore(structuredClone(sim.snapshot()), { autoGenerate: true });
    expect(back.entities.ofType(Npc)[0].homeX).toBe(7);
  });
});

describe('플레이어와 엔티티 충돌', () => {
  it('플레이어는 NPC 를 통과하지 못한다', () => {
    const sim = world();
    const p = sim.addPlayer(0.5, 40, 4.5);
    const n = sim.spawnNpc('merchant', 0.5, 40, 0.5, 0);
    n.wander = 0.1; // 제자리
    for (let i = 0; i < 30; i++) sim.tick(TICK_DT, [emptyInput()]);
    // 북(-z)으로 NPC 쪽으로 계속 걷는다
    for (let i = 0; i < 60 * 3; i++) {
      sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: 1 }]);
      p.x = p.x; // yaw 0 = -z 방향
    }
    expect(p.z).toBeGreaterThan(n.z + 0.5); // 몸이 겹치지 않는다 (반지름 0.3 + 0.3)
  });

  it('NPC 도 플레이어 쪽으로 걸어 들어가지 않는다', () => {
    const sim = world();
    const p = sim.addPlayer(0.5, 40, 0.5);
    const n = sim.spawnNpc('merchant', 1.5, 40, 0.5, 0);
    const body = (sim.entities as unknown as { body: { obstacles: unknown; step(n: unknown, dt: number, vx: number, vz: number): void } }).body;
    body.obstacles = [p];
    for (let i = 0; i < 120; i++) body.step(n, TICK_DT, -2, 0); // 플레이어 쪽(-x)으로 걷게 시킨다
    expect(n.x).toBeGreaterThan(p.x + 0.55);
  });

  it('엔티티의 충돌 몸은 틱마다 따라오고, 사라지면 지워진다. 찌는 몸이 없다', () => {
    const sim = world();
    sim.addPlayer(0, 41, 30);
    const n = sim.spawnNpc('merchant', 0.5, 40, 0.5, 0);
    sim.tick(TICK_DT, [emptyInput()]);
    expect(sim.physics.entities.count).toBe(1);
    sim.entities.remove(n.id);
    sim.tick(TICK_DT, [emptyInput()]);
    expect(sim.physics.entities.count).toBe(0);
  });
});
