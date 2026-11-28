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

/** 항구: 섬 해안 가까이에 서는 상인의 자리 (결정적) */
export interface HarborSite {
  key: string;
  /** 서 있는 발 위치 */
  x: number;
  y: number;
  z: number;
  /** 바다 쪽을 보는 방향 (플레이어 yaw 규칙: 전방 = (−sin, −cos)) */
  yaw: number;
  /** 바다 쪽 단위 벡터 */
  fx: number;
  fz: number;
}

export interface IslandData {
  harbor?: HarborSite | null;
  /** 항구를 낼 방향(rad, +x → +z)을 고정한다. 없으면 섬마다 무작위 */
  harborAngle?: number;
  R: number;
  H: number;
  salt: number;
  a1: number;
  a2: number;
  reach2: number;
}

/** 섬(대륙)의 항구 자리. 해안선까지 걸어 나가 바다 앞 4칸에 둔다. 없으면 null (결과는 인스턴스에 기억한다) */
export function harborSiteOf(seed: number, inst: StructureInstance, heightAt: (x: number, z: number) => number): HarborSite | null {
  const d = inst.data as IslandData;
  if (d.harbor !== undefined) return d.harbor;
  const ang = d.harborAngle ?? hash2(d.salt, 17, seed) * Math.PI * 2;
  const fx = Math.cos(ang), fz = Math.sin(ang);
  let site: HarborSite | null = null;
  for (let r = d.R * 0.2; r < d.R * 1.45; r += 1) {
    if (heightAt(Math.round(inst.x + fx * r), Math.round(inst.z + fz * r)) >= SEA_LEVEL + 2) continue;
    const rr = Math.max(0, r - 5);
    const x = Math.round(inst.x + fx * rr), z = Math.round(inst.z + fz * rr);
    const h = heightAt(x, z);
    if (h >= SEA_LEVEL + 1) site = { key: `harbor:${inst.x},${inst.z}`, x: x + 0.5, y: h + 1, z: z + 0.5, yaw: Math.atan2(-fx, -fz), fx, fz };
    break;
  }
  d.harbor = site;
  return site;
}

/** 항구 가판: 네 귀퉁이 통나무 기둥과 판자 지붕, 바다 쪽 계산대, 천장의 등불 */
export function buildStall(s: HarborSite, w: BlockWriter, heightAt: (x: number, z: number) => number): void {
  const bx = Math.floor(s.x), bz = Math.floor(s.z), y = s.y;
  // 가판 안(3×3)과 머리 위 공간을 먼저 비운다 (나무 잎 등)
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (let yy = y; yy <= y + 3; yy++) w.set(bx + dx, yy, bz + dz, Block.Air);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const gx = bx + dx, gz = bz + dz;
    for (let yy = Math.min(y, heightAt(gx, gz) + 1); yy <= y + 2; yy++) w.set(gx, yy, gz, Block.Log);
  }
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) w.set(bx + dx, y + 3, bz + dz, Block.Planks);
  // 계산대: 바다 쪽 가운데 한 칸 (한 축으로 고른다). 등불은 그 반대쪽(뭍 쪽) 처마 밑에 달아 상인의 얼굴을 가리지 않게 한다
  const alongX = Math.abs(s.fx) > Math.abs(s.fz);
  const sx = alongX ? Math.sign(s.fx) : 0, sz = alongX ? 0 : Math.sign(s.fz);
  w.set(bx + sx, y, bz + sz, Block.Planks);
  w.set(bx - sx, y + 2, bz - sz, Block.Lamp);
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
      const inst = this.make(0, 0, o.radius, o.height, 1234, 0.7, 2.1);
      (inst.data as IslandData).harborAngle = -Math.PI / 2; // 시작 항구는 북쪽 해안 (시작 배가 뜨는 쪽)
      return inst;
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

  /** 이 섬의 항구 자리. 해안선까지 걸어 나가 바다 앞 4칸에 둔다. 없으면 null */
  harborSite(inst: StructureInstance, heightAt: (x: number, z: number) => number): HarborSite | null {
    return harborSiteOf(this.seed, inst, heightAt);
  }

  build(inst: StructureInstance, w: BlockWriter, heightAt: (x: number, z: number) => number): void {
    const d = inst.data as IslandData;
    const harbor = this.harborSite(inst, heightAt);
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
    if (harbor) buildStall(harbor, w, heightAt); // 나무보다 나중에 놓아 가판이 우선한다
  }
}
