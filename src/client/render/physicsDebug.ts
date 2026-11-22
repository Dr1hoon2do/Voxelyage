/**
 * 물리 디버그 오버레이: 엔진이 알고 있는 콜라이더(지형·구조물·플레이어·아이템)를 선으로 그린다.
 * 켜져 있을 때만 프레임마다 엔진의 debugRender 결과를 읽는다 (그리는 비용이 크다).
 */
import * as THREE from 'three';
import type { Sim } from '../../shared/sim';

export class PhysicsDebugView {
  private readonly lines: THREE.LineSegments;
  private enabled = false;
  private frame = 0;

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(0), 4));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthTest: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 999;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  get on(): boolean {
    return this.enabled;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.lines.visible = on;
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    this.lines.visible = this.enabled;
    return this.enabled;
  }

  /** 프레임마다 부른다. 켜져 있으면 3프레임에 한 번 갱신한다 */
  update(sim: Sim): void {
    if (!this.enabled || ++this.frame % 3 !== 0) return;
    const b = sim.physics.world.debugRender();
    const geo = this.lines.geometry;
    geo.dispose(); // 이전 GPU 버퍼를 풀고 새로 올린다
    geo.setAttribute('position', new THREE.BufferAttribute(b.vertices, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(b.colors, 4));
    geo.computeBoundingSphere();
  }

  dispose(): void {
    this.lines.removeFromParent();
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
  }
}
