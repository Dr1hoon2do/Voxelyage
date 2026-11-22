/**
 * WorldClock — 월드 시계. 하루는 현실 CONFIG.time.dayRealSeconds 초(기본 20분)이고 하루는 24시간이다.
 *
 * 월드 시간은 시뮬레이션이 돌아가는 동안만 흐르고 저장된다. 아이템의 유통기한, 허기, 상인 재입고 같은 '시간이 걸리는 규칙'은
 * 아이템마다 남은 시간을 줄이지 않고 전부 이 시계를 기준으로 (지금 − 만든 시각)으로 계산한다.
 * 그래서 멀리 있거나 불러오지 않은 곳의 물건도 정확하게 늙는다.
 */
import { CONFIG } from '../core/config';

export class WorldClock {
  /** 월드가 시작된 뒤 흐른 시간 (초) */
  seconds = 0;

  /** 하루의 길이 (초) */
  get dayLength(): number {
    return CONFIG.time.dayRealSeconds;
  }
  /** 게임 한 시간의 길이 (초) */
  get hourLength(): number {
    return this.dayLength / 24;
  }

  advance(dt: number): void {
    this.seconds += dt;
  }

  /** 하루의 몇 시인가 (0 이상 24 미만) */
  get hour(): number {
    return ((this.seconds % this.dayLength) / this.dayLength) * 24;
  }
  /** 몇 번째 날인가 (1부터) */
  get day(): number {
    return Math.floor(this.seconds / this.dayLength) + 1;
  }
  /** 월드 시작 후 지난 게임 시간 수 (정수). 아이템에 '만든 시각'으로 적는 값 */
  get hourStamp(): number {
    return Math.floor(this.seconds / this.hourLength);
  }
  /** 밤인가 (20시~6시) */
  get isNight(): boolean {
    const h = this.hour;
    return h >= 20 || h < 6;
  }
  /** 낮의 밝기 0(한밤)~1(한낮). 하늘 색 등 연출에 쓴다 */
  get daylight(): number {
    const h = this.hour;
    // 6시 해돋이, 18시 해넘이, 앞뒤 1.5시간 동안 서서히 바뀐다
    const up = Math.min(1, Math.max(0, (h - 5) / 2));
    const down = Math.min(1, Math.max(0, (20 - h) / 2));
    return Math.min(up, down);
  }

  /** 하루 중 시각(시)으로 맞춘다. 오늘 날짜는 그대로 */
  setHour(hour: number): void {
    const base = Math.floor(this.seconds / this.dayLength) * this.dayLength;
    this.seconds = base + (hour / 24) * this.dayLength;
  }

  /** '3일차 08:30' */
  label(): string {
    const h = Math.floor(this.hour);
    const m = Math.floor((this.hour - h) * 60);
    return `${this.day}일차 ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
