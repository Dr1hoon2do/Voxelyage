import { AttackPose, type Beat, type Pose } from './attackPose';

/** 휘두르기: 팔을 머리 위로 들었다가 내리친다 */
export class SwingPose extends AttackPose {
  at({ up, go }: Beat): Pose {
    return this.pose({ armR: 2.7 * up + 0.7 * go, armL: 0.4 * up, lean: -0.25 * up + 0.35 * go });
  }
}
