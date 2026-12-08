import { AttackPose, type Beat, type Pose } from './attackPose';

/** 내려찍기: 두 팔을 번쩍 들었다가 찍는다 */
export class SlamPose extends AttackPose {
  at({ up, go }: Beat): Pose {
    const arm = 2.8 * up + 0.5 * go;
    return this.pose({ armL: arm, armR: arm, crouch: 0.2 * go, lean: -0.2 * up + 0.4 * go });
  }
}
