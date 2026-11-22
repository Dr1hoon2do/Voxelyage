import { describe, expect, it } from 'vitest';
import { TICK_DT } from '../src/shared/constants';
import { CONFIG } from '../src/shared/config';
import { emptyInput } from '../src/shared/player';
import { sailForce } from '../src/shared/sail';
import { Sim } from '../src/shared/sim';

/** 선수 -z, 우현 +x 인 배의 돛 힘. 바람이 불어오는 방향 = 선수에서 우현으로 fromDeg */
function force(fromDeg: number, set = 1, ship = 0) {
  const a = (fromDeg * Math.PI) / 180;
  // 선수=(0,-1), 우현=(1,0). 불어 오는 방향 단위벡터 = 선수*cos + 우현*sin. 바람 속도 = 그 반대
  const wx = -Math.sin(a) * CONFIG.ship.windSpeed;
  const wz = Math.cos(a) * CONFIG.ship.windSpeed;
  const out = new Float64Array(2);
  sailForce(CONFIG.ship.sail, 1, set, wx, wz, 0, -ship, 0, -1, 1, 0, out);
  return { fwd: -out[1], side: out[0] };
}

describe('sailForce', () => {
  it('맞바람에서는 앞으로 나아가는 힘이 없다', () => {
    expect(force(0).fwd).toBeLessThanOrEqual(0);
    expect(force(20).fwd).toBeLessThanOrEqual(0);
  });
  it('옆바람부터 뒷바람까지는 앞으로 민다', () => {
    for (const d of [90, 120, 150, 180]) expect(force(d).fwd).toBeGreaterThan(0);
  });
  it('좌우 대칭이다', () => {
    for (const d of [30, 90, 135]) {
      const r = force(d), l = force(-d);
      expect(l.fwd).toBeCloseTo(r.fwd, 6);
      expect(l.side).toBeCloseTo(-r.side, 6);
    }
  });
  it('배가 빨라질수록 겉보기 바람이 약해져 힘이 줄어든다', () => {
    expect(force(180, 1, 5).fwd).toBeLessThan(force(180, 1, 0).fwd);
  });
  it('돛을 뒤로 걸면 선수 반대로 민다', () => {
    expect(force(180, -1).fwd).toBeLessThan(0);
    expect(Math.abs(force(90, 0).fwd)).toBe(0);
  });
});

describe('돛단배 시뮬레이션', () => {
  function sail(fromDeg: number, secs: number) {
    const sim = new Sim(1234, { autoGenerate: true });
    const { ship } = sim.setupNewGame();
    for (let i = 0; i < 120; i++) sim.tick(TICK_DT, [emptyInput()]);
    const f = ship.forward({ x: 0, y: 0, z: 0 });
    sim.windAngleOverride = Math.atan2(f.z, f.x) + (fromDeg * Math.PI) / 180 + Math.PI;
    ship.throttle = 1;
    for (let i = 0; i < 60 * secs; i++) {
      ship.wy = 0; // 키를 잡고 있다고 보고 선수 방향을 고정
      sim.tick(TICK_DT, [emptyInput()]);
    }
    return ship.forwardSpeed;
  }
  it('맞바람에서는 가지 못하고, 옆·뒷바람에서는 달린다', () => {
    expect(Math.abs(sail(0, 7))).toBeLessThan(0.5);
    expect(sail(90, 7)).toBeGreaterThan(2.5);
    expect(sail(135, 7)).toBeGreaterThan(sail(90, 7));
  });
  it('좌우 어느 쪽 바람이든 비슷하게 달린다', () => {
    expect(sail(-135, 7)).toBeCloseTo(sail(135, 7), 0);
  });
});
