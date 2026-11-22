/**
 * EntityModel — 엔티티 한 마리를 그리는 모델의 틀. 종류(type)마다 모델 클래스를 하나 만들고
 * defineEntityModel 로 등록하면 EntityViews 가 알아서 만들고 갱신하고 치운다.
 * 모델은 엔티티의 상태(위치·방향·속력·머리 …)를 읽어 몸을 움직이기만 하고, 시뮬레이션을 바꾸지 않는다.
 */
import type * as THREE from 'three';
import type { Entity } from '../../../shared/entity/entity';
import type { Sim } from '../../../shared/sim';

export interface EntityModel {
  /** 월드에 붙는 최상위 노드. 위치·방향은 EntityViews 가 정한다 */
  readonly root: THREE.Object3D;
  /** 매 프레임: 걸음·표정 같은 몸짓. 위치·방향은 이미 root 에 반영되어 있다 */
  update(e: Entity, dt: number, time: number, sim: Sim): void;
  dispose(): void;
}

export type EntityModelFactory = (e: Entity) => EntityModel;

const FACTORIES = new Map<string, EntityModelFactory>();

export function defineEntityModel(type: string, factory: EntityModelFactory): void {
  if (FACTORIES.has(type)) throw new Error(`엔티티 모델 ${type} 가 겹칩니다`);
  FACTORIES.set(type, factory);
}

export const modelFor = (e: Entity): EntityModel | null => FACTORIES.get(e.type)?.(e) ?? null;
