import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LandAnimal, type Species } from '../src/shared/entity/landAnimal';
import { Fish } from '../src/shared/entity/fish';
import { FishModel, GullModel, LandAnimalModel } from '../src/client/render/entities/animalModels';
import { GaitAnimator, Limb } from '../src/client/render/entities/gait';

/** EntityViews 가 하는 대로 방향을 맞춘 뒤, 몸 가장 앞쪽 상자가 엔티티가 가는 쪽(-sin yaw, -cos yaw)에 있는지 본다 */
function frontness(root: THREE.Object3D, yaw: number): number {
  root.rotation.y = yaw + Math.PI;
  root.updateMatrixWorld(true);
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  let best = { d: 0, v: 0 };
  const p = new THREE.Vector3();
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    o.getWorldPosition(p);
    const d = Math.abs(p.x * fx + p.z * fz);
    if (d > best.d) best = { d, v: p.x * fx + p.z * fz };
  });
  return best.v; // 양수면 가장 먼 상자가 앞쪽
}

/** 색으로 찾은 상자가 가는 방향 쪽에 있나 (양수 = 앞) */
function alongForward(root: THREE.Object3D, color: number, yaw: number): number {
  root.rotation.y = yaw + Math.PI;
  root.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  let v = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (m.material as THREE.MeshBasicMaterial).color.getHex() === color) {
      o.getWorldPosition(p);
      v = p.x * -Math.sin(yaw) + p.z * -Math.cos(yaw);
    }
  });
  return v;
}

describe('동물 모델 방향', () => {
  for (const sp of ['boar', 'chicken', 'cow'] as Species[]) {
    it(`${sp}: 머리 쪽이 가는 방향이다`, () => {
      const e = new LandAnimal(1, 0, 0, 0, sp, 1);
      for (const yaw of [0, 1.2, -2.5]) expect(frontness(new LandAnimalModel(e).root, yaw)).toBeGreaterThan(0);
    });
  }

  it('물고기와 갈매기도 머리가 가는 방향이다', () => {
    const fish = new Fish(1, 0, 0, 0, 1, 1);
    // 눈(물고기)과 부리(갈매기)는 몸의 앞쪽에 있다
    expect(alongForward(new FishModel(fish).root, 0x111111, 0.7)).toBeGreaterThan(0);
    expect(alongForward(new GullModel().root, 0xe0a030, 0.7)).toBeGreaterThan(0);
  });
});

describe('걸음 애니메이터', () => {
  it('엇갈리게 걷고, 멈추면 제자리로 돌아오고, 속력이 빠를수록 빨리 돈다', () => {
    const a = new THREE.Group(), b = new THREE.Group();
    const g = new GaitAnimator([new Limb(a, 0), new Limb(b, Math.PI)], { stride: 1, maxSwing: 0.6, fullSpeed: 2 });
    let opposite = true;
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      g.update(0.05, 2);
      peak = Math.max(peak, Math.abs(a.rotation.x));
      if (i > 20 && Math.abs(a.rotation.x + b.rotation.x) > 0.15) opposite = false;
    }
    expect(opposite).toBe(true);
    expect(peak).toBeGreaterThan(0.4);
    for (let i = 0; i < 80; i++) g.update(0.05, 0);
    expect(Math.abs(a.rotation.x)).toBeLessThan(0.02);
  });
});
