/**
 * WeatherSystem — 날씨. 월드 시계와 시드만으로 정해지는 순수한 함수라서 저장할 것이 없고,
 * 서버와 클라이언트가 같은 날씨를 본다 (멀리 가 있다 돌아와도 시간이 간 만큼 날씨가 흘러 있다).
 *
 *   clouds 0~1 구름 양, rain 0~1 비, storm 0~1 폭풍(센 바람·번개)
 * 폭풍은 바람을 세게 해서 배를 위험하게 만든다. 새 게임의 첫날 아침은 맑다.
 */
import { hash2, smoothstep, valueNoise2 } from '../core/noise';
import type { Sim } from '../sim';

export interface WeatherState {
  clouds: number;
  rain: number;
  storm: number;
  /** 바람 세기 배율 (평소 1) */
  wind: number;
  /** 번개 번쩍임 0~1 (평소 0) */
  flash: number;
}

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm';

const PERIOD_DAYS = 0.9; // 날씨가 한 번 바뀌는 데 걸리는 대략의 게임 일수
const STRIKE_EVERY = 6; // 초: 폭풍 중 번개가 칠 수 있는 간격

export class WeatherSystem {
  constructor(private readonly sim: Sim) {}

  /** 월드 시간 t(초)의 날씨 */
  at(t: number = this.sim.time): WeatherState {
    const day = this.sim.clock.dayLength;
    const n = valueNoise2(t / (day * PERIOD_DAYS), 5.3, this.sim.seed + 31);
    const grace = smoothstep(0.35, 0.6, t / day); // 첫날 아침은 맑게
    const clouds = smoothstep(0.34, 0.68, n) * grace;
    const rain = smoothstep(0.62, 0.8, n) * grace;
    const storm = smoothstep(0.8, 0.93, n) * grace;
    const o = this.sim.weatherOverride;
    if (o) {
      // 크리에이티브에서 고른 날씨
      const c = o === 'clear' ? 0 : o === 'cloudy' ? 0.8 : 1, r = o === 'rain' || o === 'storm' ? 0.9 : 0, st = o === 'storm' ? 1 : 0;
      return { clouds: c, rain: r, storm: st, wind: 1 + st * 1.1 + r * 0.3 + c * 0.1, flash: this.flash(t, st) };
    }
    return { clouds, rain, storm, wind: 1 + storm * 1.1 + rain * 0.3 + clouds * 0.1, flash: this.flash(t, storm) };
  }

  /** 지금 날씨를 말로 */
  kind(t: number = this.sim.time): WeatherKind {
    const w = this.at(t);
    return w.storm > 0.3 ? 'storm' : w.rain > 0.3 ? 'rain' : w.clouds > 0.45 ? 'cloudy' : 'clear';
  }

  /** 번개: 폭풍일 때 몇 초에 한 번 번쩍이고 금방 사라진다 */
  private flash(t: number, storm: number): number {
    if (storm < 0.3) return 0;
    const bucket = Math.floor(t / STRIKE_EVERY);
    let f = 0;
    for (const b of [bucket - 1, bucket]) {
      if (hash2(b, 9, this.sim.seed) > storm * 0.85) continue;
      const at = b * STRIKE_EVERY + hash2(b, 10, this.sim.seed) * (STRIKE_EVERY - 1);
      const d = t - at;
      if (d < 0 || d > 0.7) continue;
      // 번쩍-잠깐-번쩍
      f = Math.max(f, Math.exp(-d * 10) * 0.9, d > 0.2 ? Math.exp(-(d - 0.2) * 12) * 0.7 : 0);
    }
    return Math.min(1, f);
  }
}

export const WEATHER_NAME: Record<WeatherKind, string> = { clear: '맑음', cloudy: '흐림', rain: '비', storm: '폭풍' };
