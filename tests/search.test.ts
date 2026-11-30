import { describe, expect, it } from 'vitest';
import { chosung, matches } from '../src/client/ui/search';

describe('이름 검색', () => {
  it('글자 일부와 영문 대소문자 무시', () => {
    expect(matches('소나무 판자', '판자')).toBe(true);
    expect(matches('Iron', 'ir')).toBe(true);
    expect(matches('커틀러스', '권총')).toBe(false);
    expect(matches('아무거나', '')).toBe(true);
  });

  it('초성만 쳐도 찾는다', () => {
    expect(chosung('판자')).toBe('ㅍㅈ');
    expect(matches('소나무 판자', 'ㅍㅈ')).toBe(true);
    expect(matches('참나무 판자', 'ㅅㄴㅁ')).toBe(false);
    expect(matches('소나무 판자', 'ㅅㄴㅁ')).toBe(true);
    expect(matches('풀 로프', 'ㅍㄹㅍ')).toBe(true);
  });
});
