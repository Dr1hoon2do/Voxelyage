/**
 * ShipOrders — 한 척의 배에 내려진 지침. 선원들이 이 지침대로 줄·노·키·닻을 움직인다.
 *   sails   돛: keep(그대로) | full(활짝) | furl(접기)
 *   rowing  노: off | fwd | back
 *   anchor  닻: keep | drop | raise  (선원이 처리하면 keep 으로 돌아간다)
 *   goto    목적지(월드 x,z): 있으면 자동 항해 (조타·돛 각도·노·닻을 알아서)
 */
export type SailOrder = 'keep' | 'full' | 'furl';
export type RowOrder = 'off' | 'fwd' | 'back';
export type AnchorOrder = 'keep' | 'drop' | 'raise';

export interface ShipOrders {
  sails: SailOrder;
  rowing: RowOrder;
  anchor: AnchorOrder;
  goto: { x: number; z: number } | null;
  /** 자동 항해: 맞바람을 지그재그로 가는 쪽(+1 오른쪽 / −1 왼쪽)과 출발점 (기준 항로선) */
  tack: 1 | -1;
  /** 대포 사격: 켜면 포수 선원이 대포를 장전하고 가까운 적에게 쏜다 */
  fire: boolean;
  /** 이 배를 모는 편 (선원 자리 배정은 이 편 선원만) */
  team: string;
  origin: { x: number; z: number } | null;
}

export const newOrders = (): ShipOrders => ({ sails: 'keep', rowing: 'off', anchor: 'keep', goto: null, tack: 1, origin: null, fire: false, team: 'player' });

export interface OrdersSnapshot {
  ship: number;
  sails: SailOrder;
  rowing: RowOrder;
  goto: { x: number; z: number } | null;
  team?: string;
  fire?: boolean;
}
