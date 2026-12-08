/**
 * AttackPose — 공격 종류 하나의 몸짓. 종류마다 하위 클래스가 하나씩 있고, MonsterModel 이 스냅샷의 "종류:단계"에 맞는 것을 골라 쓴다.
 * 새 몸짓을 더하려면: 이 클래스를 상속한 파일 하나 작성 → index.ts 의 표에 등록한다.
 */

/** 몸의 각 부위가 취할 자세 (팔: + 는 위로 들어 올림, 1.57 이 앞으로 뻗음, 2.8 이 머리 위) */
export interface Pose {
  armL: number;
  armR: number;
  lean: number;
  crouch: number;
  lunge: number;
  squash: number;
  shrink: number;
  jit: number;
}

export const NEUTRAL: Readonly<Pose> = { armL: 0, armR: 0, lean: 0, crouch: 0, lunge: 0, squash: 0, shrink: 1, jit: 0 };

export type Phase = 'wind' | 'act' | 'rec';

/** 지금 단계와 진행 정도 */
export interface Beat {
  ph: Phase;
  /** 단계 안의 진행 0..1 */
  p: number;
  /** 힘을 모은 정도: 준비에서 1 로 오르고 실행에서 풀린다 */
  up: number;
  /** 내지른 정도: 실행에서 1 로 오르고 마무리에서 풀린다 */
  go: number;
}

export abstract class AttackPose {
  /** 이 순간의 목표 자세. 부드럽게 이어 붙이는 것은 MonsterModel 이 한다 */
  abstract at(b: Beat): Pose;

  protected pose(p: Partial<Pose>): Pose {
    return { ...NEUTRAL, ...p };
  }
}
