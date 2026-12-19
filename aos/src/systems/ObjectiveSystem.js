/* 목표물 시스템: 정글 캠프 부활(모두 죽은 캠프가 respawnAt 이 되면 전원 부활) + 억제기 부활(INHIB_RESPAWN 초 뒤). 억제기가 살아나도 쌍둥이/넥서스 보호는 다시 걸리지 않는다(fallen 플래그) */
export class ObjectiveSystem {
  constructor(game) { this.game = game; }
  update() {
    const G = this.game.state;
    for (const c of G.camps || []) {
      if (c.alive) continue;
      if (G.t >= c.respawnAt) { c.alive = true; for (const m of c.members) m.revive(); }
    }
    for (const t of G.inhibs || []) for (const ih of t) if (ih && ih.dead && G.t >= ih.respawnAt) ih.revive();
  }
}
