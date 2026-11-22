import { describe, expect, it } from 'vitest';
import { TICK_DT } from '../src/shared/core/constants';
import { CONFIG } from '../src/shared/core/config';
import { emptyInput } from '../src/shared/player';
import { sailForce } from '../src/shared/ships/sail';
import { Sim } from '../src/shared/sim';

/** 선수 -z, 우현 +x 인 배의 돛 힘. 바람이 불어오는 방향 = 선수에서 우현으로 fromDeg, 돛 각도 trim(rad, + = 우현) */
function force(fromDeg: number, trim: number, set = 1, ship = 0) {
  const a = (fromDeg * Math.PI) / 180;
  const wx = -Math.sin(a) * CONFIG.ship.windSpeed;
  const wz = Math.cos(a) * CONFIG.ship.windSpeed;
  const out = new Float64Array(2);
  sailForce(CONFIG.ship.sail, 1, set, trim, wx, wz, 0, -ship, 0, -1, 1, 0, out);
  return { fwd: -out[1], side: out[0] };
}

describe('sailForce (돛 각도를 플레이어가 정한다)', () => {
  it('뒷바람에서는 돛을 활짝 벌려야 민다. 중심선에 두면 펄럭인다', () => {
    expect(force(180, 1.4).fwd).toBeGreaterThan(force(180, 0).fwd + 5);
    expect(force(180, -1.4).fwd).toBeGreaterThan(force(180, 0).fwd + 5);
  });
  it('옆바람에서는 돛을 바람 반대쪽으로 알맞게 내밀어야 가장 잘 민다', () => {
    // 바람이 우현에서 오면 붐은 좌현(음수)으로
    const good = force(90, -0.7).fwd;
    expect(good).toBeGreaterThan(0);
    expect(good).toBeGreaterThan(force(90, 0).fwd);
    expect(good).toBeGreaterThan(force(90, 0.7).fwd); // 반대쪽으로 내밀면 오히려 덜 민다
    expect(good).toBeGreaterThan(force(90, -1.45).fwd);
  });
  it('돛이 바람과 나란하면(펄럭임) 옆으로 미는 힘이 거의 없다', () => {
    expect(Math.abs(force(90, 1.45).side)).toBeLessThan(Math.abs(force(90, -0.7).side) * 0.3);
  });
  it('좌우 대칭이다', () => {
    for (const [d, t] of [[30, -0.2], [90, -0.7], [135, -1.0]] as const) {
      const r = force(d, t), l = force(-d, -t);
      expect(l.fwd).toBeCloseTo(r.fwd, 6);
      expect(l.side).toBeCloseTo(-r.side, 6);
    }
  });
  it('배가 빨라질수록 겉보기 바람이 약해져 힘이 줄고, 접으면 힘이 없다', () => {
    expect(force(180, 1.4, 1, 5).fwd).toBeLessThan(force(180, 1.4, 1, 0).fwd);
    expect(force(180, 1.4, 0.5).fwd).toBeCloseTo(force(180, 1.4, 1).fwd / 2, 6);
    expect(Math.abs(force(180, 1.4, 0).fwd)).toBe(0);
  });
});

describe('돛단배 시뮬레이션', () => {
  function sail(fromDeg: number, trim: number, secs: number) {
    const sim = new Sim(1234, { autoGenerate: true });
    const { ship } = sim.setupNewGame();
    for (let i = 0; i < 120; i++) sim.tick(TICK_DT, [emptyInput()]);
    const f = ship.forward({ x: 0, y: 0, z: 0 });
    sim.windAngleOverride = Math.atan2(f.z, f.x) + (fromDeg * Math.PI) / 180 + Math.PI;
    ship.sailSet = 1;
    ship.sailTrim = trim;
    for (let i = 0; i < 60 * secs; i++) {
      ship.wy = 0; // 키를 고정해 선수 방향을 지킨다
      sim.tick(TICK_DT, [emptyInput()]);
    }
    return ship.forwardSpeed;
  }
  it('돛을 접으면 가지 않고, 알맞게 펴면 달린다', () => {
    expect(Math.abs(sail(180, 0, 6))).toBeLessThan(1.2); // 중심선에 둔 돛은 펄럭인다
    expect(sail(180, 1.4, 6)).toBeGreaterThan(3);
  });
  it('옆바람에서도 좋은 각도라야 달린다', () => {
    expect(sail(90, -0.7, 6)).toBeGreaterThan(sail(90, 0, 6) + 1.5);
  });
  it('좌우 어느 쪽 바람이든 비슷하게 달린다', () => {
    expect(sail(-135, 1.0, 6)).toBeCloseTo(sail(135, -1.0, 6), 0);
  });
});

describe('방향타와 기울기', () => {
  function setup(wind: number, fromDeg: number) {
    const sim = new Sim(1234, { autoGenerate: true });
    const { ship } = sim.setupNewGame();
    for (let i = 0; i < 120; i++) sim.tick(TICK_DT, [emptyInput()]);
    const f = ship.forward({ x: 0, y: 0, z: 0 });
    sim.windAngleOverride = Math.atan2(f.z, f.x) + (fromDeg * Math.PI) / 180 + Math.PI;
    (CONFIG.ship as any).windSpeed = wind;
    return { sim, ship };
  }
  const WIND = 8;

  it('방향타 블록이 없으면 조타륜을 돌려도 배가 돌지 않는다', () => {
    const { sim, ship } = setup(WIND, 180);
    ship.sailSet = 1;
    ship.sailTrim = 1.4;
    for (let i = 0; i < 60 * 4; i++) sim.tick(TICK_DT, [emptyInput()]);
    const h0 = Math.atan2(ship.R[2], ship.R[8]);
    ship.steer = 1;
    for (let i = 0; i < 60 * 4; i++) sim.tick(TICK_DT, [emptyInput()]);
    const turnWith = Math.abs(Math.atan2(Math.sin(Math.atan2(ship.R[2], ship.R[8]) - h0), Math.cos(Math.atan2(ship.R[2], ship.R[8]) - h0)));

    const b = setup(WIND, 180);
    b.ship.rudders = new Int32Array(0);
    const orig = b.ship.prepare.bind(b.ship);
    b.ship.prepare = () => { orig(); b.ship.rudders = new Int32Array(0); }; // 방향타 칸을 없앤 것과 같다
    b.ship.sailSet = 1;
    b.ship.sailTrim = 1.4;
    for (let i = 0; i < 60 * 4; i++) b.sim.tick(TICK_DT, [emptyInput()]);
    const g0 = Math.atan2(b.ship.R[2], b.ship.R[8]);
    b.ship.steer = 1;
    for (let i = 0; i < 60 * 4; i++) b.sim.tick(TICK_DT, [emptyInput()]);
    const turnWithout = Math.abs(Math.atan2(Math.sin(Math.atan2(b.ship.R[2], b.ship.R[8]) - g0), Math.cos(Math.atan2(b.ship.R[2], b.ship.R[8]) - g0)));
    expect(turnWith).toBeGreaterThan(0.3);
    expect(turnWithout).toBeLessThan(turnWith * 0.3);
  });

  it('옆바람에 풀세일이면 크게 기울지만, 돛을 줄이면 덜 기울고 바로 뒤집히지는 않는다', () => {
    const heel = (set: number) => {
      const { sim, ship } = setup(WIND, 90);
      ship.sailSet = set;
      ship.sailTrim = -0.7;
      let minUp = 1;
      for (let i = 0; i < 60 * 8; i++) {
        ship.wy = 0;
        sim.tick(TICK_DT, [emptyInput()]);
        minUp = Math.min(minUp, ship.R[4]);
      }
      return minUp;
    };
    const full = heel(1), half = heel(0.5);
    expect(full).toBeGreaterThan(0.3); // 풀세일이어도 곧바로 뒤집히지는 않는다
    expect(full).toBeLessThan(0.97); // 눈에 띄게 기운다
    expect(half).toBeGreaterThan(full); // 줄이면 덜 기운다
  });

  it('폭풍에 풀세일이면 뒤집힐 수 있다 (플레이어의 몫)', () => {
    const { sim, ship } = setup(22, 90);
    ship.sailSet = 1;
    ship.sailTrim = -0.7;
    let minUp = 1;
    for (let i = 0; i < 60 * 10; i++) {
      ship.wy = 0;
      sim.tick(TICK_DT, [emptyInput()]);
      minUp = Math.min(minUp, ship.R[4]);
    }
    (CONFIG.ship as any).windSpeed = WIND;
    expect(minUp).toBeLessThan(0.2);
  });
});
