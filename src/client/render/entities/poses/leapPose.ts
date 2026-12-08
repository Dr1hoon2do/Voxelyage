import { AttackPose, type Beat, type Pose } from './attackPose';

/** 도약: 웅크렸다가 뛰어오르며 늘어난다 */
export class LeapPose extends AttackPose {
  at({ ph, up }: Beat): Pose {
    return this.pose({ crouch: 0.35 * up, squash: ph === 'act' ? 0.3 : 0, lean: 0.3 * up });
  }
}
