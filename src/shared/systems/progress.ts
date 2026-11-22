/**
 * ProgressSystem — 플레이어별 진행 기록(PlayerProgress)을 맡아 두고 저장한다.
 */
import { PlayerProgress, type ProgressSnapshot } from '../progress/playerProgress';
import type { Sim } from '../sim';

export class ProgressSystem {
  private readonly map = new Map<number, PlayerProgress>();

  constructor(private readonly sim: Sim) {}

  of(playerId: number): PlayerProgress {
    let p = this.map.get(playerId);
    if (!p) {
      p = new PlayerProgress(playerId);
      this.map.set(playerId, p);
    }
    return p;
  }

  /** 항해일지에 한 줄 남긴다 */
  log(playerId: number, text: string): void {
    this.of(playerId).addLog(this.sim.time, text);
  }

  snapshot(): ProgressSnapshot[] {
    return [...this.map.values()].map((p) => p.snapshot());
  }

  restore(list: ProgressSnapshot[] | undefined): void {
    this.map.clear();
    for (const s of list ?? []) this.map.set(s.player, PlayerProgress.from(s));
  }
}
