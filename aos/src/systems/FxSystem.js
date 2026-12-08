import { updateFx } from '../render/Fx.js';

/* 파티클/데칼/플로터 갱신 + 화면 흔들림 감쇠 */
export class FxSystem {
  constructor(game) { this.game = game; }
  update(dt) {
    const G = this.game.state;
    updateFx(dt);
    G.shake = Math.max(0, G.shake - dt * 1.4);
  }
}
