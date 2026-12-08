import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { Sim } from '../src/shared/sim';
import { Monster } from '../src/shared/entity/monster';
import { ThrownRock } from '../src/shared/entity/thrownRock';
import { MONSTERS } from '../src/shared/entity/monsterDefs';

const groundGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) d[lx + (lz << 4) + (ly << 8)] = cy * 16 + ly <= 36 ? Block.Stone : cy * 16 + ly <= 39 ? Block.Dirt : 0;
  return d;
};

/** 평평한 땅에서 몬스터 한 마리와 가만히 선 플레이어 한 명 (거리 d). 피해를 세고 죽지 않게 한다 */
function arena(kind: string, d: number) {
  const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
  const p = sim.addPlayer(8.5, 40, 8.5 + d);
  const hits: number[] = [];
  sim.vitals.damage = (_p, n) => (hits.push(n), false);
  const m = sim.monsters.spawnAt(kind, 8.5, 40, 8.5);
  m.yaw = Math.PI; // 플레이어가 있는 +z 쪽을 본다는 약속은 없으니 wind 에서 돌아본다
  const seen = new Set<string>();
  const run = (sec: number) => {
    for (let i = 0; i < sec * 20; i++) {
      sim.tick(0.05, []);
      if (m.action !== 'none') seen.add(m.action.split(':')[0]);
    }
  };
  return { sim, p, m, hits, seen, run };
}

describe('몬스터 공격 패턴', () => {
  it('모든 몬스터는 정의된 공격을 하나 이상 쓴다 (준비 → 실행 → 마무리)', () => {
    for (const def of Object.values(MONSTERS)) {
      const a = arena(def.id, def.keep ? def.keep : 3);
      a.run(25);
      expect([...a.seen].length, def.id).toBeGreaterThan(0);
      for (const k of a.seen) expect(def.attacks.some((x) => x.kind === k), `${def.id}:${k}`).toBe(true);
    }
  });

  it('멧돼지는 멀리서 힘을 모았다가 돌진해 들이받는다', () => {
    const a = arena('boar', 9);
    a.run(8);
    expect(a.seen.has('charge')).toBe(true);
    expect(a.hits.length).toBeGreaterThan(0);
  });

  it('슬라임은 뛰어올라 덮친다 (공중에 뜬다)', () => {
    const a = arena('slime', 5);
    let air = 0;
    for (let i = 0; i < 400; i++) {
      a.sim.tick(0.05, []);
      if (a.m.y > 40.8) air++;
    }
    expect(air).toBeGreaterThan(0);
    expect(a.hits.length).toBeGreaterThan(0);
  });

  it('골렘은 땅의 블록을 뜯어 바위로 던지고, 바위가 닿으면 피해를 준다', () => {
    const a = arena('golem', 11);
    const rocks: ThrownRock[] = [];
    for (let i = 0; i < 600 && !a.hits.length; i++) {
      a.sim.tick(0.05, []);
      rocks.push(...a.sim.entities.ofType(ThrownRock).filter((r) => !rocks.includes(r)));
    }
    expect(rocks.length).toBeGreaterThan(0);
  });

  it('용암 골렘의 운석: 하늘에서 바위 여러 개가 떨어진다', () => {
    const a = arena('lava_golem', 14);
    let max = 0;
    for (let i = 0; i < 600; i++) {
      a.sim.tick(0.05, []);
      max = Math.max(max, a.sim.entities.ofType(ThrownRock).length);
    }
    expect(max).toBeGreaterThanOrEqual(3);
  });

  it('준비 동작 중에 크게 밀려나면 공격이 끊긴다', () => {
    const a = arena('goblin', 2);
    let started = false;
    for (let i = 0; i < 100 && !started; i++) {
      a.sim.tick(0.05, []);
      started = a.m.action.endsWith(':wind');
    }
    expect(started).toBe(true);
    a.m.knockback(1, 0, 3);
    a.sim.tick(0.05, []);
    expect(a.m.action).toBe('none');
  });

  it('접속자에게도 지금 하는 공격이 보인다 (스냅샷)', () => {
    const a = arena('goblin', 2);
    for (let i = 0; i < 100 && !a.m.action.endsWith(':wind'); i++) a.sim.tick(0.05, []);
    const s = a.m.snapshot();
    expect(String(s.act)).toMatch(/:wind$/);
    expect(Monster.from(s, a.sim).action).toBe(s.act);
  });

  it('슬라임 왕이 내려찍어도 자기 발밑은 파이지 않고, 계속 플레이어에게 온다', () => {
    const a = arena('slime_king', 6);
    const under = (): number => a.sim.world.getBlock(8, 39, 8);
    a.run(20);
    expect(under()).not.toBe(0);
    expect(Math.hypot(a.m.x - a.p.x, a.m.z - a.p.z)).toBeLessThan(8);
  });

  it('구덩이에 빠진 몬스터는 뛰어올라 빠져나와 쫓는다', () => {
    for (const kind of ['goblin', 'slime_king']) {
      const a = arena(kind, 10);
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (const y of [38, 39]) a.sim.world.setBlock(8 + dx, y, 8 + dz, 0);
      a.m.y = 38;
      a.run(15);
      expect(Math.hypot(a.m.x - a.p.x, a.m.z - a.p.z), kind).toBeLessThan(4);
    }
  });
});
