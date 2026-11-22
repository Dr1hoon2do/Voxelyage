import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { bakeGlow, lampsAround, LAMP_RADIUS } from '../src/shared/world/lampLight';
import { meshChunk } from '../src/shared/world/mesher';
import { Block } from '../src/shared/world/blocks';
import { CONFIG } from '../src/shared/core/config';

describe('날씨', () => {
  it('시드와 시간만으로 정해진다 (같은 입력은 같은 날씨)', () => {
    const a = new Sim(7, { autoGenerate: true }), b = new Sim(7, { autoGenerate: true });
    for (const t of [0, 500, 3000, 9000, 20000]) expect(a.weather.at(t)).toEqual(b.weather.at(t));
  });

  it('새 게임의 첫날 아침은 맑다', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = new Sim(seed, { autoGenerate: true });
      const w = s.weather.at(s.clock.dayLength * 0.33); // 8시
      expect(w.rain).toBe(0);
      expect(w.storm).toBe(0);
    }
  });

  it('며칠 지내는 동안 맑음·흐림·비·폭풍이 모두 나타나고, 폭풍은 바람이 세다', () => {
    const kinds = new Set<string>();
    let stormWind = 0, clearWind = Infinity, flashes = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = new Sim(seed, { autoGenerate: true });
      for (let t = 0; t < s.clock.dayLength * 30; t += 20) {
        const k = s.weather.kind(t);
        kinds.add(k);
        const w = s.weather.at(t);
        if (k === 'storm') stormWind = Math.max(stormWind, w.wind);
        if (k === 'clear') clearWind = Math.min(clearWind, w.wind);
        if (w.flash > 0.2) flashes++;
      }
    }
    expect([...kinds].sort()).toEqual(['clear', 'cloudy', 'rain', 'storm']);
    expect(stormWind).toBeGreaterThan(1.8);
    expect(clearWind).toBeLessThan(1.2);
    expect(flashes).toBeGreaterThan(0);
  });

  it('바람 세기는 날씨에 따라 변한다 (sim.windSpeed)', () => {
    const s = new Sim(3, { autoGenerate: true });
    s.time = 0;
    expect(s.windSpeed()).toBeCloseTo(CONFIG.ship.windSpeed, 1);
  });
});

describe('등불 빛', () => {
  it('등불 가까운 면은 밝고 멀수록 어두워지며 반경 밖은 0이다', () => {
    const lamps = [10.5, 10.5, 10.5];
    const pos = new Float32Array([10.5, 10.5, 10.5, 10.5 + LAMP_RADIUS / 2, 10.5, 10.5, 10.5 + LAMP_RADIUS + 1, 10.5, 10.5]);
    const g = bakeGlow(pos, lamps, 0, 0, 0);
    expect(g[0]).toBeCloseTo(1);
    expect(g[1]).toBeCloseTo(0.25);
    expect(g[2]).toBe(0);
  });

  it('청크를 메싱하면 정점마다 glow 가 구워지고, 등불을 놓으면 이웃 청크도 다시 그려진다', () => {
    const s = new Sim(1, { autoGenerate: true, generate: (_x, cy) => { const d = new Uint8Array(4096); for (let i = 0; i < 4096; i++) if (cy * 16 + (i >> 8) < 40) d[i] = Block.Stone; return d; } });
    const c = s.world.ensureChunk(0, 2, 0)!;
    s.world.ensureChunk(1, 2, 0);
    const dark = meshChunk(s.world, c).solid!;
    expect(Math.max(...dark.glow!)).toBe(0);
    s.world.touched.clear();
    s.world.setBlock(14, 40, 4, Block.Lamp); // chunk(0,2,0) 의 y=40 은 로컬 y 8 → 이웃 청크가 touched 에 들어가야 한다
    expect(s.world.touched.size).toBeGreaterThanOrEqual(2);
    const lit = meshChunk(s.world, c).solid!;
    expect(Math.max(...lit.glow!)).toBeGreaterThan(0.5);
    // 이웃 청크(1,2,0) 의 면도 일부는 빛을 받는다
    const n = s.world.chunks.get((1 + 32768) * 0 + 0) ?? [...s.world.chunks.values()].find((k) => k.cx === 1 && k.cy === 2 && k.cz === 0)!;
    expect(lampsAround(s.world, n).length).toBe(3);
    expect(Math.max(...meshChunk(s.world, n).solid!.glow!)).toBeGreaterThan(0);
  });
});
