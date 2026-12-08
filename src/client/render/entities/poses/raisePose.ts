import { AttackPose, type Beat, type Pose } from './attackPose';

/** 팔 치켜들기(운석, 소환): 두 팔을 올린 채 유지하다가 마무리에서 내린다 */
export class RaisePose extends AttackPose {
  at({ ph, p }: Beat): Pose {
    const arm = 2.8 * (ph === 'rec' ? 1 - p : 1) * (ph === 'wind' ? p : 1);
    return this.pose({ armL: arm, armR: arm, lean: -0.15 });
  }
}
