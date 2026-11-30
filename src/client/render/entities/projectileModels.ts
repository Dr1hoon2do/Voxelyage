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
