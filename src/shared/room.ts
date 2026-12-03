/** 방 설정: 세계를 만들 때 정하고 저장에 들어간다 */
export interface RoomRules {
  /** 최대 인원 (2~4) */
  maxPlayers: number;
  /** 플레이어끼리 공격할 수 있나 */
  pvp: boolean;
}

export const DEFAULT_ROOM: RoomRules = { maxPlayers: 4, pvp: false };
