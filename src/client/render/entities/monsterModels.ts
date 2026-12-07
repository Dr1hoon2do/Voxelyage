/**
 * 몬스터 모델: 몸 모양(blob, quad, biped, spider, giant)마다 하나씩 만들고, 크기와 색은 정의(monsterDefs)에서 읽는다.
 * 앞이 -z 로 만든 몸을 한 번에 돌려 담는다 (EntityViews 약속은 앞이 +z).
 */
import * as THREE from 'three';
import type { Entity } from '../../../shared/entity/entity';
import { Monster } from '../../../shared/entity/monster';
import { MONSTERS, type MonsterDef } from '../../../shared/entity/monsterDefs';
import type { EntityModel } from './entityModel';
import { GaitAnimator, Limb, Oscillator, hangLimb } from './gait';
import { disposePixels, pbox } from './pixelBox';

const EYE = 0xffe070;

function pivotAt(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export class MonsterModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly gait: GaitAnimator | null;
  private readonly body: THREE.Group;
  private readonly bob = new Oscillator(1.6, 0.05);
  private readonly blob: boolean;

  constructor(e: Entity) {
    const d: MonsterDef = e instanceof Monster ? e.def : MONSTERS.slime;
    this.blob = d.shape === 'blob';
    const rig = new THREE.Group();
    rig.rotation.y = Math.PI;
    this.root.add(rig);
    this.body = new THREE.Group();
    rig.add(this.body);
    const limbs: Limb[] = [];
    const { width: w, height: h, color: c, accent: a } = d;
    const eyes = (parent: THREE.Object3D, x: number, y: number, z: number, s: number) => {
      pbox(parent, EYE, s, s, s * 0.5, x, y, z);
      pbox(parent, EYE, s, s, s * 0.5, -x, y, z);
    };
    switch (d.shape) {
      case 'blob':
        pbox(this.body, c, w, h * 0.85, w, 0, h * 0.42, 0);
        pbox(this.body, a, w * 0.5, h * 0.2, w * 0.1, 0, h * 0.7, -w * 0.5 - 0.01); // 반짝이는 윗부분
        eyes(this.body, w * 0.22, h * 0.55, -w * 0.5 - 0.02, w * 0.14);
        break;
      case 'quad': {
        pbox(this.body, c, w * 0.7, h * 0.45, h * 1.1, 0, h * 0.6, 0);
        pbox(this.body, a, w * 0.74, h * 0.15, h * 0.5, 0, h * 0.78, 0.1); // 등 줄무늬
        const head = pivotAt(this.body, 0, h * 0.7, -h * 0.55);
        pbox(head, c, w * 0.6, h * 0.4, h * 0.4, 0, 0, -h * 0.15);
        pbox(head, a, w * 0.3, h * 0.2, h * 0.2, 0, -h * 0.08, -h * 0.4);
        eyes(head, w * 0.2, h * 0.08, -h * 0.3, w * 0.08);
        const legs = (x: number, z: number, ph: number) => limbs.push(new Limb(hangLimb(this.body, a, w * 0.16, h * 0.4, w * 0.16, x, h * 0.4, z), ph));
        legs(w * 0.25, -h * 0.4, 0); legs(-w * 0.25, -h * 0.4, Math.PI); legs(w * 0.25, h * 0.4, Math.PI); legs(-w * 0.25, h * 0.4, 0);
        pbox(pivotAt(this.body, 0, h * 0.7, h * 0.55), c, w * 0.12, w * 0.12, h * 0.5, 0, -0.1, h * 0.2); // 꼬리
        break;
      }
      case 'spider': {
        pbox(this.body, c, w * 0.6, h * 0.6, w * 0.7, 0, h * 0.7, w * 0.2); // 배
        pbox(this.body, c, w * 0.4, h * 0.45, w * 0.35, 0, h * 0.65, -w * 0.25); // 머리가슴
        eyes(this.body, w * 0.1, h * 0.8, -w * 0.45, w * 0.07);
        pbox(this.body, a, w * 0.3, h * 0.2, w * 0.3, 0, h * 0.98, w * 0.25); // 등 무늬
        for (let i = 0; i < 4; i++)
          for (const s of [-1, 1]) {
            const leg = hangLimb(this.body, 0x1c1424, w * 0.08, h * 1.0, w * 0.08, s * w * 0.3, h * 0.8, -w * 0.3 + i * w * 0.2);
            leg.rotation.z = s * 0.7;
            limbs.push(new Limb(leg, (i % 2 ? Math.PI : 0) + (s > 0 ? 0 : Math.PI), 0.4));
          }
        break;
      }
      case 'giant': {
        pbox(this.body, c, w * 0.9, h * 0.38, w * 0.6, 0, h * 0.55, 0);
        pbox(this.body, a, w * 0.5, h * 0.12, w * 0.05, 0, h * 0.58, -w * 0.31); // 가슴의 빛
        const head = pivotAt(this.body, 0, h * 0.8, 0);
        pbox(head, c, w * 0.4, h * 0.2, w * 0.4, 0, h * 0.1, 0);
        eyes(head, w * 0.1, h * 0.12, -w * 0.21, w * 0.07);
        limbs.push(new Limb(hangLimb(this.body, c, w * 0.22, h * 0.45, w * 0.22, w * 0.56, h * 0.75, 0), Math.PI));
        limbs.push(new Limb(hangLimb(this.body, c, w * 0.22, h * 0.45, w * 0.22, -w * 0.56, h * 0.75, 0), 0));
        limbs.push(new Limb(hangLimb(this.body, c, w * 0.28, h * 0.36, w * 0.28, w * 0.22, h * 0.36, 0), 0));
        limbs.push(new Limb(hangLimb(this.body, c, w * 0.28, h * 0.36, w * 0.28, -w * 0.22, h * 0.36, 0), Math.PI));
        break;
      }
      default: {
        // biped
        pbox(this.body, c, w * 0.8, h * 0.36, w * 0.45, 0, h * 0.58, 0);
        pbox(this.body, a, w * 0.84, h * 0.08, w * 0.5, 0, h * 0.44, 0); // 허리띠
        const head = pivotAt(this.body, 0, h * 0.78, 0);
        pbox(head, c, w * 0.6, h * 0.2, w * 0.6, 0, h * 0.1, 0);
        pbox(head, a, w * 0.64, h * 0.05, w * 0.64, 0, h * 0.21, 0); // 머리띠 또는 투구 테두리
        eyes(head, w * 0.16, h * 0.12, -w * 0.31, w * 0.1);
        limbs.push(new Limb(hangLimb(this.body, c, w * 0.2, h * 0.36, w * 0.2, w * 0.5, h * 0.74, 0), Math.PI));
        limbs.push(new Limb(hangLimb(this.body, c, w * 0.2, h * 0.36, w * 0.2, -w * 0.5, h * 0.74, 0), 0));
        limbs.push(new Limb(hangLimb(this.body, a, w * 0.26, h * 0.4, w * 0.26, w * 0.2, h * 0.4, 0), 0));
        limbs.push(new Limb(hangLimb(this.body, a, w * 0.26, h * 0.4, w * 0.26, -w * 0.2, h * 0.4, 0), Math.PI));
      }
    }
    this.gait = limbs.length ? new GaitAnimator(limbs, { stride: Math.max(0.8, h * 0.9), maxSwing: 0.7, fullSpeed: Math.max(2, d.speed) }) : null;
  }

  update(e: Entity, dt: number, time: number): void {
    this.gait?.update(dt, e.speed);
    // 슬라임은 통통 튀고, 나머지는 숨 쉬듯 위아래로 조금 움직인다
    const t = time + e.id;
    this.body.scale.y = 1 + this.bob.at(t) * (this.blob ? 3 : 0.6);
    this.body.scale.x = this.body.scale.z = 1 - this.bob.at(t) * (this.blob ? 1.5 : 0);
  }

  dispose(): void {
    disposePixels(this.root);
  }
}
