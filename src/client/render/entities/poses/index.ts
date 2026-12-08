/** 공격 종류 → 몸짓 표. 새 몸짓은 여기에 등록한다 */
import type { AttackKind } from '../../../../shared/entity/monsterDefs';
import { AimPose } from './aimPose';
import type { AttackPose } from './attackPose';
import { BitePose } from './bitePose';
import { BlinkPose } from './blinkPose';
import { ChargePose } from './chargePose';
import { LeapPose } from './leapPose';
import { RaisePose } from './raisePose';
import { SlamPose } from './slamPose';
import { SwingPose } from './swingPose';
import { ThrowPose } from './throwPose';
import { ThrustPose } from './thrustPose';

const aim = new AimPose(), raise = new RaisePose(), toss = new ThrowPose();

/** 몸짓은 상태가 없어서 종류마다 하나를 같이 쓴다 */
export const ATTACK_POSES: Record<AttackKind, AttackPose> = {
  swing: new SwingPose(),
  thrust: new ThrustPose(),
  bite: new BitePose(),
  leap: new LeapPose(),
  charge: new ChargePose(),
  slam: new SlamPose(),
  throw: toss,
  rip: toss,
  meteor: raise,
  summon: raise,
  shoot: aim,
  fan: aim,
  blink: new BlinkPose(),
};
