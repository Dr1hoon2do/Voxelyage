/**
 * 낚시 표시: 던진 찌(빨간 공)와 손에서 찌까지의 줄. 입질이 오면 찌가 출렁이며 노랗게 변한다.
 */
import * as THREE from 'three';
import type { PlayerState } from '../../shared/player';
import type { Sim } from '../../shared/sim';

export class FishingView {
  private readonly bobber = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), new THREE.MeshBasicMaterial({ color: 0xd9433a }));
  private readonly line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: 0xf0f0f0 }),
  );

  constructor(private readonly scene: THREE.Scene) {
    this.bobber.visible = this.line.visible = false;
    this.line.frustumCulled = false;
    scene.add(this.bobber, this.line);
  }

  update(sim: Sim, p: PlayerState, eye: THREE.Vector3, dir: THREE.Vector3, time: number): void {
    const c = sim.fishing.castOf(p);
    this.bobber.visible = this.line.visible = !!c;
    if (!c) return;
    const bite = c.state === 'bite';
    const bob = bite ? Math.sin(time * 26) * 0.12 - 0.08 : Math.sin(time * 2.2) * 0.03;
    this.bobber.position.set(c.x, c.y + 0.08 + bob, c.z);
    (this.bobber.material as THREE.MeshBasicMaterial).color.setHex(bite ? 0xffd23f : 0xd9433a);
    // 줄: 손(눈 앞 아래)에서 찌까지
    const pos = this.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, eye.x + dir.x * 0.5, eye.y - 0.35 + dir.y * 0.5, eye.z + dir.z * 0.5);
    pos.setXYZ(1, this.bobber.position.x, this.bobber.position.y, this.bobber.position.z);
    pos.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.bobber, this.line);
    this.bobber.geometry.dispose();
    this.line.geometry.dispose();
  }
}
