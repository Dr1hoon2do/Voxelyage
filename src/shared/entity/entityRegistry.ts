/**
 * 엔티티 종류 레지스트리: 저장된 스냅샷(type)에서 엔티티를 되살리는 틀.
 * 새 종류는 자기 파일에서 defineEntityType('종류', (스냅샷, sim) => 엔티티) 로 등록한다.
 */
import type { Sim } from '../sim';
import type { Entity, EntitySnapshot } from './entity';

type Factory = (s: EntitySnapshot, sim: Sim) => Entity;
const FACTORIES = new Map<string, Factory>();

export function defineEntityType(type: string, factory: Factory): void {
  if (FACTORIES.has(type)) throw new Error(`엔티티 종류 ${type} 가 겹칩니다`);
  FACTORIES.set(type, factory);
}

/** 스냅샷으로 엔티티를 되살린다. 모르는 종류면 null (새 버전에서 만든 저장을 조용히 건너뛴다) */
export function restoreEntity(s: EntitySnapshot, sim: Sim): Entity | null {
  return FACTORIES.get(s.type)?.(s, sim) ?? null;
}
