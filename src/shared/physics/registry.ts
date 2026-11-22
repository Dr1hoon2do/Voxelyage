/**
 * 콜라이더 → 주인 대응표.
 * 엔진이 돌려주는 콜라이더(충돌 이벤트, 광선, 접촉)가 어느 구조물·지형·플레이어·아이템의 것인지 알아낸다.
 */
import type { Anchor } from '../ships/anchors';
import type { Drop } from '../gameplay/drops';
import type { PlayerState } from '../player';
import type { Ship } from '../ships/ship';

export type Owner =
  | { kind: 'ship'; ship: Ship }
  | { kind: 'terrain'; key: number }
  | { kind: 'player'; player: PlayerState }
  | { kind: 'drop'; drop: Drop }
  | { kind: 'anchor'; anchor: Anchor };

export class ColliderRegistry {
  private readonly owners = new Map<number, Owner>();

  set(handle: number, owner: Owner): void {
    this.owners.set(handle, owner);
  }

  delete(handle: number): void {
    this.owners.delete(handle);
  }

  get(handle: number): Owner | undefined {
    return this.owners.get(handle);
  }

  /** 콜라이더가 구조물의 것이면 그 구조물 */
  shipOf(handle: number): Ship | undefined {
    const o = this.owners.get(handle);
    return o && o.kind === 'ship' ? o.ship : undefined;
  }
}
