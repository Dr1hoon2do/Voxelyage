import { updateProjs } from '../combat/Projectiles.js';

/* 투사체 이동/충돌/폭발 (G.projs). 구현은 combat/Projectiles.js. */
export class ProjectileSystem {
  constructor(game) { this.game = game; }
  update(dt) { updateProjs(dt); }
}
