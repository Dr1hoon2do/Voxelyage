/**
 * EntityViews — 월드의 모든 엔티티를 그린다. 종류를 모르고, 등록된 모델(entityModel.ts)에 맡긴다.
 * 위치와 방향은 여기서 부드럽게 따라가고(서버 틱 사이를 이어 줌), 몸짓은 모델이 정한다.
 * 배 위의 엔티티는 배의 자세를 따라간다.
 */
import * as THREE from 'three';
import type { Sim } from '../../../shared/sim';
import { modelFor, type EntityModel } from './entityModel';
import './models'; // 모델 등록

interface View {
  model: EntityModel;
  yaw: number;
  seeded: boolean;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class EntityViews {
  private readonly root = new THREE.Group();
  private readonly views = new Map<number, View>();
  private last = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  update(sim: Sim, time: number): void {
    const dt = Math.min(0.1, Math.max(0, time - this.last));
    this.last = time;
    const seen = new Set<number>();
    for (const e of sim.entities.list) {
      seen.add(e.id);
      let v = this.views.get(e.id);
      if (!v) {
        const model = modelFor(e);
        if (!model) continue; // 그릴 모델이 없는 종류
        this.root.add(model.root);
        v = { model, yaw: e.yaw, seeded: false };
        this.views.set(e.id, v);
      }
      const w = e.worldPos(sim);
      v.model.root.position.set(w.x, w.y, w.z);
      // 방향: 월드 yaw (전방 = (−sin, −cos)). 배 위에서는 배의 방위를 더한다
      let yaw = e.yaw;
      if (e.ship) {
        const s = sim.getShip(e.ship);
        if (s) {
          const f = s.dirToWorld(-Math.sin(e.yaw), 0, -Math.cos(e.yaw), { x: 0, y: 0, z: 0 });
          yaw = Math.atan2(-f.x, -f.z);
        }
      }
      v.yaw = v.seeded ? v.yaw + wrap(yaw - v.yaw) * Math.min(1, dt * 12) : yaw;
      v.seeded = true;
      v.model.root.rotation.y = v.yaw + Math.PI; // 모델의 앞면은 +z
      v.model.update(e, dt, time, sim);
    }
    for (const [id, v] of this.views) {
      if (seen.has(id)) continue;
      this.root.remove(v.model.root);
      v.model.dispose();
      this.views.delete(id);
    }
  }

  dispose(): void {
    for (const v of this.views.values()) v.model.dispose();
    this.views.clear();
    this.root.parent?.remove(this.root);
  }
}
