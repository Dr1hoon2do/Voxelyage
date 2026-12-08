import { ShootAttack } from './shootAttack';

/** 부채꼴 사격: 여러 발을 넓게 퍼뜨려 쏜다 */
export class FanAttack extends ShootAttack {
  protected override get count(): number {
    return this.def.n ?? 5;
  }
  protected override get spread(): number {
    return 0.9;
  }
}
