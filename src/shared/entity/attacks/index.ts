/** 공격 종류 → 공격 클래스 표. 새 공격은 여기에 등록한다 */
import type { AttackDef, AttackKind } from '../monsterDefs';
import type { Monster } from '../monster';
import { BiteAttack } from './biteAttack';
import { BlinkAttack } from './blinkAttack';
import { ChargeAttack } from './chargeAttack';
import { FanAttack } from './fanAttack';
import { LeapAttack } from './leapAttack';
import { MeteorAttack } from './meteorAttack';
import type { MonsterAttack } from './monsterAttack';
import { RipAttack } from './ripAttack';
import { ShootAttack } from './shootAttack';
import { SlamAttack } from './slamAttack';
import { SummonAttack } from './summonAttack';
import { SwingAttack } from './swingAttack';
import { ThrowAttack } from './throwAttack';
import { ThrustAttack } from './thrustAttack';

type AttackClass = new (def: AttackDef, m: Monster) => MonsterAttack;

const ATTACKS: Record<AttackKind, AttackClass> = {
  bite: BiteAttack,
  swing: SwingAttack,
  thrust: ThrustAttack,
  leap: LeapAttack,
  charge: ChargeAttack,
  slam: SlamAttack,
  throw: ThrowAttack,
  rip: RipAttack,
  shoot: ShootAttack,
  fan: FanAttack,
  summon: SummonAttack,
  meteor: MeteorAttack,
  blink: BlinkAttack,
};

/** 공격을 시작할 때마다 새 인스턴스를 만든다 */
export function createAttack(def: AttackDef, m: Monster): MonsterAttack {
  return new ATTACKS[def.kind](def, m);
}
