/**
 * RegrowthSystem — 풀이 다시 자란다.
 * 플레이어 둘레(radius m)의 풀밭(잔디 블록, 위가 트인 칸)을 틱마다 몇 군데씩 골라, 확률로 키 큰 풀을 심는다.
 * 이미 한 칸 자란 풀은 가끔 한 칸 더 자란다 (최대 두 칸).
 * 비 오는 날은 더 잘 자란다. 둘레에 풀이 이미 빽빽하면(crowd) 더 늘지 않아서 월드 생성 때 밀도를 넘지 않는다.
 * 쐐기풀은 풀밭이 아니라 월드 생성 때만 생긴다 (다시 자라지 않는다).
 */
import { CONFIG } from '../core/config';
import { hash2 } from '../core/noise';
import { Block } from '../world/blocks';
import type { Sim } from '../sim';

export class RegrowthSystem {
  private seq = 0;
  private acc = 0;

  constructor(private readonly sim: Sim) {}

  update(dt: number): void {
    const K = CONFIG.regrow;
    this.acc += dt * K.samplesPerSec;
    const n = Math.floor(this.acc);
    if (n < 1) return;
    this.acc -= n;
    const sim = this.sim;
    const rain = 1 + (K.rainMul - 1) * Math.min(1, sim.weather.at().rain * 1.5);
    for (const p of sim.players) {
      if (p.dead) continue;
      for (let i = 0; i < n; i++) this.sample(p.x, p.y, p.z, rain);
    }
  }

  /** 플레이어 둘레의 한 칸을 골라 풀을 심어 본다. 심었으면 true */
  private sample(px: number, py: number, pz: number, mul: number): boolean {
    const K = CONFIG.regrow;
    const sim = this.sim, w = sim.world;
    const k = this.seq++;
    const a = hash2(k, 1, sim.seed + 501) * Math.PI * 2;
    const d = Math.sqrt(hash2(k, 2, sim.seed + 501)) * K.radius;
    const x = Math.floor(px + Math.cos(a) * d), z = Math.floor(pz + Math.sin(a) * d);
    if (hash2(k, 3, sim.seed + 501) > K.chance * mul) return false;
    // 표면 찾기: 플레이어 높이 둘레에서 아래로 훑는다 (이미 만들어진 청크만 본다)
    for (let y = Math.floor(py) + K.scanUp; y >= Math.floor(py) - K.scanDown; y--) {
      if (!w.hasChunkAt(x, y, z)) return false;
      const id = w.getBlock(x, y, z);
      if (id === Block.Air || id === Block.Water) continue;
      // 이미 풀이 한 칸 자라 있으면 가끔 한 칸 더 자란다 (최대 두 칸)
      if (id === Block.TallGrass) {
        if (!w.hasChunkAt(x, y + 2, z) || w.getBlock(x, y - 1, z) !== Block.Grass || w.getBlock(x, y + 1, z) !== Block.Air || w.getBlock(x, y + 2, z) !== Block.Air) return false;
        return hash2(k, 4, sim.seed + 501) < K.tallChance && w.setBlock(x, y + 1, z, Block.TallGrass);
      }
      if (id !== Block.Grass) return false; // 풀밭만
      if (!w.hasChunkAt(x, y + 2, z) || w.getBlock(x, y + 1, z) !== Block.Air || w.getBlock(x, y + 2, z) !== Block.Air) return false;
      // 둘레가 이미 빽빽하면 더 심지 않는다
      let crowd = 0;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (w.getBlock(x + dx, y + 1, z + dz) === Block.TallGrass) crowd++;
      if (crowd >= K.crowd) return false;
      return w.setBlock(x, y + 1, z, Block.TallGrass);
    }
    return false;
  }
}
