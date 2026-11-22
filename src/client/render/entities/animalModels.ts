/**
 * 동물 모델: 물고기(몸통·꼬리·등지느러미, 헤엄칠 때 꼬리가 흔들린다)와 갈매기(하얀 몸통, 날개가 퍼덕인다).
 */
import * as THREE from 'three';
import type { Entity } from '../../../shared/entity/entity';
import { Fish } from '../../../shared/entity/fish';
import type { EntityModel } from './entityModel';

const BOX = new THREE.BoxGeometry(1, 1, 1);

function part(parent: THREE.Object3D, color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color }));
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function disposeAll(root: THREE.Object3D): void {
  root.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
}

const FISH_COLORS = [0x6f9fb5, 0xb8793e, 0x8fa86b, 0xc2b04a, 0x9a7fb8];

export class FishModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly tail: THREE.Group;

  constructor(e: Entity) {
    const size = e instanceof Fish ? e.size : 1;
    const color = FISH_COLORS[e.id % FISH_COLORS.length];
    const body = new THREE.Group();
    body.scale.setScalar(size);
    this.root.add(body);
    part(body, color, 0.16, 0.2, 0.5, 0, 0.1, 0); // 몸통
    part(body, 0xf0efe6, 0.12, 0.08, 0.4, 0, 0.03, 0); // 배
    part(body, color, 0.04, 0.12, 0.2, 0, 0.26, 0); // 등지느러미
    part(body, 0x111111, 0.03, 0.03, 0.03, 0.07, 0.14, -0.2); // 눈
    part(body, 0x111111, 0.03, 0.03, 0.03, -0.07, 0.14, -0.2);
    this.tail = new THREE.Group();
    this.tail.position.set(0, 0.1, 0.25);
    part(this.tail, color, 0.03, 0.22, 0.18, 0, 0, 0.09);
    body.add(this.tail);
  }

  update(e: Entity, _dt: number, time: number): void {
    // 모델의 앞면은 +z 이고 엔티티는 −z 쪽으로 간다: 꼬리는 +z (뒤)
    this.tail.rotation.y = Math.sin(time * (6 + e.speed * 5) + e.id) * 0.55;
  }

  dispose(): void {
    disposeAll(this.root);
  }
}

export class GullModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly wingL: THREE.Group;
  private readonly wingR: THREE.Group;

  constructor() {
    part(this.root, 0xf4f4f0, 0.2, 0.18, 0.5, 0, 0, 0); // 몸통
    part(this.root, 0xf4f4f0, 0.14, 0.14, 0.14, 0, 0.1, -0.28); // 머리
    part(this.root, 0xe0a030, 0.05, 0.04, 0.12, 0, 0.09, -0.4); // 부리
    this.wingL = new THREE.Group();
    this.wingR = new THREE.Group();
    this.wingL.position.set(-0.1, 0.05, 0);
    this.wingR.position.set(0.1, 0.05, 0);
    part(this.wingL, 0xe8e8e2, 0.6, 0.03, 0.22, -0.3, 0, 0);
    part(this.wingR, 0xe8e8e2, 0.6, 0.03, 0.22, 0.3, 0, 0);
    part(this.wingL, 0x555560, 0.14, 0.03, 0.22, -0.64, 0, 0);
    part(this.wingR, 0x555560, 0.14, 0.03, 0.22, 0.64, 0, 0);
    this.root.add(this.wingL, this.wingR);
  }

  update(e: Entity, _dt: number, time: number): void {
    const flap = Math.sin(time * 9 + e.id * 2) * 0.7;
    this.wingL.rotation.z = flap;
    this.wingR.rotation.z = -flap;
  }

  dispose(): void {
    disposeAll(this.root);
  }
}
