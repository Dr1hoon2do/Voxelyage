import { AttackPose, type Beat, type Pose } from './attackPose';

/** 조준(사격, 부채꼴 사격): 팔을 앞으로 뻗어 겨눈다 */
export class AimPose extends AttackPose {
  at({ up, go }: Beat): Pose {
    const k = Math.max(up, go);
    return this.pose({ armR: 1.57 * k, armL: 1.3 * k, lean: 0.1 * go });
  }
}
