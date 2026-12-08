import type { EntityContext } from '../entity';
import { MINION_OF } from '../monsterDefs';
import { hash2 } from '../../core/noise';
import { MonsterAttack, type Target } from './monsterAttack';

/** 졸개 소환: 주변에 졸개를 불러낸다 (한 번에 4마리까지 거느린다) */
export class SummonAttack extends MonsterAttack {
  fire(ctx: EntityContext, _target: Target | null): void {
    const sim = ctx.sim, m = this.m;
    const kind = MINION_OF[m.def.id];
    const have = m.minionCount(sim);
    for (let i = 0; kind && i < (this.def.n ?? 2) && have + i < 4; i++) {
      const ang = hash2(m.id, i + Math.floor(sim.time), sim.seed) * Math.PI * 2;
      const x = m.x + Math.cos(ang) * 3, z = m.z + Math.sin(ang) * 3;
      const minion = sim.monsters.spawnAt(kind, x, sim.gen.surfaceAt(Math.floor(x), Math.floor(z)) + 1, z);
      minion.master = m.id;
      sim.effects.push('smoke', x, minion.y + 0.5, z, 1);
    }
  }
}
