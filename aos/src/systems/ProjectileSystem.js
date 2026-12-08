/* 투사체 이동/충돌/폭발 (G.projs). 구현은 combat/Projectiles.js (game.combat.proj). */
export class ProjectileSystem {
  constructor(game) { this.game = game; }
  update(dt) { this.game.combat.proj.update(dt); }
}
