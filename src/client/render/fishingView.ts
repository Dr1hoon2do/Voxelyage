/**
 * 낚시 표시: 던진 찌를 엔티티로 그린다.
 *  - 던지면 손에서 포물선을 그리며 날아가 물에 떨어진다 (서버가 계산한 위치를 그대로 따라간다).
 *  - 물에 닿는 순간 물보라가 튀고 물결이 퍼진다. 떠 있는 찌는 물결에 따라 까딱거린다.
 *  - 입질이 오면 찌가 확 가라앉았다 떠오르고 물결이 빠르게 퍼진다.
 *  - 줄은 낚싯대 끝에서 찌까지 늘어진 곡선이다 (날아갈 때는 팽팽, 떠 있을 때는 처진다).
 */
import * as THREE from 'three';
import { SEA_LEVEL } from '../../shared/core/constants';
import type { PlayerState } from '../../shared/player';
import type { Sim } from '../../shared/sim';
import type { Particles, ViewModel } from './effects';

const SURFACE = SEA_LEVEL - 0.12;
const SEGMENTS = 22;

export class FishingView {
  private readonly bobber = new THREE.Group();
  private readonly line: THREE.Line;
  private readonly ripple: THREE.Mesh;
  private readonly rippleMat = new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  private lastSplashes = 0;
  private hadCast = false;
  private rippleT = 99;
  private nextRipple = 0;
  private readonly tip = new THREE.Vector3();
  private readonly pts: THREE.Vector3[] = [];

  constructor(private readonly scene: THREE.Scene) {
    // 찌: 빨강(위) / 하양(아래) 반구
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd9433a }));
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf4f4f0 }));
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5), new THREE.MeshBasicMaterial({ color: 0x333333 }));
    stick.position.y = 0.17;
    this.bobber.add(top, bottom, stick);
    this.bobber.visible = false;

    for (let i = 0; i <= SEGMENTS; i++) this.pts.push(new THREE.Vector3());
    this.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(this.pts), new THREE.LineBasicMaterial({ color: 0xf2f2f2 }));
    this.line.frustumCulled = false;
    this.line.visible = false;

    this.ripple = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 28).rotateX(-Math.PI / 2), this.rippleMat);
    this.ripple.visible = false;
    scene.add(this.bobber, this.line, this.ripple);
  }

  update(sim: Sim, p: PlayerState, vm: ViewModel, fx: Particles, time: number, dt: number): void {
    const c = sim.fishing.castOf(p);
    if (c && !this.hadCast) {
      vm.flick(); // 던지는 순간 낚싯대가 휙 젖혀진다
      this.lastSplashes = c.splashes;
      this.rippleT = 99;
      this.nextRipple = 0;
    }
    this.hadCast = !!c;
    this.bobber.visible = this.line.visible = !!c;
    if (!c) {
      this.ripple.visible = false;
      this.rippleT = 99;
      return;
    }

    // 물에 닿거나 입질이 올 때: 물보라와 물결
    if (c.splashes !== this.lastSplashes) {
      this.lastSplashes = c.splashes;
      fx.burst(c.x, SURFACE + 0.05, c.z, 0xd6ecff, 0, 1.2, 0, c.state === 'bite' ? 8 : 14);
      this.rippleT = 0;
    }
    // 떠 있는 동안 가끔 잔물결
    if (c.state !== 'flying') {
      this.nextRipple -= dt;
      if (this.nextRipple <= 0) {
        this.rippleT = 0;
        this.nextRipple = c.state === 'bite' ? 0.35 : 3.2;
      }
    }

    // 찌의 위치와 기울기
    const bob = c.state === 'bite' ? -0.1 + Math.sin(time * 28) * 0.07 : Math.sin(time * 2.4) * 0.025;
    this.bobber.position.set(c.x, c.state === 'flying' ? c.y : c.y + 0.05 + bob, c.z);
    if (c.state === 'flying') {
      this.bobber.rotation.set(Math.atan2(c.vy, 12) * 0.5, Math.atan2(c.vx, c.vz), 0.4);
    } else {
      this.bobber.rotation.set(Math.sin(time * 1.9) * 0.12, 0, Math.cos(time * 1.4) * 0.12);
    }

    // 물결 고리
    if (this.rippleT < 1.4) {
      this.rippleT += dt;
      const k = Math.min(1, this.rippleT / 1.4);
      this.ripple.visible = true;
      this.ripple.position.set(c.x, SURFACE + 0.03, c.z);
      this.ripple.scale.setScalar(0.25 + k * (c.state === 'bite' ? 0.9 : 1.4));
      this.rippleMat.opacity = (1 - k) * 0.7;
    } else this.ripple.visible = false;

    // 줄: 낚싯대 끝에서 찌까지. 처진 정도는 상태에 따라 다르다
    vm.tipWorld(this.tip);
    const a = this.tip, b = this.bobber.position;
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
    this.scene.remove(this.bobber, this.line, this.ripple);
    this.bobber.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
    this.line.geometry.dispose();
    this.ripple.geometry.dispose();
  }
}
