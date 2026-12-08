import { ConeAttack } from './coneAttack';

/** 찌르기: 좁고 멀리 내지른다 */
export class ThrustAttack extends ConeAttack {
  protected readonly arc = 50;
  protected readonly push = 6;
}
