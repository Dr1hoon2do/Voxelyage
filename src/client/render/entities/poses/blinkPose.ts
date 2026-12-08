import { AttackPose, type Beat, type Pose } from './attackPose';

/** 순간이동: 몸이 사라졌다가 다시 나타난다 */
export class BlinkPose extends AttackPose {
  at({ ph, p }: Beat): Pose {
    return this.pose({ shrink: ph === 'wind' ? Math.max(0.05, 1 - p * 0.95) : ph === 'act' ? Math.max(0.05, p) : 1 });
  }
}
