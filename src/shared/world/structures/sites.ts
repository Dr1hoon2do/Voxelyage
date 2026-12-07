/**
 * 땅 위의 자리들 (월드 생성 v4): 보스 둥지, 마을, 던전.
 * 셋 다 대륙이 정한 지형 위에 시드로 결정되는 자리에 서고, 결정적이라 서버와 접속자가 같은 결과를 본다.
 *   lair     바이옴 조각마다 하나. 돌기둥으로 둘러싼 둥지에 그 바이옴의 보스가 산다
 *   village  마을: 평평하게 고른 땅에 길드 회관, 대장간, 상점, 집이 있다. NPC 가 서 있다
 *   dungeon  던전: 허물어진 돌 요새. 안에 몬스터와 보물 상자가 있다
 * 자리의 정보(SiteInfo)는 시뮬레이션이 읽는다 (보스를 세우고, 마을 사람을 세우고, 던전 몬스터를 채운다).
 */
import { Block } from '../blocks';
import { SEA_LEVEL } from '../../core/constants';
import { hash2, smoothstep } from '../../core/noise';
import { BIOME_CELL, biomeCellAt, biomeSite, landBiomeAt, type LandBiomeId } from '../landBiomes';
import { StructureType, type BlockWriter, type StructureInstance } from '../structures';

export type SiteKind = 'lair' | 'village' | 'dungeon';

export interface NpcSpot {
  kind: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface SiteInfo {
  key: string;
  kind: SiteKind;
  /** 중심: 지면 위에 서는 발 높이 (y) */
  x: number;
  y: number;
  z: number;
  biome: LandBiomeId;
  /** 마을: 서 있는 사람들 */
  npcs: NpcSpot[];
}

/** 지형 높이를 묻는 함수 (대륙만 반영한, 마을이 땅을 고르기 전의 높이) */
export type GroundFn = (x: number, z: number) => number;

interface SiteData {
  kind: SiteKind;
  /** 지면 높이 (칸) */
  gh: number;
  biome: LandBiomeId;
  npcs: NpcSpot[];
}

const SEA_MIN = SEA_LEVEL + 3;

/** 중심 (x,z) 둘레가 얼마나 울퉁불퉁한가 (높이 최댓값 - 최솟값). 물가면 큰 값 */
function roughness(g: GroundFn, x: number, z: number, r: number): number {
  let lo = Infinity, hi = -Infinity;
  for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]] as const) {
    const h = g(x + dx, z + dz);
    if (h < SEA_MIN) return 99;
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return hi - lo;
}

abstract class SiteType extends StructureType {
  protected seed = 0;
  protected ground: GroundFn = () => 0;

  constructor(readonly kind: SiteKind) {
    super(kind);
    this.usesBuild = true;
  }

  configure(seed: number): void {
    this.seed = seed;
  }

  setGround(g: GroundFn): void {
    this.ground = g;
  }

  /** 후보 자리들 중 가장 평평한 곳 (너무 울퉁불퉁하면 null) */
  protected flattest(cands: [number, number][], r: number, maxRough: number, hMax = SEA_LEVEL + 22): { x: number; z: number; gh: number } | null {
    let best: { x: number; z: number; gh: number } | null = null;
    let bs = Infinity;
    for (const [x, z] of cands) {
      const s = roughness(this.ground, x, z, r);
      const gh = this.ground(x, z);
      if (s <= maxRough && gh <= hMax && s < bs) {
        bs = s;
        best = { x, z, gh };
      }
    }
    return best;
  }

  info(inst: StructureInstance): SiteInfo {
    const d = inst.data as SiteData;
    return { key: `${this.kind}:${inst.x},${inst.z}`, kind: this.kind, x: inst.x + 0.5, y: d.gh + 1, z: inst.z + 0.5, biome: d.biome, npcs: d.npcs };
  }
}

/* ---------------- 보스 둥지 ---------------- */
export class LairType extends SiteType {
  constructor() {
    super('lair');
    this.spacing = BIOME_CELL;
    this.margin = 0;
    this.maxHalf = 40;
  }

  plan(rx: number, rz: number): StructureInstance | null {
    if (rx === 0 && rz === 0) return null; // 시작 둘레에는 보스가 없다
    const s = biomeSite(this.seed, rx, rz);
    const cands: [number, number][] = [];
    for (let r = 0; r <= 240; r += 40)
      for (let k = 0; k < (r === 0 ? 1 : 8); k++) {
        const a = (k / 8) * Math.PI * 2 + r * 0.01;
        const x = Math.round(s.x + Math.cos(a) * r), z = Math.round(s.z + Math.sin(a) * r);
        const c = biomeCellAt(this.seed, x, z);
        if (c.cx === rx && c.cz === rz) cands.push([x, z]);
      }
    const b = this.flattest(cands, 8, 5, SEA_LEVEL + 26);
    if (!b) return null;
    return this.instance(b.x, b.z, 20, { kind: 'lair', gh: b.gh, biome: landBiomeAt(this.seed, b.x, b.z), npcs: [] } satisfies SiteData);
  }

  create(): StructureInstance | null {
    return null;
  }

  /** 둥지: 둘레에 돌기둥 8개, 한가운데 흑요석 제단 */
  build(inst: StructureInstance, w: BlockWriter, heightAt: GroundFn): void {
    const d = inst.data as SiteData;
    const pillar = d.biome === 'volcano' ? Block.Obsidian : d.biome === 'north' ? Block.Stone : Block.Stone;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const x = Math.round(inst.x + Math.cos(a) * 11), z = Math.round(inst.z + Math.sin(a) * 11);
      const h = heightAt(x, z);
      for (let y = h + 1; y <= h + 5; y++) w.set(x, y, z, pillar);
      w.set(x, h + 6, z, Block.Lamp);
    }
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) w.set(inst.x + dx, d.gh, inst.z + dz, Block.Obsidian);
  }
}

/* ---------------- 마을 ---------------- */
/** 마을 한 변 반폭: 지면을 평평하게 고르는 범위와 (그 바깥의) 서서히 섞이는 범위 */
const FLAT = 27;
const BLEND = 12;

/** 상자 모양 건물: 바닥 (x0..x1, z0..z1) 에 판자 바닥, 둘레 벽, 모서리 기둥, 출입구, 지붕, 천장 등불. door: 'n'|'s'|'e'|'w' */
function building(w: BlockWriter, gh: number, x0: number, z0: number, x1: number, z1: number, height: number, door: 'n' | 's' | 'e' | 'w', wall: number, roof: number): void {
  const cx = Math.floor((x0 + x1) / 2), cz = Math.floor((z0 + z1) / 2);
  for (let z = z0; z <= z1; z++)
    for (let x = x0; x <= x1; x++) {
      const edge = x === x0 || x === x1 || z === z0 || z === z1;
      const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
      w.set(x, gh, z, Block.Planks);
      for (let y = gh + 1; y <= gh + height; y++) {
        let id: number = Block.Air;
        if (edge) {
          id = corner ? Block.OakLog : wall;
          const doorway = (door === 'n' && z === z0 && x === cx) || (door === 's' && z === z1 && x === cx) || (door === 'w' && x === x0 && z === cz) || (door === 'e' && x === x1 && z === cz);
          if (doorway && y <= gh + 2) id = Block.Air;
          else if (!corner && y === gh + 2 && (x + z) % 3 === 0 && height >= 3) id = Block.Air; // 창
        }
        w.set(x, y, z, id);
      }
      w.set(x, gh + height + 1, z, roof);
    }
  w.set(cx, gh + height, cz, Block.Lamp); // 천장 등불
}

export class VillageType extends SiteType {
  private start: { x: number; z: number } | null = null;

  constructor() {
    super('village');
    this.spacing = 900;
    this.margin = 150;
    this.chance = 0.8;
    this.maxHalf = FLAT + BLEND + 4;
    this.usesSurface = true;
  }

  /** 새 게임이 시작하는 자리: 그 가까이에 마을이 하나 있다 */
  setStart(s: { x: number; z: number }): void {
    this.start = s;
  }

  plan(rx: number, rz: number, rand: (i: number) => number): StructureInstance | null {
    const cands: [number, number][] = [];
    if (rx === 0 && rz === 0 && this.start) {
      for (let k = 0; k < 96; k++) {
        const a = (k / 96) * Math.PI * 2, r = 50 + (k % 8) * 10;
        cands.push([Math.round(this.start.x + Math.cos(a) * r), Math.round(this.start.z + Math.sin(a) * r)]);
      }
    } else {
      if (rand(0) >= this.chance) return null;
      const S = this.spacing, span = S - 2 * this.margin, base = -S / 2 + this.margin;
      for (let k = 0; k < 10; k++) cands.push([Math.floor(rx * S + base + rand(10 + k) * span), Math.floor(rz * S + base + rand(30 + k) * span)]);
    }
    const start = rx === 0 && rz === 0 && !!this.start; // 시작 마을은 어디든 지어야 하니 울퉁불퉁함을 더 받아 준다
    const b = this.flattest(cands, FLAT - 4, start ? 40 : 9, SEA_LEVEL + (start ? 34 : 24));
    if (!b) return null;
    return this.instance(b.x, b.z, FLAT + BLEND, { kind: 'village', gh: b.gh, biome: landBiomeAt(this.seed, b.x, b.z), npcs: this.npcsAt(b.x, b.z, b.gh) } satisfies SiteData);
  }

  create(): StructureInstance | null {
    return null;
  }

  /** 마을에 서 있는 사람들 (건물 배치와 맞춘 자리) */
  private npcsAt(cx: number, cz: number, gh: number): NpcSpot[] {
    const y = gh + 1;
    return [
      { kind: 'guildmaster', x: cx + 0.5, y, z: cz - 11 + 0.5, yaw: 0 },
      { kind: 'blacksmith', x: cx - 14 + 0.5, y, z: cz + 2 + 0.5, yaw: Math.PI / 2 },
      { kind: 'shopkeeper', x: cx + 14 + 0.5, y, z: cz + 2 + 0.5, yaw: -Math.PI / 2 },
      { kind: 'villager', x: cx - 10 + 0.5, y, z: cz + 14 + 0.5, yaw: 0 },
      { kind: 'villager', x: cx + 10 + 0.5, y, z: cz + 14 + 0.5, yaw: 0 },
      { kind: 'villager', x: cx - 4 + 0.5, y, z: cz + 6 + 0.5, yaw: 0 },
      { kind: 'villager', x: cx + 5 + 0.5, y, z: cz + 8 + 0.5, yaw: 0 },
    ];
  }

  /** 땅을 평평하게 고른다 (가장자리는 서서히 원래 땅으로) */
  surface(inst: StructureInstance, x: number, z: number, h: number): number {
    const d = inst.data as SiteData;
    const dist = Math.max(Math.abs(x - inst.x), Math.abs(z - inst.z));
    if (dist >= FLAT + BLEND) return h;
    const t = 1 - smoothstep(FLAT, FLAT + BLEND, dist);
    return h + (d.gh - h) * t;
  }

  build(inst: StructureInstance, w: BlockWriter): void {
    const d = inst.data as SiteData;
    const cx = inst.x, cz = inst.z, gh = d.gh;
    const wall = d.biome === 'north' ? Block.PinePlanks : d.biome === 'tropic' ? Block.BambooPlanks : Block.OakPlanks;
    const roof = d.biome === 'north' ? Block.PinePlanks : Block.Planks;
    // 나무와 풀을 치우고 광장을 깐다
    for (let z = cz - FLAT + 2; z <= cz + FLAT - 2; z++)
      for (let x = cx - FLAT + 2; x <= cx + FLAT - 2; x++) {
        for (let y = gh + 1; y <= gh + 12; y++) {
          const b = w.get(x, y, z);
          if (b > 0 && b !== Block.Water) w.set(x, y, z, Block.Air);
        }
        if (Math.abs(x - cx) <= 10 && Math.abs(z - cz) <= 10 && w.get(x, gh, z) > 0) w.set(x, gh, z, Block.Gravel);
      }
    building(w, gh, cx - 5, cz - 15, cx + 5, cz - 7, 4, 's', wall, roof); // 길드 회관
    for (let x = cx - 3; x <= cx + 3; x++) w.set(x, gh + 1, cz - 9, Block.OakPlanks); // 안쪽 카운터
    building(w, gh, cx - 17, cz - 1, cx - 11, cz + 5, 3, 'e', wall, roof); // 대장간
    w.set(cx - 16, gh + 1, cz + 1, Block.Forge);
    building(w, gh, cx + 11, cz - 1, cx + 17, cz + 5, 3, 'w', wall, roof); // 상점
    for (let z = cz; z <= cz + 4; z++) w.set(cx + 16, gh + 1, z, Block.OakPlanks); // 진열대
    building(w, gh, cx - 13, cz + 11, cx - 7, cz + 17, 3, 'n', wall, roof); // 집 셋
    building(w, gh, cx + 7, cz + 11, cx + 13, cz + 17, 3, 'n', wall, roof);
    building(w, gh, cx - 3, cz + 14, cx + 3, cz + 19, 3, 'n', wall, roof);
    // 광장 모서리 등불 기둥
    for (const [dx, dz] of [[-10, -4], [10, -4], [-10, 9], [10, 9]] as const) {
      for (let y = gh + 1; y <= gh + 3; y++) w.set(cx + dx, y, cz + dz, Block.Log);
      w.set(cx + dx, gh + 4, cz + dz, Block.Lamp);
    }
  }
}

/* ---------------- 던전 ---------------- */
export class DungeonType extends SiteType {
  constructor() {
    super('dungeon');
    this.spacing = 560;
    this.margin = 100;
    this.chance = 0.6;
    this.maxHalf = 22;
    this.usesSurface = true;
  }

  plan(rx: number, rz: number, rand: (i: number) => number): StructureInstance | null {
    if (rand(0) >= this.chance) return null;
    const S = this.spacing, span = S - 2 * this.margin, base = -S / 2 + this.margin;
    const cands: [number, number][] = [];
    for (let k = 0; k < 8; k++) cands.push([Math.floor(rx * S + base + rand(10 + k) * span), Math.floor(rz * S + base + rand(30 + k) * span)]);
    const b = this.flattest(cands, 12, 7, SEA_LEVEL + 22);
    if (!b) return null;
    if (Math.hypot(b.x, b.z) < 200) return null; // 시작 둘레는 비워 둔다
    return this.instance(b.x, b.z, 22, { kind: 'dungeon', gh: b.gh, biome: landBiomeAt(this.seed, b.x, b.z), npcs: [] } satisfies SiteData);
  }

  create(): StructureInstance | null {
    return null;
  }

  surface(inst: StructureInstance, x: number, z: number, h: number): number {
    const d = inst.data as SiteData;
    const dist = Math.max(Math.abs(x - inst.x), Math.abs(z - inst.z));
    if (dist >= 22) return h;
    return h + (d.gh - h) * (1 - smoothstep(13, 22, dist));
  }

  /** 허물어진 돌 요새: 바깥 담(군데군데 무너짐), 모서리 탑, 가운데 방과 보물 상자 */
  build(inst: StructureInstance, w: BlockWriter): void {
    const d = inst.data as SiteData;
    const gh = d.gh, cx = inst.x, cz = inst.z;
    const wallBlock = d.biome === 'volcano' ? Block.Basalt : Block.Stone;
    for (let z = cz - 13; z <= cz + 13; z++)
      for (let x = cx - 13; x <= cx + 13; x++) {
        for (let y = gh + 1; y <= gh + 8; y++) {
          const b = w.get(x, y, z);
          if (b > 0 && b !== Block.Water) w.set(x, y, z, Block.Air);
        }
        if (w.get(x, gh, z) > 0) w.set(x, gh, z, Block.Stone);
        const ring = Math.max(Math.abs(x - cx), Math.abs(z - cz));
        const ruin = hash2(x, z, this.seed + 8101);
        if (ring === 13 && !(x === cx && z > cz)) {
          const hgt = 4 - Math.floor(ruin * 3);
          for (let y = gh + 1; y <= gh + hgt; y++) w.set(x, y, z, wallBlock);
        } else if (ring === 5) {
          const door = (x === cx && z === cz + 5) || (z === cz && x === cx - 5);
          if (!door) for (let y = gh + 1; y <= gh + 4 - Math.floor(ruin * 2); y++) w.set(x, y, z, wallBlock);
        }
      }
    for (const [dx, dz] of [[-13, -13], [13, -13], [-13, 13], [13, 13]] as const) for (let y = gh + 1; y <= gh + 7; y++) w.set(cx + dx, y, cz + dz, Block.OakLog);
    w.set(cx - 1, gh + 1, cz - 2, Block.TreasureChest);
    w.set(cx + 1, gh + 1, cz - 2, Block.TreasureChest);
    w.set(cx, gh + 4, cz, Block.Lamp);
    for (const [dx, dz] of [[-3, -3], [3, 3], [-3, 3], [3, -3]] as const) w.set(cx + dx, gh + 1, cz + dz, Block.Lamp);
  }
}
