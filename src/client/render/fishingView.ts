/**
 * 낚시 표시 (던진 사람 쪽): 낚싯대 끝에서 찌 엔티티까지 이어진 줄, 던질 때 낚싯대 휙, 착수·입질 때 물보라.
 * 찌 자체(몸체·물결)는 엔티티 모델(entities/bobberModel.ts)이 그린다.
 *  - 줄은 늘어진 곡선이다 (날아갈 때는 팽팽, 떠 있을 때는 처진다).
 */
import * as THREE from 'three';
import { SURFACE } from '../../shared/entity/fishingBobber';
import type { PlayerState } from '../../shared/player';
import type { Sim } from '../../shared/sim';
import type { Particles, ViewModel } from './effects';

const SEGMENTS = 22;

export class FishingView {
  private readonly line: THREE.Line;
  private lastSplashes = 0;
  private hadCast = false;
  private readonly tip = new THREE.Vector3();
  private readonly bob = new THREE.Vector3();
  private readonly pts: THREE.Vector3[] = [];

  constructor(private readonly scene: THREE.Scene) {
    for (let i = 0; i <= SEGMENTS; i++) this.pts.push(new THREE.Vector3());
    this.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(this.pts), new THREE.LineBasicMaterial({ color: 0xf2f2f2 }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    scene.add(this.line);
  }

  update(sim: Sim, p: PlayerState, vm: ViewModel, fx: Particles): void {
    const c = sim.fishing.castOf(p);
    if (c && !this.hadCast) {
      vm.flick(); // 던지는 순간 낚싯대가 휙 젖혀진다
      this.lastSplashes = c.splashes;
    }
    this.hadCast = !!c;
    this.line.visible = !!c;
    if (!c) return;

    // 물에 닿거나 입질이 올 때 물보라
    if (c.splashes !== this.lastSplashes) {
      this.lastSplashes = c.splashes;
      fx.burst(c.x, SURFACE + 0.05, c.z, 0xd6ecff, 0, 1.2, 0, c.state === 'bite' ? 8 : 14);
    }

    // 줄: 낚싯대 끝에서 찌까지
    vm.tipWorld(this.tip);
    const bobY = c.state === 'flying' ? c.y : c.y + 0.1;
    this.bob.set(c.x, bobY, c.z);
    const a = this.tip, b = this.bob;
    const dist = a.distanceTo(b);
    const sag = c.state === 'flying' ? Math.min(0.6, dist * 0.04) : c.state === 'bite' ? Math.min(0.5, dist * 0.04) : Math.min(2.2, 0.1 * dist + 0.15);
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      this.pts[i].set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t);
    }
    const pos = this.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i <= SEGMENTS; i++) pos.setXYZ(i, this.pts[i].x, this.pts[i].y, this.pts[i].z);
    pos.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.line);
    this.line.geometry.dispose();
  }
}
