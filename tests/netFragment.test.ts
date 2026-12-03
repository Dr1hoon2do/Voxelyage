import { describe, expect, it } from 'vitest';
import { Reassembler, split } from '../src/shared/net/fragment';

describe('메시지 조각내기', () => {
  it('큰 메시지를 쪼갰다가 순서가 바뀌어도 원래대로 합친다', () => {
    const text = '가나다|라마바'.repeat(5000);
    const frames = split(text, 7, 1000);
    expect(frames.length).toBeGreaterThan(5);
    const re = new Reassembler();
    let out: string | null = null;
    for (const f of [...frames].reverse()) out = re.push(f) ?? out;
    expect(out).toBe(text);
  });

  it('작은 메시지는 한 조각이고, 두 메시지가 섞여 와도 따로 합친다', () => {
    const re = new Reassembler();
    expect(re.push(split('짧다', 1)[0])).toBe('짧다');
    const a = split('A'.repeat(50), 2, 20), b = split('B'.repeat(50), 3, 20);
    const got: string[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) for (const f of [a[i], b[i]]) if (f) { const r = re.push(f); if (r) got.push(r[0]); }
    expect(got.sort()).toEqual(['A', 'B']);
  });

  it('깨진 조각은 무시한다', () => {
    const re = new Reassembler();
    expect(re.push('이상한 글')).toBeNull();
    expect(re.push('1|9|2|x')).toBeNull();
  });
});
