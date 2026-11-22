/**
 * GotoMarker — 선원에게 지시한 목적지 표시: 바다 위에 서는 빛기둥과 퍼지는 고리.
 * 지금 타고 있는 배에 목적지 지시가 있을 때만 보인다.
 */
import * as THREE from 'three';
import { SEA_LEVEL } from '../../shared/core/constants';
import type { PlayerState } from '../../shared/player';
import type { Sim } from '../../shared/sim';
import { markUnlit } from './lighting';

export class GotoMarker {
  private readonly group = new THREE.Group();
  private readonly beam: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly ringMat = markUnlit(new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, fog: false }));

  constructor(private readonly scene: THREE.Scene) {
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.5, 70, 8, 1, true),
      markUnlit(new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, fog: false })),
    );
    this.beam.position.y = 35;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 32).rotateX(-Math.PI / 2), this.ringMat);
    this.group.add(this.beam, this.ring);
    this.group.visible = false;
    scene.add(this.group);
  }

  update(sim: Sim, p: PlayerState, time: number): void {
    const ship = sim.crew.shipOf(p);
    const goal = ship ? sim.crew.ordersOf(ship.id).goto : null;
    this.group.visible = !!goal;
    if (!goal) return;
    this.group.position.set(goal.x, SEA_LEVEL + 0.05, goal.z);
    const k = (time * 0.7) % 1;
    this.ring.scale.setScalar(2 + k * 10);
    this.ringMat.opacity = (1 - k) * 0.6;
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.beam.geometry.dispose();
    this.ring.geometry.dispose();
  }
}
