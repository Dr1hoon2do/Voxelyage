import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Ship } from '../src/shared/ships/ship';
import { Block } from '../src/shared/world/blocks';

const idle = { moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false };
function setup(speed: number) {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
  const p = sim.startNewGame();
  sim.fauna.auto = false;
  const ship = new Ship(sim.nextShipId++);
  ship.debris = true;
  for (let y = 0; y < 5; y++) ship.body.setBlock(0, y, 0, Block.Log); // 쓰러지는 나무 줄기
  ship.refresh();
  ship.placeAt(p.x + 6, p.y + 0.1, p.z - 0.5);
  ship.vx = -speed;
  sim.ships.push(ship);
  return { sim, p, ship };
}

describe('구조물과 생명체의 충돌 피해', () => {
  it('빠른 구조물에 부딪힌 소는 피해를 입고, 아주 세게 부딪히면 구조물 칸도 상한다', () => {
    const { sim, p, ship } = setup(40);
    const boar = sim.fauna.spawnLandAt('cow', p.x + 5.6, p.y, p.z);
    const hp = boar.health;
    sim.impacts.applyBodies();
    expect(boar.health).toBeLessThan(hp);
    let hurt = 0;
    for (let y = 0; y < 5; y++) if (ship.body.getBlock(0, y, 0) === 0 || ship.body.getDamage(0, y, 0) > 0) hurt++;
    expect(hurt).toBeGreaterThan(0);
  });

  it('약하게 부딪히면(경도 이하) 생명체는 피해가 없다', () => {
    const { sim, p } = setup(2.0);
    const boar = sim.fauna.spawnLandAt('boar', p.x + 5.6, p.y, p.z);
    const hp = boar.health;
    sim.impacts.applyBodies();
    expect(boar.health).toBe(hp);
  });

  it('플레이어도 같은 규칙으로 피해를 입는다', () => {
    const { sim, p } = setup(9);
    p.x += 5.8;
    p.health = 100;
    sim.impacts.applyBodies();
    expect(p.health).toBeLessThan(100);
    expect(p.hurtCause).toBe('구조물에 부딪힘');
    void idle;
  });
});
