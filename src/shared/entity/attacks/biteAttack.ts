import { ConeAttack } from './coneAttack';

/** 물기: 가까운 앞쪽을 넓게 문다 */
export class BiteAttack extends ConeAttack {
  protected readonly arc = 80;
  protected readonly push = 3;
}
