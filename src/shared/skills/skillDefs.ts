/**
 * 숙련 분야 정의와 레벨 규칙 (순수 데이터와 순수 함수).
 * 분야마다 그 분야의 행동을 하면 경험치가 쌓이고 레벨이 오른다. 레벨은 패시브 수치 강화로만 쓰인다.
 * 경험치 곡선은 선형이다: 다음 레벨에 필요한 경험치 = XP_BASE + XP_STEP x 지금 레벨 (임시 숫자, 플레이하며 맞춘다).
 */
export type SkillId =
  | 'blunt' | 'blade' | 'gun' | 'bow'
  | 'woodcutting' | 'mining' | 'digging' | 'fishing' | 'cooking' | 'smithing' | 'building' | 'gathering'
  | 'running' | 'swimming';

export type SkillGroup = 'weapon' | 'work' | 'body';

export interface SkillDef {
  id: SkillId;
  name: string;
  group: SkillGroup;
  /** 레벨 하나가 주는 효과 (화면 설명) */
  perLevel: string;
}

export const SKILLS: SkillDef[] = [
  { id: 'blunt', name: '둔기', group: 'weapon', perLevel: '맨손·도구·둔기 공격 피해 +5%' },
  { id: 'blade', name: '날붙이', group: 'weapon', perLevel: '칼·창 공격 피해 +5%' },
  { id: 'gun', name: '총', group: 'weapon', perLevel: '총 피해 +5%' },
  { id: 'bow', name: '활', group: 'weapon', perLevel: '활 피해 +5%' },
  { id: 'woodcutting', name: '벌목', group: 'work', perLevel: '나무 캐기 피해 +5%' },
  { id: 'mining', name: '채광', group: 'work', perLevel: '돌·광석 캐기 피해 +5%' },
  { id: 'digging', name: '굴착', group: 'work', perLevel: '흙·모래 캐기 피해 +5%' },
  { id: 'fishing', name: '낚시', group: 'work', perLevel: '건질 때 한 마리 더 잡을 확률 +4%' },
  { id: 'cooking', name: '요리', group: 'work', perLevel: '요리 결과가 하나 더 나올 확률 +4%' },
  { id: 'smithing', name: '대장', group: 'work', perLevel: '금속 제작 결과가 하나 더 나올 확률 +4%' },
  { id: 'building', name: '건축', group: 'work', perLevel: '블록을 놓을 때 재료가 안 들 확률 +3%' },
  { id: 'gathering', name: '채집', group: 'work', perLevel: '풀·열매를 딸 때 두 배로 나올 확률 +5%' },
  { id: 'running', name: '달리기', group: 'body', perLevel: '달릴 때 기력 소모 -4%' },
  { id: 'swimming', name: '수영', group: 'body', perLevel: '헤엄칠 때 기력 소모 -4%' },
];

export const SKILL_BY_ID: Record<SkillId, SkillDef> = Object.fromEntries(SKILLS.map((s) => [s.id, s])) as Record<SkillId, SkillDef>;

export const MAX_LEVEL = 10;
export const XP_BASE = 30;
export const XP_STEP = 20;

/** 지금 레벨에서 다음 레벨까지 필요한 경험치 (최대 레벨이면 0) */
export function xpNeeded(level: number): number {
  return level >= MAX_LEVEL ? 0 : XP_BASE + XP_STEP * level;
}

export interface SkillState {
  lv: number;
  xp: number;
}

/** 경험치를 더해 레벨을 올린다. 오른 레벨 수를 돌려준다 */
export function addXp(s: SkillState, amount: number): number {
  if (s.lv >= MAX_LEVEL || amount <= 0) return 0;
  s.xp += amount;
  let ups = 0;
  while (s.lv < MAX_LEVEL && s.xp >= xpNeeded(s.lv)) {
    s.xp -= xpNeeded(s.lv);
    s.lv++;
    ups++;
  }
  if (s.lv >= MAX_LEVEL) s.xp = 0;
  return ups;
}

/** 레벨에 따른 곱셈 배율 (피해 +5% 처럼). per 는 레벨 하나당 증가 */
export const levelMul = (level: number, per: number): number => 1 + per * level;
/** 레벨에 따른 확률 (0~1) */
export const levelChance = (level: number, per: number): number => Math.min(1, per * level);
/** 레벨에 따라 줄어드는 소모 배율 (최소 0.4) */
export const levelCostMul = (level: number, per: number): number => Math.max(0.4, 1 - per * level);
