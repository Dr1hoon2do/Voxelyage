/**
 * PlayerProgress — 플레이어 한 명의 진행 기록: 평판, 의뢰, 탐험한 곳, 항해일지, 보물 표시.
 * 저장되는 순수 데이터다 (규칙은 ReputationSystem·QuestSystem·ExplorationSystem 이 가진다).
 */
import type { QuestData } from '../quests/quest';
import type { SkillState } from '../skills/skillDefs';

export interface LogEntry {
  /** 월드 시간 (초) */
  t: number;
  text: string;
}

export interface Treasure {
  x: number;
  z: number;
  /** 보물 지도에 적힌 섬 이름 대신 쓰는 짧은 설명 */
  hint: string;
}

export interface ProgressSnapshot {
  player: number;
  rep: Record<string, number>;
  quests: QuestData[];
  doneQuests: number;
  /** 탐험한 격자 칸 (EXPLORE_CELL m 단위, 압축된 키 목록) */
  explored: number[];
  /** 발견한 항구 표식 → 이름 */
  harbors: Record<string, string>;
  log: LogEntry[];
  treasure: Treasure | null;
  /** 숙련 분야별 레벨과 진행 경험치 */
  skills?: Record<string, SkillState>;
  /** 시련을 처음 깬 던전 표식 */
  dungeons?: string[];
}

export class PlayerProgress {
  rep: Record<string, number> = { merchants: 0, pirates: 0, guild: 0 };
  quests: QuestData[] = [];
  doneQuests = 0;
  readonly explored = new Set<number>();
  harbors: Record<string, string> = {};
  log: LogEntry[] = [];
  treasure: Treasure | null = null;
  skills: Record<string, SkillState> = {};
  readonly dungeons = new Set<string>();

  constructor(readonly player: number) {}

  addLog(t: number, text: string): void {
    this.log.push({ t, text });
    if (this.log.length > 60) this.log.shift();
  }

  snapshot(): ProgressSnapshot {
    return {
      player: this.player,
      rep: { ...this.rep },
      quests: this.quests.map((q) => ({ ...q })),
      doneQuests: this.doneQuests,
      explored: [...this.explored],
      harbors: { ...this.harbors },
      log: this.log.map((l) => ({ ...l })),
      treasure: this.treasure ? { ...this.treasure } : null,
      skills: Object.fromEntries(Object.entries(this.skills).map(([k, v]) => [k, { ...v }])),
      dungeons: [...this.dungeons],
    };
  }

  static from(s: ProgressSnapshot): PlayerProgress {
    const p = new PlayerProgress(s.player);
    p.rep = { merchants: 0, pirates: 0, guild: 0, ...s.rep };
    p.quests = s.quests.map((q) => ({ ...q }));
    p.doneQuests = s.doneQuests ?? 0;
    for (const k of s.explored ?? []) p.explored.add(k);
    p.harbors = { ...(s.harbors ?? {}) };
    p.log = (s.log ?? []).map((l) => ({ ...l }));
    p.treasure = s.treasure ? { ...s.treasure } : null;
    for (const k of s.dungeons ?? []) p.dungeons.add(k);
    for (const [k, v] of Object.entries(s.skills ?? {})) p.skills[k] = { ...v };
    return p;
  }
}
