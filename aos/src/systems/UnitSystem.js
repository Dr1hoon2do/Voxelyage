/* 유닛 갱신: 상태이상 틱 → u.update(dt) (영웅은 봇 판단 → 영웅 틱, 미니언/몬스터/구조물은 각자의 update) → 영웅 글로벌 틱 → 죽은 영웅 갱신 → 분리/경계.
   봇 판단(영웅별 BotController)은 순서 보존을 위해 Hero.update 안에서 영웅 틱 직전에 호출된다(별도 시스템으로 분리하면 결과가 달라진다). */
export class UnitSystem {
  constructor(game) { this.game = game; }
  update(dt) {
    const G = this.game.state;
    const P = this.game.perf;
    if (P.on) {   // 프로파일 중: 종류별(미니언/몬스터/구조물) 합계를 따로 잰다 (영웅은 Hero.update 가 bot/hero 로 잰다)
      for (const u of G.units) {
        if (u.dead) { if (u.type !== 'hero') u.deadT += dt; continue; }
        const t0 = performance.now();
        if (!u.structure) u.status.tick(dt);
        u.update(dt);
        if (u.type !== 'hero') P.add('unit.' + u.type, performance.now() - t0);
      }
    } else {
      for (const u of G.units) {
        if (u.dead) { if (u.type !== 'hero') u.deadT += dt; continue; }
        if (!u.structure) u.status.tick(dt);
        u.update(dt);
      }
    }
    for (const h of G.heroes) if (h.def.gtick) h.def.gtick(h, dt);
    // 죽은 영웅도 갱신
    for (const h of G.heroes) if (h.dead) h.update(dt);
    if (P.on) { const t0 = performance.now(); this.game.world.separate(); P.add('unit.separate', performance.now() - t0); } else this.game.world.separate();
  }
}
