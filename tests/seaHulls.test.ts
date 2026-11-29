import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { Ship } from '../src/shared/ships/ship';
import { HULLS, buildHull } from '../src/shared/ships/seaHulls';
import { stationsOf } from '../src/shared/ships/shipStations';
import { Sim } from '../src/shared/sim';

function ocean() {
  return (_cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let i = 0; i < 4096; i++) {
      const y = cy * 16 + (i >> 8);
      d[i] = y < 8 ? Block.Stone : y <= SEA_Y ? Block.Water : 0;
    }
    return d;
  };
}

describe('NPC 선체 설계', () => {
  it('설계는 모두 9종이고 크기마다 3종이다', () => {
    expect(HULLS).toHaveLength(9);
    for (const size of ['small', 'medium', 'large'] as const) expect(HULLS.filter((h) => h.size === size)).toHaveLength(3);
    expect(new Set(HULLS.map((h) => h.id)).size).toBe(9);
  });

  for (const d of HULLS) {
    it(`${d.name}: 자리가 있고, 물에 뜨고, 돛을 펴도 뒤집히지 않는다`, () => {
      const sim = new Sim(1, { autoGenerate: true, generate: ocean() });
      const ship = new Ship(sim.nextShipId++);
      buildHull(ship, d);
      ship.placeAt(0, SEA_LEVEL - 2.1, 0);
      sim.ships.push(ship);
      sim.windAngleOverride = -Math.PI / 2;
      const st = stationsOf(ship);
      expect(st.some((s) => s.kind === 'helm')).toBe(true);
      expect(st.filter((s) => s.kind === 'sail').length).toBe(d.masts.length);
      expect(ship.cannonCells.length / 3).toBe(d.cannonRows.length * 2);
      sim.crew.ordersOf(ship.id).sails = 'full';
      for (let i = 0; i < Math.round(40 / TICK_DT); i++) sim.tick(TICK_DT, []);
      const up = ship.localToWorld(0, 1, 0, { x: 0, y: 0, z: 0 }).y - ship.localToWorld(0, 0, 0, { x: 0, y: 0, z: 0 }).y;
      expect(up).toBeGreaterThan(0.85);
      expect(ship.y).toBeGreaterThan(SEA_LEVEL - 6);
      expect(ship.y).toBeLessThan(SEA_LEVEL + 2);
    });
  }
});
