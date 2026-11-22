/**
 * BobberModel — 낚시찌 엔티티의 모델: 빨강·하양 찌와 물결 고리.
 *  날아가는 동안은 기울어지며 돌고, 물에 뜬 뒤에는 물결에 까딱거린다. 입질이 오면 확 가라앉았다 떠오르며 물결이 빠르게 퍼진다.
 * 줄과 물보라 파편은 던진 사람 쪽(FishingView)이 그린다.
 */
import * as THREE from 'three';
import { FishingBobber, SURFACE } from '../../../shared/entity/fishingBobber';
import type { Entity } from '../../../shared/entity/entity';
import type { EntityModel } from './entityModel';

const RIPPLE_GEO = new THREE.RingGeometry(0.85, 1, 28).rotateX(-Math.PI / 2);

export class BobberModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly float = new THREE.Group();
  private readonly ripple: THREE.Mesh;
  private readonly rippleMat = new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  private lastSplashes = -1;
  private rippleT = 99;
  private nextRipple = 0;

  constructor() {
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd9433a }));
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf4f4f0 }));
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5), new THREE.MeshBasicMaterial({ color: 0x333333 }));
    stick.position.y = 0.17;
    this.float.add(top, bottom, stick);
    this.root.add(this.float);
    this.ripple = new THREE.Mesh(RIPPLE_GEO, this.rippleMat);
    this.ripple.visible = false;
    this.root.add(this.ripple);
  }

  update(e: Entity, dt: number, time: number): void {
    if (!(e instanceof FishingBobber)) return;
    if (this.lastSplashes < 0) this.lastSplashes = e.splashes;
    if (e.splashes !== this.lastSplashes) {
      this.lastSplashes = e.splashes;
      this.rippleT = 0;
    }
    if (e.state === 'flying') {
      this.float.position.y = 0;
      this.float.rotation.set(Math.atan2(e.vy, 12) * 0.5, Math.atan2(e.vx, e.vz), 0.4);
      this.ripple.visible = false;
      return;
    }
    // 떠 있는 동안: 까딱거림, 가끔 잔물결
    const bob = e.state === 'bite' ? -0.1 + Math.sin(time * 28) * 0.07 : Math.sin(time * 2.4) * 0.025;
    this.float.position.y = 0.05 + bob;
    this.float.rotation.set(Math.sin(time * 1.9) * 0.12, 0, Math.cos(time * 1.4) * 0.12);
    this.nextRipple -= dt;
    if (this.nextRipple <= 0) {
      this.rippleT = 0;
      this.nextRipple = e.state === 'bite' ? 0.35 : 3.2;
    }
    if (this.rippleT < 1.4) {
      this.rippleT += dt;
      const k = Math.min(1, this.rippleT / 1.4);
      this.ripple.visible = true;
      this.ripple.position.y = SURFACE + 0.03 - e.y;
      this.ripple.scale.setScalar(0.25 + k * (e.state === 'bite' ? 0.9 : 1.4));
      this.rippleMat.opacity = (1 - k) * 0.7;
    } else this.ripple.visible = false;
  }

  dispose(): void {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== RIPPLE_GEO) m.geometry.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }
}
