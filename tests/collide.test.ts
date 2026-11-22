import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Ship } from '../src/shared/ships/ship';
import { buildSloop } from '../src/shared/ships/shipBuilder';
import { Sim } from '../src/shared/sim';

function oceanGen() {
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
function setup() {
  const sim = new Sim(1, { autoGenerate: true, generate: oceanGen() });
  const ship = new Ship(sim.nextShipId++);
  buildSloop(ship);
  ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
  sim.ships.push(ship);
  sim.addPlayer(100, 60, 100);
  return { sim, ship };
}
function log(sim: Sim, n: number, x: number, y: number, z: number, horizontal = true) {
  const d = new Ship(sim.nextShipId++);
  for (let i = 0; i < n; i++) d.body.setBlock(horizontal ? i : 0, horizontal ? 0 : i, 0, Block.Log);
  d.debris = true;
  d.placeAt(x, y, z);
  sim.ships.push(d);
  return d;
}

describe('구조물끼리 충돌', () => {
  it('떨어지는 통나무가 선박 갑판을 유령처럼 통과하지 않고 위에 얹힌다', () => {
    const { sim, ship } = setup();
    run(sim, 6); // 배가 자리를 잡는다
    const deckTop = ship.y + 3; // 대략 갑판 위
    const d = log(sim, 3, ship.x - 1, ship.y + 8, ship.z - 0.5);
    run(sim, 6);
    // 통나무는 선박 안쪽(선창)으로 빠지지 않고 선박 몸체와 같은 높이대 위쪽에 있다
    expect(d.y).toBeGreaterThan(ship.y + 0.5);
    expect(sim.ships).toContain(d);
    void deckTop;
  });

  it('옆에서 빠르게 날아온 통나무는 선체에 막히고, 선박은 충격을 받아 밀린다', () => {
    const { sim, ship } = setup();
    run(sim, 4);
    const d = log(sim, 3, ship.x - 9, ship.y + 2.5, ship.z);
    d.vx = 14;
    d.noSolidify = true;
    let maxShipVx = 0;
    let maxLogX = -1e9;
    for (let i = 0; i < 180; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      maxShipVx = Math.max(maxShipVx, ship.vx);
      maxLogX = Math.max(maxLogX, d.x);
    }
    expect(maxShipVx).toBeGreaterThan(0.05); // 운동량이 전달됐다
    expect(maxLogX).toBeLessThan(ship.x + 6); // 반대편 끝까지 뚫고 지나가지 않았다
  });

  it('두 선박이 부딪히면 서로 밀어낸다', () => {
    const { sim, ship } = setup();
    const other = new Ship(sim.nextShipId++);
    buildSloop(other);
    other.placeAt(-3, SEA_LEVEL - 2.1, 20);
    sim.ships.push(other);
    run(sim, 3);
    other.vz = -9;
    other.wake();
    let minGap = 1e9;
    for (let i = 0; i < 480; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      minGap = Math.min(minGap, Math.abs(other.z - ship.z));
    }
    // 서로 겹치지 않는다: 두 중심 사이가 몸체 길이(11)에 가깝게 유지된다
    expect(minGap).toBeGreaterThan(8);
    expect(ship.vz).not.toBe(0);
  });
});
