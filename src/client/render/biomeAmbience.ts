/**
 * BiomeAmbience — 바다 바이옴마다 하늘·빛의 색과 안개 거리를 조금씩 다르게 한다.
 * 바이옴 경계를 넘으면 몇 초에 걸쳐 서서히 바뀐다. 색은 곱해지므로 밤에는 어두운 채로 색만 띤다.
 */
import * as THREE from 'three';
import { seaBiomeAt, type SeaBiomeId } from '../../shared/world/seaBiomes';

interface Ambience {
  /** 하늘과 빛에 곱할 색 */
  tint: number;
  /** 0 이면 그대로, 1 이면 tint 색 그대로 곱한다 */
  strength: number;
  /** 안개 거리 배율 (작을수록 시야가 짧다) */
  fog: number;
}

const AMBIENCE: Record<SeaBiomeId, Ambience> = {
  start: { tint: 0xffffff, strength: 0, fog: 1 },
  tropic: { tint: 0x6fe8d4, strength: 0.28, fog: 1.12 }, // 맑은 청록빛
  north: { tint: 0xa9bdd6, strength: 0.4, fog: 0.8 }, // 차갑고 흐린 회청색
  volcano: { tint: 0xc8683c, strength: 0.45, fog: 0.55 }, // 재 섞인 붉은 갈색 안개
  reef: { tint: 0x7f9a8e, strength: 0.45, fog: 0.62 }, // 폭풍 전 칙칙한 회녹색
};

const SETTLE = 3; // 바뀌는 데 걸리는 시간(초)

export class BiomeAmbience {
  readonly tint = new THREE.Color(1, 1, 1);
  fog = 1;
  private readonly goal = new THREE.Color();
  private last = -1;

  update(seed: number, x: number, z: number, time: number): void {
    const dt = this.last < 0 ? SETTLE : Math.min(1, Math.max(0, time - this.last));
    this.last = time;
    const a = AMBIENCE[seaBiomeAt(seed, x, z)];
    this.goal.set(0xffffff).lerp(new THREE.Color(a.tint), a.strength);
    const k = 1 - Math.exp(-dt / (SETTLE / 3));
    this.tint.lerp(this.goal, k);
    this.fog += (a.fog - this.fog) * k;
  }
}
