/**
 * 엔티티(NPC·동물 …)의 충돌 몸: 엔티티마다 위치 기반 키네마틱 캡슐 하나.
 * 엔티티는 자기 이동 코드(EntityBody)로 움직이고, 이 몸은 그 위치를 따라가기만 한다.
 * 플레이어와만 부딪혀서 플레이어가 엔티티를 통과하지 못하고, 엔티티가 있던 자리에 서면 밀려난다 (밀지는 못한다).
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsCore } from './core';
import { ENTITY_GROUPS } from './groups';

export interface EntityPose {
  id: number;
  /** 발 위치 (월드 좌표) */
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
}

interface Rec {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  width: number;
  height: number;
}

export class EntityColliders {
  private readonly recs = new Map<number, Rec>();

  constructor(private readonly core: PhysicsCore) {}

  get count(): number {
    return this.recs.size;
  }

  /** 틱 시작: 사라진 엔티티의 몸을 지우고, 있는 것은 현재 위치로 옮긴다 */
  sync(poses: readonly EntityPose[]): void {
    const alive = new Set<number>();
    for (const p of poses) alive.add(p.id);
    for (const [id, rec] of this.recs) {
      if (alive.has(id)) continue;
      this.core.world.removeRigidBody(rec.body);
      this.recs.delete(id);
    }
    for (const p of poses) {
      let rec = this.recs.get(p.id);
      if (rec && (rec.width !== p.width || rec.height !== p.height)) {
        this.core.world.removeRigidBody(rec.body);
        this.recs.delete(p.id);
        rec = undefined;
      }
      if (!rec) rec = this.create(p);
      rec.body.setNextKinematicTranslation({ x: p.x, y: p.y + p.height / 2, z: p.z });
    }
  }

  private create(p: EntityPose): Rec {
    const r = p.width / 2;
    const half = Math.max(0.01, p.height / 2 - r);
    const body = this.core.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y + p.height / 2, p.z));
    const collider = this.core.world.createCollider(RAPIER.ColliderDesc.capsule(half, r).setCollisionGroups(ENTITY_GROUPS).setFriction(0), body);
    const rec = { body, collider, width: p.width, height: p.height };
    this.recs.set(p.id, rec);
    return rec;
  }
}
