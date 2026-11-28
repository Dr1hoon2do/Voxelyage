/**
 * 저장 형식 버전 관리.
 *
 * 스냅샷에는 버전 번호(v)가 들어간다. 불러올 때 오래된 저장은 MIGRATIONS 를 순서대로 거쳐 최신 형식으로 올린다.
 * 저장 형식을 바꿀 때 (필드 추가·이름 변경·단위 변경):
 *   1) SAVE_VERSION 을 하나 올리고
 *   2) MIGRATIONS[이전 버전] 에 "이전 형식 → 다음 형식" 변환을 더한다.
 * 버전 정보가 없는 저장은 1 로 본다. 더 새 버전의 저장은 읽지 않고 오류로 알린다 (조용히 망가뜨리지 않으려고).
 *
 * 청크(지형 수정)·피해는 IndexedDB 의 별도 저장소라서 client/save.ts 의 DB 버전이 따로 관리한다.
 */

export const SAVE_VERSION = 15;

export class SaveTooNewError extends Error {
  constructor(readonly found: number) {
    super(`이 저장은 더 새 버전(${found})의 게임에서 만들어졌습니다. 현재 게임은 ${SAVE_VERSION} 까지 읽을 수 있습니다.`);
  }
}

type Raw = Record<string, unknown> & { v?: number };

/** from → from+1 변환 */
const MIGRATIONS: Record<number, (s: Raw) => Raw> = {
  // 1 → 2: 플레이어에 짐 배율·질량, 바닥 아이템·인벤토리 목록을 항상 채운다 (예전에는 읽을 때 기본값을 끼워 넣었다)
  1: (s) => {
    const players = (s.players as Record<string, unknown>[] | undefined) ?? [];
    return {
      ...s,
      players: players.map((p) => ({ ...p, speedMul: p.speedMul ?? 1, jumpMul: p.jumpMul ?? 1, mass: p.mass ?? 75 })),
      drops: s.drops ?? [],
      inventories: s.inventories ?? [],
    };
  },
  // 2 → 3: 닻 목록 (예전 저장에는 없다)
  2: (s) => ({ ...s, anchors: s.anchors ?? [] }),
  // 3 → 4: 플레이어에 허기, NPC 목록 (월드 시계는 time 을 그대로 쓴다). 예전 음식에는 만든 시각이 없어 상하지 않는다
  3: (s) => {
    const players = (s.players as Record<string, unknown>[] | undefined) ?? [];
    return { ...s, players: players.map((p) => ({ ...p, hunger: p.hunger ?? 1 })), npcs: s.npcs ?? [] };
  },
  // 14 → 15: 플레이어의 수레 손잡이 상태
  14: (s) => {
    const players = (s.players as Record<string, unknown>[] | undefined) ?? [];
    return { ...s, players: players.map((p) => ({ ...p, cart: 0, cartCell: [0, 0, 0], cartOff: [0, 1] })) };
  },
  // 13 → 14: 플레이어가 놓은 자연물 블록 표시
  13: (s) => ({ ...s, placed: s.placed ?? [] }),
  // 12 → 13: 플레이어에 수분과 바닷물 상태이상
  12: (s) => {
    const players = (s.players as Record<string, unknown>[] | undefined) ?? [];
    return { ...s, players: players.map((p) => ({ ...p, thirst: p.thirst ?? 1, saltStage: p.saltStage ?? 0, saltT: p.saltT ?? 0, saltMl: p.saltMl ?? 0 })) };
  },
  // 11 → 12: 월드 생성 규칙 버전. 이전 저장은 1(작은 섬)로 계속 열린다
  11: (s) => ({ ...s, genVersion: s.genVersion ?? 1 }),
  // 10 → 11: 월드의 내용물 있는 블록 상태 목록 (배 위의 것은 배 저장에 들어 있다)
  10: (s) => ({ ...s, blockStates: s.blockStates ?? [] }),
  // 9 → 10: 개별 아이템(도구·물통) 목록. 예전 저장의 도구는 기본 id 로 들어 있어서 불러올 때 Inventory 가 기본 부품의 개별 도구로 바꾼다
  9: (s) => ({ ...s, items: s.items ?? [] }),
  // 8 → 9: 진행 기록(평판·의뢰·탐험·일지·보물)
  8: (s) => ({ ...s, progress: s.progress ?? [] }),
  // 7 → 8: 바다 NPC 배(상선·해적선) 목록
  7: (s) => ({ ...s, traffic: s.traffic ?? [] }),
  // 6 → 7: 선원 지침 (엔티티 종류에 선원이 늘었다)
  6: (s) => ({ ...s, crewOrders: s.crewOrders ?? [] }),
  // 5 → 6: 플레이어에 체력·기력·숨
  5: (s) => {
    const players = (s.players as Record<string, unknown>[] | undefined) ?? [];
    return { ...s, players: players.map((p) => ({ ...p, health: p.health ?? 100, stamina: p.stamina ?? 100, breath: p.breath ?? 1, exhausted: false, dead: false, hurtAt: -99, hurtCause: '' })) };
  },
  // 4 → 5: NPC 목록(npcs)이 엔티티 목록(entities, 종류 type 이 붙는다)으로 일반화됐다
  4: (s) => {
    const npcs = (s.npcs as Record<string, unknown>[] | undefined) ?? [];
    const { npcs: _drop, nextNpcId, ...rest } = s as Record<string, unknown>;
    void _drop;
    return { ...rest, entities: npcs.map((n) => ({ type: 'npc', ...n })), nextEntityId: nextNpcId };
  },
};

/** 어떤 버전의 스냅샷이든 최신 형식으로 올린다 (원본은 건드리지 않는다) */
export function migrateSnapshot<T>(raw: unknown): T {
  let s = structuredClone(raw) as Raw;
  let v = typeof s.v === 'number' ? s.v : 1;
  if (v > SAVE_VERSION) throw new SaveTooNewError(v);
  while (v < SAVE_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) throw new Error(`저장 버전 ${v} 에서 올리는 변환이 없습니다`);
    s = m(s);
    v++;
    s.v = v;
  }
  s.v = SAVE_VERSION;
  return s as T;
}
