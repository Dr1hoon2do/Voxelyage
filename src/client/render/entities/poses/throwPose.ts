import { AttackPose, type Beat, type Pose } from './attackPose';

/** 던지기(바위 뜯어 던지기 포함): 두 팔로 머리 위에 들었다가 앞으로 던진다 */
export class ThrowPose extends AttackPose {
  at({ up, go }: Beat): Pose {
    const arm = 2.7 * up + 1.2 * go;
    return this.pose({ armL: arm, armR: arm, lean: -0.3 * up + 0.3 * go });
  }
}
