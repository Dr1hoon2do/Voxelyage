import { describe, expect, it } from 'vitest';
import { bearingOf } from '../src/shared/systems/compass';

describe('나침반', () => {
  it('yaw 0 은 북, 왼쪽으로 돌면(yaw +) 서쪽, 오른쪽으로 돌면 동쪽이다', () => {
    expect(bearingOf(0)).toBeCloseTo(0);
    expect(bearingOf(Math.PI / 2)).toBeCloseTo(270);
    expect(bearingOf(-Math.PI / 2)).toBeCloseTo(90);
    expect(bearingOf(Math.PI)).toBeCloseTo(180);
  });

  it('여러 바퀴 돌아도 0~360 안에 있다', () => {
    for (const y of [7, -7, 20.5, -33.3, 100]) {
      const b = bearingOf(y);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(360);
    }
  });
});
