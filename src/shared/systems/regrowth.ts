/**
 * RegrowthSystem — 풀이 다시 자라고, 흙이 풀밭으로 번지고, 묘목이 나무가 된다.
 * 흙은 2칸 안에 풀밭이 있고 위가 트여 있으면 가끔 풀밭이 된다 (마인크래프트의 풀 번짐처럼).
 * 플레이어 둘레(radius m)의 풀밭(잔디 블록, 위가 트인 칸)을 틱마다 몇 군데씩 골라, 확률로 키 큰 풀을 심는다.
 * 이미 한 칸 자란 풀은 가끔 한 칸 더 자란다 (최대 두 칸).
 * 비 오는 날은 더 잘 자란다. 둘레에 풀이 이미 빽빽하면(crowd) 더 늘지 않아서 월드 생성 때 밀도를 넘지 않는다.
 * 쐐기풀은 풀밭이 아니라 월드 생성 때만 생긴다 (다시 자라지 않는다).
 */
import { CONFIG } from '../core/config';
import { hash2 } from '../core/noise';
import { Block, isSaplingBlock, saplingGround } from '../world/blocks';
import { oak, palm, pine } from '../world/trees';
import type { Sim } from '../sim';

export class RegrowthSystem {
  private seq = 0;
  private acc = 0;
  private nearAcc = 0;

  constructor(private readonly sim: Sim) {}

  update(dt: number): void {
    const K = CONFIG.regrow;
    this.acc += dt * K.samplesPerSec;
    this.nearAcc += dt * K.nearSamplesPerSec;
    const n = Math.floor(this.acc), m = Math.floor(this.nearAcc);
    if (n < 1 && m < 1) return;
    this.acc -= n;
    this.nearAcc -= m;
    const sim = this.sim;
    const rain = 1 + (K.rainMul - 1) * Math.min(1, sim.weather.at().rain * 1.5);
    for (const p of sim.players) {
      if (p.dead) continue;
      for (let i = 0; i < n; i++) this.sample(p.x, p.y, p.z, rain);
      for (let i = 0; i < m; i++) this.sampleNear(p.x, p.y, p.z, rain);
    }
  }

  /** 가까운 한 칸을 골라 묘목이면 나무로 키우고, 노출된 흙이면 둘레 풀밭에서 번지게 한다 */
  private sampleNear(px: number, py: number, pz: number, mul: number): void {
    const K = CONFIG.regrow;
    const sim = this.sim, w = sim.world;
    const k = this.seq++;
    const a = hash2(k, 11, sim.seed + 501) * Math.PI * 2;
    const d = Math.sqrt(hash2(k, 12, sim.seed + 501)) * K.nearRadius;
    const x = Math.floor(px + Math.cos(a) * d), z = Math.floor(pz + Math.sin(a) * d);
    for (let y = Math.floor(py) + K.scanUp; y >= Math.floor(py) - K.scanDown; y--) {
      if (!w.hasChunkAt(x, y, z)) return;
      const id = w.getBlock(x, y, z);
      if (id === Block.Air || id === Block.TallGrass) continue;
      if (isSaplingBlock(id)) {
        if (hash2(k, 13, sim.seed + 501) < K.saplingChance * mul) this.grow(x, y, z, id);
      } else if (id === Block.Dirt) {
        if (hash2(k, 14, sim.seed + 501) < K.spreadChance * mul && this.grassNear(x, y, z)) w.setBlock(x, y, z, Block.Grass);
      }
      return;
    }
  }

  /** 위가 트인 칸에 둘레 spreadReach 칸 안(위아래 한 칸 포함)의 풀밭이 닿는가 */
  private grassNear(x: number, y: number, z: number): boolean {
    const w = this.sim.world, r = CONFIG.regrow.spreadReach;
    const above = w.getBlock(x, y + 1, z);
    if (above !== Block.Air && above !== Block.TallGrass) return false;
    for (let dy = -1; dy <= 1; dy++)
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) if (w.getBlock(x + dx, y + dy, z + dz) === Block.Grass) return true;
    return false;
  }

  /** 묘목 칸(x,y,z)을 그 나무로 바꾼다. 줄기가 설 자리가 막혀 있거나 땅이 맞지 않으면 그대로 둔다 */
  private grow(x: number, y: number, z: number, sapling: number): void {
    const w = this.sim.world;
    if (!saplingGround(sapling, w.getBlock(x, y - 1, z))) return;
    const writes: [number, number, number, number][] = [];
    const rnd = (j: number) => hash2(x * 7919 + z, j, this.sim.seed + 733);
    const tree = sapling === Block.PalmSapling ? palm : sapling === Block.PineSapling ? pine : oak;
    let blocked = false;
    tree({
      get: (xx, yy, zz) => w.getBlock(xx, yy, zz),
      set: (xx, yy, zz, id) => {
        // 줄기(통나무)가 앉을 칸은 비어 있어야 한다. 잎은 비어 있는 칸에만 얹힌다
        if (xx === x && zz === z && w.getBlock(xx, yy, zz) !== Block.Air && yy !== y) blocked = true;
        writes.push([xx, yy, zz, id]);
      },
    }, x, z, y - 1, rnd);
    if (blocked) return;
    if (writes.some(([xx, yy, zz]) => !w.hasChunkAt(xx, yy, zz))) return;
    for (const [xx, yy, zz, id] of writes) w.setBlock(xx, yy, zz, id);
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
