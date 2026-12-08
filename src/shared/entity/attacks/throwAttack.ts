import type { EntityContext } from '../entity';
import { AttackFx } from './attackFx';
import { MonsterAttack, type Target } from './monsterAttack';

/** 바위 던지기: 바위를 던진다. 여러 개면 옆으로 퍼뜨려 던진다 */
export class ThrowAttack extends MonsterAttack {
  /** 던질 바위의 색 (하위 클래스가 바꾼다) */
  protected rockColor(_ctx: EntityContext): number {
    return 0x7a7a80;
  }

  fire(ctx: EntityContext, target: Target | null): void {
    if (!target) return;
    const m = this.m, p = target.p, n = this.def.n ?? 1;
    for (let i = 0; i < n; i++) {
      const side = (i - (n - 1) / 2) * 2.2;
      const sx = -Math.cos(m.yaw) * side * 0.4, sz = Math.sin(m.yaw) * side * 0.4;
      AttackFx.lobRock(m, ctx.sim, { x: m.x + sx - Math.sin(m.yaw), y: m.y + m.def.height * 0.8, z: m.z + sz - Math.cos(m.yaw) }, { x: p.x - sz * 2.5, y: p.y + 0.8, z: p.z + sx * 2.5 }, this.rockColor(ctx), this.dmg, 0.5);
    }
  }
}
