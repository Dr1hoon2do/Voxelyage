/**
 * StationSystem — 제작대(화덕 등) 근처인지 판단한다.
 * 월드와 배 위의 블록을 모두 본다. 'hand' 는 어디서든 가능하다.
 */
import { Block } from '../world/blocks';
import type { Station } from '../gameplay/recipes';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

/** 제작대 종류 → 그 블록 */
const BLOCK_OF: Partial<Record<Station, number>> = { stove: Block.Stove, forge: Block.Forge };
const REACH = 3.2;

export class StationSystem {
  constructor(private readonly sim: Sim) {}

  /** 이 제작대를 쓸 수 있나 */
  near(p: PlayerState, station: Station): boolean {
    if (station === 'hand') return true;
    const id = BLOCK_OF[station];
    if (id === undefined) return false;
    const r = Math.ceil(REACH);
    const cx = Math.floor(p.x), cy = Math.floor(p.y + 0.9), cz = Math.floor(p.z);
    const world = this.sim.world;
    for (let y = cy - r; y <= cy + r; y++)
      for (let z = cz - r; z <= cz + r; z++)
        for (let x = cx - r; x <= cx + r; x++) {
          if (world.getBlock(x, y, z) !== id) continue;
          if (Math.hypot(x + 0.5 - p.x, y + 0.5 - (p.y + 0.9), z + 0.5 - p.z) <= REACH) return true;
        }
    for (const s of this.sim.ships) {
      if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) > s.radius + REACH + 1) continue;
      const l = s.worldToLocal(p.x, p.y + 0.9, p.z, { x: 0, y: 0, z: 0 });
      for (let y = Math.floor(l.y) - r; y <= Math.floor(l.y) + r; y++)
        for (let z = Math.floor(l.z) - r; z <= Math.floor(l.z) + r; z++)
          for (let x = Math.floor(l.x) - r; x <= Math.floor(l.x) + r; x++) {
            if (s.body.getBlock(x, y, z) !== id) continue;
            if (Math.hypot(x + 0.5 - l.x, y + 0.5 - l.y, z + 0.5 - l.z) <= REACH) return true;
          }
    }
    return false;
  }

  /** 지금 쓸 수 있는 제작대 목록 (손 제외) */
  available(p: PlayerState): Station[] {
    return (Object.keys(BLOCK_OF) as Station[]).filter((s) => this.near(p, s));
  }
}
