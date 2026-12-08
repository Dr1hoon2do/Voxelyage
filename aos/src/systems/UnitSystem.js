import { tickStatus } from '../units/StatusEffects.js';
import { updateHero } from '../units/Hero.js';
import { updateMinion } from '../units/Minion.js';
import { updateMonster } from '../units/Monster.js';
import { updateStructure } from '../units/Structure.js';
import { separate } from '../units/Unit.js';

/* 유닛 갱신: 상태이상 틱 → (영웅이면 봇 판단 → 영웅 갱신 | 미니언 | 구조물) → 영웅 글로벌 틱 → 죽은 영웅 갱신 → 분리/경계.
   봇 판단(BotController)은 순서 보존을 위해 유닛별로 updateHero 직전에 끼워 호출한다(별도 시스템으로 분리하면 결과가 달라진다). */
export class UnitSystem {
  constructor(game) { this.game = game; this.bots = game.bots; }
  update(dt) {
    const G = this.game.state, bots = this.bots;
    for (const u of G.units) {
      if (u.dead) { if (u.type !== 'hero') u.deadT += dt; continue; }
      if (!u.structure) tickStatus(u, dt);
      if (u.type === 'hero') { if (u.bot) bots.update(u, dt); updateHero(u, dt); }
      else if (u.type === 'minion') updateMinion(u, dt);
      else if (u.type === 'monster') updateMonster(u, dt);
      else updateStructure(u, dt);
    }
    for (const h of G.heroes) if (h.def.gtick) h.def.gtick(h, dt);
    // 죽은 영웅도 갱신
    for (const h of G.heroes) if (h.dead) { if (h.bot) bots.update(h, dt); updateHero(h, dt); }
    separate(dt);
  }
}
