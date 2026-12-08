import { AttackPose, type Beat, type Pose } from './attackPose';

/** 돌진: 몸을 떨며 힘을 모으고 앞으로 숙여 달린다 */
export class ChargePose extends AttackPose {
  at({ up, go }: Beat): Pose {
    return this.pose({ crouch: 0.1 * up, lean: 0.45 * Math.max(up, go), jit: 0.05 * up });
  }
}
