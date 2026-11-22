/**
 * TreasureSystem — 보물 지도: 읽으면 먼 섬의 어딘가에 보물이 묻힌 곳이 지도에 표시되고, 그 자리를 파면 보물이 나온다.
 * 보물 자리는 섬 위치(항구 표식)에서 결정적으로 정해진다.
 */
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { Item } from '../gameplay/content/itemIds';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';
import { harborName } from '../world/harborNames';

export class TreasureSystem {
  private seq = 0;

  constructor(private readonly sim: Sim) {}

  /** 손에 든 보물 지도를 읽는다: 지도를 하나 쓰고 보물 자리를 알려 준다 */
  readMap(p: PlayerState): { ok: boolean; text: string } {
    const inv = this.sim.inventoryOf(p);
    if (!inv.has(Item.TreasureMap)) return { ok: false, text: '보물 지도가 없다' };
    const pr = this.sim.progress.of(p.id);
    if (pr.treasure) return { ok: false, text: `이미 표시된 보물이 있다: ${pr.treasure.hint}` };
    const sites = this.sim.gen.harborSites(p.x - 1600, p.z - 1600, p.x + 1600, p.z + 1600).filter((h) => Math.hypot(h.x - p.x, h.z - p.z) > 300);
    if (!sites.length) return { ok: false, text: '지도에 적힌 곳이 너무 멀어 알아볼 수 없다' };
    for (let k = 0; k < 10; k++) {
      const n = this.seq++;
      const h = sites[Math.floor(hash2(n, p.id, this.sim.seed + 1) * sites.length)];
      const m = /(-?\d+),(-?\d+)/.exec(h.key);
      if (!m) continue;
      const cx = Number(m[1]), cz = Number(m[2]); // 섬 중심
      const a = hash2(n, 2, this.sim.seed + 1) * Math.PI * 2;
      const r = 22 + hash2(n, 3, this.sim.seed + 1) * 28;
      const x = Math.round(cx + Math.cos(a) * r), z = Math.round(cz + Math.sin(a) * r);
      if (this.sim.gen.surfaceAt(x, z) < SEA_LEVEL + 3) continue; // 물가가 아닌 뭍
      inv.remove(Item.TreasureMap, 1);
      pr.treasure = { x, z, hint: `${harborName(h.key)} 건너편 섬` };
      this.sim.progress.log(p.id, `보물 지도를 읽었다: ${pr.treasure.hint} (x ${x}, z ${z})`);
      return { ok: true, text: `보물이 ${pr.treasure.hint}에 묻혀 있다! 지도에 표시했다 (X)` };
    }
    return { ok: false, text: '지도가 너무 낡아 알아볼 수 없다' };
  }

  /** 땅을 팠을 때: 보물 자리 가까이면 보물을 찾는다 */
  onDig(p: PlayerState, x: number, y: number, z: number): void {
    const t = this.sim.progress.of(p.id).treasure;
    if (!t || Math.hypot(x + 0.5 - t.x, z + 0.5 - t.z) > 3.2) return;
    this.sim.progress.of(p.id).treasure = null;
    const n = this.seq++;
    this.sim.spawnDrop(Item.Coin, 220 + Math.floor(hash2(n, 9, this.sim.seed) * 260), x + 0.5, y + 1, z + 0.5, 0.4, 2.4, 0.2);
    this.sim.spawnDrop(Item.Cannonball, 3, x + 0.5, y + 1, z + 0.5, -0.4, 2.2, 0.3);
    this.sim.spawnDrop(Item.Lamp, 2, x + 0.5, y + 1, z + 0.5, 0.1, 2.0, -0.4);
    this.sim.progress.log(p.id, '보물을 찾았다!');
    this.sim.events.push(p.id, '보물을 찾았다!', 'good');
  }
}
