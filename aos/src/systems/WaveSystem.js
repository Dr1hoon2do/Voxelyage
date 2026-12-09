import { BLUE, RED } from '../util/constants.js';
import { Minion } from '../units/Minion.js';

/* 웨이브 스폰: 28초마다 양 팀 웨이브를 대기열(G.queue)에 넣고, 시각이 된 대기열 항목을 미니언으로 생성한다. */
export class WaveSystem {
  constructor(game) { this.game = game; }
  spawnWave(team) {
    const G = this.game.state;
    const comp = ['melee', 'melee', 'melee', 'ranged', 'ranged', 'ranged']; if (G.waveN % 3 === 2) comp.push('siege');
    if (G.inhib && G.inhib[1 - team] && G.inhib[1 - team].dead) comp.push('super');   // 적 억제기가 파괴된 동안 슈퍼 미니언 합류   // 롤: 근접3+원거리3, 3웨이브마다 대포
    comp.forEach((k, i) => G.queue.push({ t: G.t + i * 0.8, team, kind: k }));
  }
  update(dt) {
    const G = this.game.state; if (G.arena) return;   // 아레나: 웨이브/미니언 없음
    G.waveT -= dt;
    if (G.waveT <= 0 && !G.over) { G.waveT = 28; this.spawnWave(BLUE); this.spawnWave(RED); G.waveN++; }
    for (let i = G.queue.length - 1; i >= 0; i--) { const q = G.queue[i]; if (G.t >= q.t) { new Minion(this.game, q.team, q.kind); G.queue.splice(i, 1); } }
  }
}
