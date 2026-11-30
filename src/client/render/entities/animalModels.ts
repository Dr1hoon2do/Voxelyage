/**
 * 동물 모델: 물고기, 갈매기, 육지 동물(멧돼지, 닭, 소).
 * 모델은 앞이 +z 이다 (EntityViews 약속). 몸짓은 gait.ts 의 GaitAnimator·Oscillator 가 맡는다.
 */
import * as THREE from 'three';
import type { Entity } from '../../../shared/entity/entity';
import { Fish } from '../../../shared/entity/fish';
import { LandAnimal, type Species } from '../../../shared/entity/landAnimal';
import { GaitAnimator, Limb, Oscillator, hangLimb } from './gait';
import { disposePixels, pbox } from './pixelBox';
import type { EntityModel } from './entityModel';

/** 도트 상자 한 개 (칸 단위). 겹치는 부품은 서로 같은 평면에 놓이지 않게 띄워 만든다 (pixelBox.ts 의 DECAL) */
const part = (parent: THREE.Object3D, color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.Mesh => pbox(parent, color, sx, sy, sz, x, y, z);

/** 머리·꼬리처럼 한쪽 끝을 축으로 움직이는 부분의 피벗 */
function pivotAt(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

const disposeAll = disposePixels;

/** 앞이 -z 로 만든 몸을 앞이 +z 가 되게 돌려 담는 틀 (만들기 쉬운 쪽으로 만들고 한 번에 돌린다) */
function rigOf(root: THREE.Object3D): THREE.Group {
  const rig = new THREE.Group();
  rig.rotation.y = Math.PI;
  root.add(rig);
  return rig;
}

const FISH_COLORS = [0x6f9fb5, 0xb8793e, 0x8fa86b, 0xc2b04a, 0x9a7fb8];

export class FishModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly tail: THREE.Group;
  private readonly wag = new Oscillator(6, 0.55);

  constructor(e: Entity) {
    const size = e instanceof Fish ? e.size : 1;
    const color = FISH_COLORS[e.id % FISH_COLORS.length];
    const body = new THREE.Group();
    body.scale.setScalar(size);
    rigOf(this.root).add(body); // 머리가 -z 쪽, 꼬리가 +z 쪽으로 만들었다
    part(body, color, 0.16, 0.2, 0.5, 0, 0.1, 0); // 몸통
    part(body, 0xf0efe6, 0.12, 0.08, 0.4, 0, 0.03, 0); // 배
    part(body, color, 0.04, 0.12, 0.2, 0, 0.26, 0); // 등지느러미
    part(body, 0xf4f4f0, 0.06, 0.06, 0.03, 0.09, 0.14, -0.2); // 눈 (흰자와 눈동자)
    part(body, 0xf4f4f0, 0.06, 0.06, 0.03, -0.09, 0.14, -0.2);
    part(body, 0x111111, 0.03, 0.03, 0.03, 0.105, 0.14, -0.2);
    part(body, 0x111111, 0.03, 0.03, 0.03, -0.105, 0.14, -0.2);
    this.tail = pivotAt(body, 0, 0.1, 0.25); // 꼬리 관절은 몸통 뒤끝
    part(this.tail, color, 0.03, 0.22, 0.18, 0, 0, 0.09);
  }

  update(e: Entity, _dt: number, time: number): void {
    this.tail.rotation.y = this.wag.at(time + e.id, 1 + e.speed * 0.8);
  }

  dispose(): void {
    disposeAll(this.root);
  }
}

export class GullModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly wingL: THREE.Group;
  private readonly wingR: THREE.Group;
  private readonly flap = new Oscillator(9, 0.7);

  constructor() {
    const rig = rigOf(this.root);
    part(rig, 0xf4f4f0, 0.2, 0.18, 0.5, 0, 0, 0); // 몸통
    part(rig, 0xf4f4f0, 0.14, 0.14, 0.14, 0, 0.1, -0.28); // 머리
    part(rig, 0xe0a030, 0.05, 0.04, 0.12, 0, 0.09, -0.4); // 부리
    part(rig, 0x111111, 0.03, 0.03, 0.03, 0.085, 0.13, -0.31); // 눈
    part(rig, 0x111111, 0.03, 0.03, 0.03, -0.085, 0.13, -0.31);
    this.wingL = pivotAt(rig, -0.1, 0.05, 0); // 날개 관절은 어깨
    this.wingR = pivotAt(rig, 0.1, 0.05, 0);
    part(this.wingL, 0xe8e8e2, 0.6, 0.03, 0.22, -0.3, 0, 0);
    part(this.wingR, 0xe8e8e2, 0.6, 0.03, 0.22, 0.3, 0, 0);
    part(this.wingL, 0x555560, 0.14, 0.03, 0.22, -0.64, 0, 0);
    part(this.wingR, 0x555560, 0.14, 0.03, 0.22, 0.64, 0, 0);
  }

  update(e: Entity, _dt: number, time: number): void {
    const f = this.flap.at(time + e.id * 2);
    this.wingL.rotation.z = f;
    this.wingR.rotation.z = -f;
  }

  dispose(): void {
    disposeAll(this.root);
  }
}

/** 종류별 걸음 값: 보폭, 최대 휘두름, 최대 속력 */
const GAIT: Record<Species, { stride: number; maxSwing: number; fullSpeed: number }> = {
  boar: { stride: 1.0, maxSwing: 0.75, fullSpeed: 4 },
  chicken: { stride: 0.4, maxSwing: 0.95, fullSpeed: 2.5 },
  cow: { stride: 1.3, maxSwing: 0.55, fullSpeed: 2.5 },
};

/** 육지 동물: 네모 몸통, 머리, 엉덩이에서 매달린 다리. 대각선 다리가 같이 움직이는 걸음 */
export class LandAnimalModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly gait: GaitAnimator;
  private head: THREE.Group | null = null;
  private tail: THREE.Group | null = null;
  private readonly peck = new Oscillator(7, 0.5);
  private readonly sway = new Oscillator(2.2, 0.35);

  constructor(e: Entity) {
    const sp: Species = e instanceof LandAnimal ? e.species : 'cow';
    const rig = rigOf(this.root); // 앞이 -z 로 만든 몸
    const limbs: Limb[] = [];
    // 네 다리: 앞 오른쪽·뒤 왼쪽이 한 쌍, 앞 왼쪽·뒤 오른쪽이 한 쌍
    const four = (color: number, w: number, h: number, d: number, xs: number, zs: number, hipY: number) => {
      limbs.push(new Limb(hangLimb(rig, color, w, h, d, xs, hipY, -zs), 0));
      limbs.push(new Limb(hangLimb(rig, color, w, h, d, -xs, hipY, -zs), Math.PI));
      limbs.push(new Limb(hangLimb(rig, color, w, h, d, xs, hipY, zs), Math.PI));
      limbs.push(new Limb(hangLimb(rig, color, w, h, d, -xs, hipY, zs), 0));
    };
    if (sp === 'boar') {
      part(rig, 0x5a3d2b, 0.5, 0.42, 0.95, 0, 0.5, 0); // 몸통
      this.head = pivotAt(rig, 0, 0.5, -0.45);
      part(this.head, 0x4a3022, 0.4, 0.38, 0.4, 0, 0, -0.17);
      part(this.head, 0xc79a8a, 0.22, 0.16, 0.16, 0, -0.05, -0.43); // 코
      part(this.head, 0x111111, 0.05, 0.05, 0.03, 0.215, 0.06, -0.3); // 눈
      part(this.head, 0x111111, 0.05, 0.05, 0.03, -0.215, 0.06, -0.3);
      part(rig, 0x3a271b, 0.54, 0.12, 0.5, 0, 0.69, 0.2); // 등 갈기 (몸통보다 조금 넓고 높다)
      part(this.head, 0xefe8d0, 0.05, 0.05, 0.14, 0.13, -0.1, -0.41); // 엄니
      part(this.head, 0xefe8d0, 0.05, 0.05, 0.14, -0.13, -0.1, -0.41);
      four(0x3a271b, 0.12, 0.3, 0.12, 0.17, 0.3, 0.3);
    } else if (sp === 'chicken') {
      part(rig, 0xf2efe6, 0.24, 0.26, 0.34, 0, 0.33, 0);
      this.head = pivotAt(rig, 0, 0.45, -0.15);
      part(this.head, 0xf2efe6, 0.14, 0.18, 0.14, 0, 0.05, -0.05);
      part(this.head, 0xd9382f, 0.04, 0.07, 0.1, 0, 0.17, -0.05); // 볏
      part(this.head, 0xe0a030, 0.05, 0.04, 0.08, 0, 0.05, -0.16); // 부리
      part(this.head, 0x111111, 0.03, 0.03, 0.03, 0.085, 0.09, -0.08); // 눈
      part(this.head, 0x111111, 0.03, 0.03, 0.03, -0.085, 0.09, -0.08);
      part(rig, 0xd9d4c4, 0.2, 0.2, 0.14, 0, 0.36, 0.2); // 꼬리깃
      limbs.push(new Limb(hangLimb(rig, 0xe0a030, 0.04, 0.2, 0.04, 0.06, 0.22, 0), 0));
      limbs.push(new Limb(hangLimb(rig, 0xe0a030, 0.04, 0.2, 0.04, -0.06, 0.22, 0), Math.PI));
    } else {
      part(rig, 0xe9e4d8, 0.7, 0.62, 1.2, 0, 0.95, 0);
      part(rig, 0x3a3733, 0.74, 0.3, 0.4, 0, 1.02, 0.1); // 얼룩 (몸통 옆으로 조금 나온다)
      part(rig, 0x3a3733, 0.3, 0.02, 0.36, -0.1, 1.27, -0.25); // 등 얼룩
      this.head = pivotAt(rig, 0, 1.1, -0.6);
      part(this.head, 0xe9e4d8, 0.42, 0.4, 0.4, 0, 0.05, -0.18);
      part(this.head, 0xd9b8a8, 0.3, 0.16, 0.12, 0, -0.06, -0.42); // 주둥이
      part(this.head, 0x111111, 0.05, 0.05, 0.03, 0.22, 0.1, -0.3); // 눈
      part(this.head, 0x111111, 0.05, 0.05, 0.03, -0.22, 0.1, -0.3);
      part(this.head, 0xcfcab8, 0.06, 0.12, 0.06, 0.16, 0.3, -0.12); // 뿔
      part(this.head, 0xcfcab8, 0.06, 0.12, 0.06, -0.16, 0.3, -0.12);
      this.tail = pivotAt(rig, 0, 1.15, 0.6);
      part(this.tail, 0x3a3733, 0.06, 0.4, 0.06, 0, -0.2, 0.02);
      four(0xd8d3c4, 0.16, 0.64, 0.16, 0.24, 0.4, 0.64);
    }
    this.gait = new GaitAnimator(limbs, GAIT[sp]);
    this.species = sp;
  }

  private readonly species: Species;

  update(e: Entity, dt: number, time: number): void {
    this.gait.update(dt, e.speed);
    const idle = e.speed < 0.2;
    if (this.head && this.species === 'chicken') this.head.rotation.x = idle ? Math.max(0, this.peck.at(time + e.id)) : 0.1; // 멈추면 모이를 쫀다
    if (this.head && this.species !== 'chicken') this.head.rotation.x = idle ? 0.05 : -0.05; // 걸을 때 고개를 조금 든다
    if (this.tail) this.tail.rotation.z = this.sway.at(time + e.id);
  }

  dispose(): void {
    disposeAll(this.root);
  }
}
