/**
 * RainView — 비: 카메라 둘레의 상자 안에서 빗줄기(짧은 선)가 떨어진다. 비의 양에 따라 보이는 줄기 수가 달라진다.
 * 바람 방향으로 비스듬히 날린다.
 */
import * as THREE from 'three';
import { markUnlit } from './lighting';

const N = 900;
const BOX = 34; // 가로 한 변
const H = 22; // 높이
const FALL = 24; // 떨어지는 속도 (m/s)

export class RainView {
  private readonly lines: THREE.LineSegments;
  private readonly pos: Float32Array;
  private readonly base: Float32Array; // 줄기 시작점의 상자 안 위치 (x,y,z) 반복
  private readonly mat = markUnlit(new THREE.LineBasicMaterial({ color: 0xb4cbe0, transparent: true, opacity: 0.45, depthWrite: false, fog: false }));

  constructor(scene: THREE.Scene) {
    this.pos = new Float32Array(N * 6);
    this.base = new Float32Array(N * 3);
    let seed = 777;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < N; i++) {
      this.base[i * 3] = rnd() * BOX;
      this.base[i * 3 + 1] = rnd() * H;
      this.base[i * 3 + 2] = rnd() * BOX;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  /** rain: 0~1. time: 초. cam: 카메라. wind: 바람이 불어 가는 방향 (비가 그쪽으로 기운다) */
  update(rain: number, time: number, cam: THREE.Vector3, windX: number, windZ: number, hidden: boolean): void {
    const on = rain > 0.04 && !hidden;
    this.lines.visible = on;
    if (!on) return;
    const count = Math.floor(N * Math.min(1, rain * 1.2));
    this.lines.geometry.setDrawRange(0, count * 2);
    const slant = 0.18 * (1 + rain);
    const len = 0.7 + rain * 0.6;
    for (let i = 0; i < count; i++) {
      const bx = this.base[i * 3], bz = this.base[i * 3 + 2];
      const y = H - (((this.base[i * 3 + 1] + time * FALL) % H) + H) % H;
      // 카메라 둘레의 상자를 감싸서 항상 주변에 내린다
      const x = cam.x + ((((bx - cam.x) % BOX) + BOX) % BOX) - BOX / 2;
      const z = cam.z + ((((bz - cam.z) % BOX) + BOX) % BOX) - BOX / 2;
      const py = cam.y - 6 + y;
      this.pos.set([x, py, z, x + windX * slant * len, py - len, z + windZ * slant * len], i * 6);
    }
    (this.lines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.lines.parent?.remove(this.lines);
    this.lines.geometry.dispose();
  }
}
