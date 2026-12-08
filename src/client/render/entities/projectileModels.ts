/** 발사체 모델: 총알(작고 밝은 알갱이)과 대포알(어두운 쇠공). 조명 영향을 받지 않아 어두운 밤에도 보인다. */
import * as THREE from 'three';
import { markUnlit } from '../lighting';
import type { EntityModel } from './entityModel';
import { pixelGeometry, pixelMaterial } from './pixelBox';

export class BulletModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly mesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.4), markUnlit(new THREE.MeshBasicMaterial({ color: 0xffe9a0 })));

  constructor() {
    this.root.add(this.mesh);
  }

  update(): void {}

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export class CannonballModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly mesh = new THREE.Mesh(pixelGeometry(0.34, 0.34, 0.34, 1), pixelMaterial(0x2a2d33)); // 도트 쇠공 (네모난 복셀 모양)

  constructor() {
    this.root.add(this.mesh);
  }

  update(): void {}

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** 던진 바위: 뜯어낸 블록의 색을 가진 도트 덩어리가 빙글 돈다 */
export class RockModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly mesh: THREE.Mesh;

  constructor(color: number, size: number) {
    this.mesh = new THREE.Mesh(pixelGeometry(size, size, size, 1), pixelMaterial(color));
    this.root.add(this.mesh);
  }

  update(_e: unknown, _dt: number, time: number): void {
    this.mesh.rotation.set(time * 5, time * 3.4, 0);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
