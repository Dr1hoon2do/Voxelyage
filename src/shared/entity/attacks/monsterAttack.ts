/**
 * MonsterAttack — 몬스터 공격 한 번의 동작. 공격 종류마다 하위 클래스가 하나씩 있고, 몬스터가 공격을 시작할 때마다 새로 만든다
 * (돌진 방향, 도약 속도 같은 그 공격만의 상태는 인스턴스가 가진다).
 * 단계 진행(준비 → 실행 → 마무리)과 쿨다운은 Monster 가 맡고, 실행 단계에서 일어나는 일은 이 클래스가 맡는다.
 * 새 공격을 더하려면: AttackKind 에 이름 추가 → 이 클래스를 상속한 파일 하나 작성 → index.ts 의 표에 등록 → monsterDefs 의 attacks 에 쓰기.
 */
import type { PlayerState } from '../../player';
import type { AttackDef } from '../monsterDefs';
import type { EntityContext } from '../entity';
import type { Monster } from '../monster';

/** 가장 가까운 플레이어와 거리 */
export interface Target {
  p: PlayerState;
  d: number;
}

export abstract class MonsterAttack {
  /** 실행 단계에 들어선 뒤 지난 시간 */
  protected t = 0;

  constructor(readonly def: AttackDef, protected readonly m: Monster) {}

  /** 이 공격의 피해 (몬스터 기본 피해 x 배율) */
  protected get dmg(): number {
    return this.m.def.damage * this.def.dmg;
  }

  /** 땅을 파는 공격이 몬스터 자신의 발밑은 파지 않도록 남기는 반지름 (자기가 구덩이에 빠져 못 나오는 일을 막는다) */
  protected get spare(): number {
    return this.m.def.width / 2 + 0.6;
  }

  /** 준비 동안 플레이어 쪽으로 돌아서는 속도 (rad/s) */
  get turnRate(): number {
    return 6;
  }

  /** 마무리(빈틈)가 길어지는 배수. 돌진이 벽에 막히면 늘어난다 */
  get recoverScale(): number {
    return 1;
  }

  /** 실행 단계가 시작되는 순간 한 번 */
  abstract fire(ctx: EntityContext, target: Target | null): void;

  /** 실행 단계 동안 매 틱. 끝났으면 true. 기본은 제자리에서 act 시간만큼 여운을 둔다 */
  step(dt: number, ctx: EntityContext, target: Target | null): boolean {
    this.t += dt;
    return this.tick(dt, ctx, target);
  }

  protected tick(dt: number, ctx: EntityContext, _target: Target | null): boolean {
    ctx.body.step(this.m, dt, 0, 0);
    return this.t >= this.def.act;
  }
}
