/**
 * 구조물: 섬 (island)
 * 해저에서 솟아오른 섬. 해안선은 로브(lobe)와 노이즈로 울퉁불퉁하고, 안쪽은 언덕, 위에는 나무가 선다.
 * 월드 중심 (0,0) 지역의 섬은 위치와 크기가 고정된 시작 섬이다.
 */
import { Block } from '../blocks';
import { CONFIG } from '../../core/config';
import { SEA_LEVEL } from '../../core/constants';
import { fbm2, hash2, smoothstep } from '../../core/noise';
import { StructureType, type BlockWriter, type StructureInstance } from '../structures';

interface IslandData {
  R: number;
  H: number;
  salt: number;
  a1: number;
  a2: number;
  reach2: number;
}

export class IslandType extends StructureType {
  private seed = 0;

  constructor() {
    super('island');
    this.salt = 1;
    this.usesSurface = true;
    this.usesBuild = true;
  }

  configure(seed: number): void {
    const c = CONFIG.world.island;
    this.seed = seed;
    this.spacing = c.spacing;
    this.margin = c.margin;
    this.chance = c.chance;
    this.maxHalf = Math.max(c.radius[1], c.origin.radius) * 1.5;
  }

  plan(rx: number, rz: number, rand: (i: number) => number): StructureInstance | null {
    if (rx === 0 && rz === 0) {
      const o = CONFIG.world.island.origin;
      return this.make(0, 0, o.radius, o.height, 1234, 0.7, 2.1);
    }
    return super.plan(rx, rz, rand);
  }

  create(x: number, z: number, rand: (i: number) => number): StructureInstance {
    const c = CONFIG.world.island;
    const R = c.radius[0] + (c.radius[1] - c.radius[0]) * rand(3);
    const H = c.height[0] + (c.height[1] - c.height[0]) * rand(4);
    return this.make(x, z, R, H, Math.floor(rand(5) * 1e6), rand(6) * 6.28, rand(7) * 6.28);
  }

  private make(x: number, z: number, R: number, H: number, salt: number, a1: number, a2: number): StructureInstance {
    const reach = R * 1.45;
    const data: IslandData = { R, H, salt, a1, a2, reach2: reach * reach };
    return this.instance(x, z, reach, data);
  }

  surface(inst: StructureInstance, x: number, z: number, h: number): number {
    const d = inst.data as IslandData;
    const dx = x - inst.x;
    const dz = z - inst.z;
    const r2 = dx * dx + dz * dz;
    if (r2 >= d.reach2) return h;
    const ang = Math.atan2(dz, dx);
    const lobe = 1 + 0.2 * Math.sin(3 * ang + d.a1) + 0.1 * Math.sin(5 * ang + d.a2);
    const wob = 0.9 + 0.2 * fbm2(x * 0.05, z * 0.05, this.seed + 3 + (d.salt % 97), 2);
    const dist = Math.sqrt(r2) / (d.R * lobe * wob);
    if (dist >= 1) return h;
    const t = 1 - dist; // 0 = 해안선 바깥 경계, 1 = 중심
    const w = smoothstep(0, 0.4, t); // 해저에서 섬으로 솟는 정도
    const hill = smoothstep(0.3, 1, t);
    const detail = fbm2(x * 0.06, z * 0.06, this.seed + 9, 3);
    const top = SEA_LEVEL + 2 + d.H * Math.pow(hill, 1.3) * (0.55 + 0.9 * detail);
    return h + (top - h) * w;
  }

  build(inst: StructureInstance, w: BlockWriter, heightAt: (x: number, z: number) => number): void {
    const d = inst.data as IslandData;
    const c = CONFIG.world.island;
    const S = c.treeSpacing;
    const gx0 = Math.floor((w.x0 - 3 - inst.x) / S), gx1 = Math.floor((w.x0 + 18 - inst.x) / S);
    const gz0 = Math.floor((w.z0 - 3 - inst.z) / S), gz1 = Math.floor((w.z0 + 18 - inst.z) / S);
    const s = this.seed + d.salt;
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        if (hash2(gx, gz, s) > c.treeChance) continue;
        const tx = inst.x + gx * S + Math.floor(hash2(gx + 999, gz, s) * S);
        const tz = inst.z + gz * S + Math.floor(hash2(gx, gz + 999, s) * S);
        const h = heightAt(tx, tz);
        if (h < SEA_LEVEL + 3 || h > SEA_LEVEL + 16) continue;
        const th = 4 + Math.floor(hash2(tx, tz, s + 5) * 3);
        const top = h + th;
        for (let k = 1; k <= th; k++) w.set(tx, h + k, tz, Block.Log);
        for (let dy = -1; dy <= 2; dy++)
          for (let dz = -2; dz <= 2; dz++)
            for (let dx = -2; dx <= 2; dx++) {
              const r = dx * dx + dz * dz + (dy === 2 ? 3 : dy * dy);
              if (r > 5) continue;
              const x = tx + dx, y = top + dy, z = tz + dz;
              if (dx === 0 && dz === 0 && dy <= 0) continue; // 줄기
              if (w.get(x, y, z) === Block.Air) w.set(x, y, z, Block.Leaves);
            }
      }
    }
  }
}
