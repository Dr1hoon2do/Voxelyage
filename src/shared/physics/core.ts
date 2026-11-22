/** 물리 구성요소들이 서로 쓰는 공용 객체 (순환 참조를 피하려고 인터페이스로 둔다) */
import type RAPIER from '@dimforge/rapier3d-compat';
import type { World } from '../world/world';
import type { ColliderRegistry } from './registry';
import type { ShipBodies } from './shipBodies';
import type { TerrainColliders } from './terrain';

export interface PhysicsCore {
  /** 엔진 세계 */
  readonly world: RAPIER.World;
  /** 게임 월드 (복셀 청크) */
  readonly game: World;
  readonly registry: ColliderRegistry;
  readonly terrain: TerrainColliders;
  readonly ships: ShipBodies;
}
