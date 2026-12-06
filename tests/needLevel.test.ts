import { describe, expect, it } from 'vitest';
import { needLevel } from '../src/shared/systems/needLevel';

const LOW = 0.4;
// 점수 100 = 0.4, 140 = 0.64, 50 = 0.2, 200 = 1
describe('허기·갈증 표시 단계', () => {
  it('140 이상은 정상(0칸)', () => {
    expect(needLevel(1, LOW)).toBe(0);
    expect(needLevel(0.64, LOW)).toBe(0);
  });
  it('100~140 은 1칸', () => {
    expect(needLevel(0.639, LOW)).toBe(1);
    expect(needLevel(0.4, LOW)).toBe(1);
  });
  it('50~100 은 2칸', () => {
    expect(needLevel(0.399, LOW)).toBe(2);
    expect(needLevel(0.2, LOW)).toBe(2);
  });
  it('0 초과~50 은 3칸, 0 은 4칸', () => {
    expect(needLevel(0.199, LOW)).toBe(3);
    expect(needLevel(0.001, LOW)).toBe(3);
    expect(needLevel(0, LOW)).toBe(4);
  });
});
