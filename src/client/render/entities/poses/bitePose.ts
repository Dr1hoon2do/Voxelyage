import { AttackPose, type Beat, type Pose } from './attackPose';

/** 물기: 몸을 낮췄다가 머리를 내민다 */
export class BitePose extends AttackPose {
  at({ up, go }: Beat): Pose {
    return this.pose({ lunge: go, lean: 0.25 * go, crouch: 0.1 * up });
  }
}
