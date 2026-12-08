import { AttackPose, type Beat, type Pose } from './attackPose';

/** 찌르기: 팔을 뒤로 당겼다가 앞으로 내지른다 */
export class ThrustPose extends AttackPose {
  at({ up, go }: Beat): Pose {
    return this.pose({ armR: -0.9 * up + 1.57 * go, lean: -0.2 * up + 0.3 * go, lunge: go });
  }
}
