/**
 * 월드 생성 v2 — 대륙, 생물군계, 강과 호수(민물), 자원 분포.
 *
 * 구조: 세계를 큰 지역(spacing)으로 나누고 지역마다 대륙이 하나씩 있다 (structures.ts). 대륙의 바깥 모양은 로브와 노이즈로 정해지고,
 * 안쪽은 해변 → 평지 → 언덕 → 산으로 이어진다. 기후(열대, 온대)와 바다에서 떨어진 정도(내륙)가 나무 종류와 땅 표면을 정한다.
 *   해변      모래, 가끔 자갈. 부싯돌이 모여 있다
 *   열대      야자수, 대나무 숲
 *   온대      소나무
 *   내륙      참나무 (열대와 온대 모두)
 *   산        돌, 자갈
 * 강과 호수는 지표를 해수면 아래로 깎아 만든다 (바다와 같은 물 블록). 어느 칸이 민물인지는 생성 규칙에서 바로 계산한다 (isFreshColumn).
 * 시작 대륙의 북쪽 해안에는 새 게임의 시작 자리가 있고, 가까이에 부싯돌, 나무, 풀, 연못(민물)이 반드시 있다.
 * 모든 값은 시드와 좌표로만 정해지는 결정적 함수다 (서버와 클라이언트가 같은 결과).
 */
import { Block } from './blocks';
import { CONFIG } from '../core/config';
import { CHUNK_SIZE as N, CHUNK_VOLUME, SEA_LEVEL, SEA_Y } from '../core/constants';
import { fbm2, hash2, smoothstep } from '../core/noise';
import { StructurePlanner, StructureType, type BlockWriter, type StructureInstance } from './structures';
import { DungeonType, LairType, VillageType, type SiteInfo, type SiteKind } from './structures/sites';
import { palm, pine, oak } from './trees';
import { buildStall, harborSiteOf, type HarborSite, type IslandData } from './structures/island';
import { seabedHeight, type WorldGenerator } from './worldgen';
import { seaBiomeAt, type SeaBiomeId } from './seaBiomes';
import { landBiomeAt } from './landBiomes';

/** 땅 표면 종류 */
export const SURF_GRASS = 0;
export const SURF_SAND = 1;
export const SURF_GRAVEL = 2;
export const SURF_STONE = 3;
export const SURF_BASALT = 4; // 화산 해역의 검은 암석

export type Climate = 0 | 1; // 0 열대, 1 온대

interface ContinentData extends IslandData {
  climate: Climate;
  /** 이 대륙이 있는 바다 바이옴 (규칙 v3부터. 그 전에는 'start' 와 같이 특산이 없다) */
  biome: SeaBiomeId;
  /** 시작 자리와 연못 (시작 대륙만) */
  start?: { x: number; z: number; pond: { x: number; z: number } };
}

/** 한 지점에서 구한 값들 (지형 높이, 안쪽 깊이, 강과 호수 정도) */
interface Info {
  /** 해안선(0)에서 중심(1)까지 */
  t: number;
  /** 강·호수·연못을 깎기 전의 지표 높이 */
  land: number;
  /** 깎인 뒤의 지표 높이 */
  top: number;
  /** 강·호수를 깎지 않은 지표 높이 (해안선을 찾을 때 쓴다) */
  base: number;
  /** 강·호수를 깎은 정도 0~1 (1 이 한가운데) */
  carve: number;
  /** 강 가운데로부터의 거리 지표 (작을수록 가깝다) */
  rd: number;
  mount: number;
}

const newInfo = (): Info => ({ t: 0, land: 0, top: 0, base: 0, carve: 0, rd: 1, mount: 0 });

/** 강이 지나는 노이즈 선: 값이 0.5 에 가까울수록 강의 한가운데 */
const RIVER_CORE = 0.014;
const RIVER_BANK = 0.07;
const POND_R = 6;
/** 해안선은 반지름 x 로브(최대 1.33) x 굴곡(최대 1.15) 안에 있다. 영향 범위는 그보다 조금 크게 */
const REACH = 1.6;

/** 바이옴마다 대륙의 기후: 열대 군도와 암초 해역은 열대, 침엽 해역과 화산 해역은 온대 */
const BIOME_CLIMATE: Record<SeaBiomeId, Climate | null> = { start: null, tropic: 0, north: 1, volcano: 1, reef: 0 };

export class ContinentType extends StructureType {
  private seed = 0;
  /** 규칙 v3: 바다 바이옴에 따라 대륙의 기후, 지표, 광물이 달라진다 */
  private readonly biomes: boolean;
  /** 규칙 v4: 넓은 땅. 대륙이 크고 가까이 붙으며, 바이옴이 대륙이 아니라 땅의 위치(육지 바이옴 조각)마다 정해진다 */
  private readonly land: boolean;

  constructor(biomes = false, land = false) {
    super('continent');
    this.biomes = biomes;
    this.land = land;
    this.salt = 1;
    this.usesSurface = true;
    this.usesBuild = true;
  }

  configure(seed: number): void {
    const c = this.land ? CONFIG.world.land : CONFIG.world.continent;
    this.seed = seed;
    this.spacing = c.spacing;
    this.margin = c.margin;
    this.chance = c.chance;
    this.maxHalf = Math.max(c.radius[1], c.origin.radius) * REACH;
  }

  plan(rx: number, rz: number, rand: (i: number) => number): StructureInstance | null {
    if (rx === 0 && rz === 0) {
      const o = (this.land ? CONFIG.world.land : CONFIG.world.continent).origin;
      const inst = this.make(0, 0, o.radius, o.height, 4321, 0.7, 2.1, 0);
      (inst.data as ContinentData).harborAngle = Math.PI / 2; // 시작은 북쪽 해안, 항구는 반대쪽(남쪽)
      return inst;
    }
    return super.plan(rx, rz, rand);
  }

  create(x: number, z: number, rand: (i: number) => number): StructureInstance {
    const c = this.land ? CONFIG.world.land : CONFIG.world.continent;
    const R = c.radius[0] + (c.radius[1] - c.radius[0]) * rand(3);
    const H = c.height[0] + (c.height[1] - c.height[0]) * rand(4);
    return this.make(x, z, R, H, Math.floor(rand(5) * 1e6), rand(6) * 6.28, rand(7) * 6.28, rand(8) < 0.5 ? 0 : 1);
  }

  private make(x: number, z: number, R: number, H: number, salt: number, a1: number, a2: number, climate: Climate): StructureInstance {
    const reach = R * REACH;
    const biome: SeaBiomeId = this.biomes ? seaBiomeAt(this.seed, x, z) : 'start';
    const data: ContinentData = { R, H, salt, a1, a2, reach2: reach * reach, climate: BIOME_CLIMATE[biome] ?? climate, biome };
    return this.instance(x, z, reach, data);
  }

  /** (x,z) 의 대륙 형태 값들. 대륙 바깥이면 false */
  info(inst: StructureInstance, x: number, z: number, h: number, o: Info): boolean {
    const d = inst.data as ContinentData;
    const dx = x - inst.x, dz = z - inst.z;
    const r2 = dx * dx + dz * dz;
    if (r2 >= d.reach2) return false;
    const ang = Math.atan2(dz, dx);
    const lobe = 1 + 0.18 * Math.sin(3 * ang + d.a1) + 0.1 * Math.sin(5 * ang + d.a2) + 0.05 * Math.sin(9 * ang + d.a1 * 2);
    const sd = this.seed + (d.salt % 97);
    const wob = 0.85 + 0.3 * fbm2(x * 0.012, z * 0.012, sd + 3, 3);
    const dist = Math.sqrt(r2) / (d.R * lobe * wob);
    if (dist >= 1) return false;
    const t = 1 - dist;
    const shore = smoothstep(0, 0.1, t); // 해저에서 해변으로 솟는 정도
    const plain = SEA_LEVEL + 1 + 5 * smoothstep(0.04, 0.35, t);
    const hills = fbm2(x * 0.01, z * 0.01, sd + 11, 4);
    const mount = smoothstep(0.52, 0.85, hills) * smoothstep(0.3, 0.7, t);
    const rough = fbm2(x * 0.045, z * 0.045, sd + 13, 3);
    const land = plain + d.H * mount * (0.5 + 0.8 * rough) + (hills - 0.5) * 8 * smoothstep(0.12, 0.45, t) + (rough - 0.5) * 3;
    // 강: 노이즈가 0.5 인 선을 따라 지표를 해수면 아래까지 깎는다. 바닷가와 산은 비켜 간다
    const rd = Math.abs(fbm2(x * 0.0065 + 1000, z * 0.0065 - 700, sd + 31, 3) - 0.5);
    const inland = smoothstep(0.1, 0.18, t) * (1 - smoothstep(0.2, 0.6, mount));
    const river = (1 - smoothstep(RIVER_CORE, RIVER_BANK, rd)) * inland;
    const lake = smoothstep(0.62, 0.72, fbm2(x * 0.011 - 300, z * 0.011 + 200, sd + 41, 3)) * inland;
    let carve = Math.max(river, lake);
    const bed = SEA_LEVEL - 3;
    let top = land + (bed - land) * carve * (land > bed ? 1 : 0);
    // 시작 연못: 시작 자리 가까이에 반드시 민물이 있다
    if (d.start) {
      const pd = Math.hypot(x - d.start.pond.x, z - d.start.pond.z);
      const pw = 1 - smoothstep(POND_R - 2, POND_R + 4, pd);
      if (pw > carve) {
        carve = pw;
        top = Math.min(top, land + (bed - land) * pw);
      }
    }
    o.t = t;
    o.land = land;
    o.top = h + (top - h) * shore;
    o.base = h + (land - h) * shore;
    o.carve = carve;
    o.rd = rd;
    o.mount = mount;
    return true;
  }

  surface(inst: StructureInstance, x: number, z: number, h: number): number {
    const o = newInfo();
    return this.info(inst, x, z, h, o) ? o.top : h;
  }

  /** 이 자리의 바이옴: v4 는 땅의 위치마다(육지 바이옴 조각), 그 전에는 대륙마다 정해진다 */
  private biomeOf(d: ContinentData, x: number, z: number): SeaBiomeId {
    return this.land ? landBiomeAt(this.seed, x, z) : d.biome;
  }

  /** 이 자리의 기후: 바이옴이 정하면 그것을, 아니면 대륙의 기후를 쓴다 */
  private climateOf(d: ContinentData, biome: SeaBiomeId): Climate {
    return this.land ? BIOME_CLIMATE[biome] ?? d.climate : d.climate;
  }

  /** 이 칸의 땅 표면 종류. h 는 최종 지표 높이 */
  surfaceKind(inst: StructureInstance, x: number, z: number, h: number): number {
    if (h <= SEA_LEVEL + 1) return hash2(Math.floor(x / 5), Math.floor(z / 5), this.seed + 61) > 0.78 ? SURF_GRAVEL : SURF_SAND; // 해변과 해저
    const o = newInfo();
    if (!this.info(inst, x, z, SEA_LEVEL, o)) return SURF_GRASS;
    const biome = this.biomeOf(inst.data as ContinentData, x, z);
    if (biome === 'volcano') return fbm2(x * 0.04, z * 0.04, this.seed + 69, 2) > 0.82 ? SURF_GRASS : SURF_BASALT; // 검은 암석 지대, 풀은 드문 얼룩
    if (biome === 'reef') return fbm2(x * 0.05, z * 0.05, this.seed + 69, 2) > 0.45 ? SURF_STONE : SURF_GRAVEL; // 바위와 자갈뿐인 암초 섬
    if (h >= SEA_LEVEL + 20) return fbm2(x * 0.05, z * 0.05, this.seed + 63, 2) > 0.7 ? SURF_GRAVEL : SURF_STONE;
    const bar = o.rd >= 0.02 && o.rd < RIVER_BANK; // 강가의 자갈밭
    if (bar && fbm2(x * 0.08, z * 0.08, this.seed + 65, 2) > 0.5) return SURF_GRAVEL;
    if (fbm2(x * 0.03, z * 0.03, this.seed + 67, 3) > 0.74) return SURF_GRAVEL; // 곳곳의 자갈밭
    return SURF_GRASS;
  }

  /** (x,z) 가 민물(강, 호수, 연못)인가: 깎인 정도가 크고 원래는 뭍이었던 곳 */
  fresh(inst: StructureInstance, x: number, z: number): boolean {
    const o = newInfo();
    if (!this.info(inst, x, z, SEA_LEVEL, o)) return false;
    // 한가운데이고, 물이 한 칸 이상 고이는 깊이여야 한다 (지표가 수면 높이면 물이 없다)
    return o.carve >= 0.5 && o.land > SEA_LEVEL + 1 && o.t > 0.1 && Math.round(o.top) <= SEA_Y - 1;
  }

  /** 항구 자리: 강과 호수가 아니라 바다 해안에 둔다 (강·호수를 깎기 전 높이로 해안선을 찾는다) */
  harborSite(inst: StructureInstance, _heightAt: (x: number, z: number) => number): HarborSite | null {
    const o = newInfo();
    return harborSiteOf(this.seed, inst, (x, z) => {
      const h = seabedHeight(this.seed, x, z);
      return Math.round(this.info(inst, x, z, h, o) ? o.base : h);
    });
  }

  /** 시작 자리: 시작 대륙의 북쪽 해안에서 안쪽으로 들어간 땅 (육지 세계는 중심 가까이). 처음 불렀을 때 정해 기억한다 */
  startSite(inst: StructureInstance): { x: number; z: number; pond: { x: number; z: number } } {
    const d = inst.data as ContinentData;
    if (d.start) return d.start;
    // 연못은 start 가 정해져야 생기므로, 해안은 연못 없이 구한다
    const o = newInfo();
    const ang = -Math.PI / 2 + 0.2;
    const fx = Math.cos(ang), fz = Math.sin(ang);
    let coastR = d.R;
    for (let r = d.R * 0.2; r < d.R * REACH; r += 1) {
      const x = Math.round(inst.x + fx * r), z = Math.round(inst.z + fz * r);
      const h = seabedHeight(this.seed, x, z);
      if (!this.info(inst, x, z, h, o) || o.base < SEA_LEVEL) {
        coastR = r;
        break;
      }
    }
    let sx: number, sz: number;
    if (this.land) {
      // 육지 세계: 대륙 한가운데 가까이에서 물(바다·강·호수)이 아닌 마른 땅을 안쪽부터 찾는다
      let best = { x: inst.x, z: inst.z, miss: Infinity };
      search: for (let r = 0; r <= 300; r += 12) {
        const n = r === 0 ? 1 : Math.ceil((r * Math.PI * 2) / 12);
        for (let k = 0; k < n; k++) {
          const x = Math.round(inst.x + Math.cos((k / n) * Math.PI * 2) * r), z = Math.round(inst.z + Math.sin((k / n) * Math.PI * 2) * r);
          let miss = 0; // 서 있기 좋은 높이(해수면 위 3~14칸)에서 얼마나 벗어났나, 물이면 크게
          for (const [dx, dz] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]] as const) {
            const h = seabedHeight(this.seed, x + dx, z + dz);
            if (!this.info(inst, x + dx, z + dz, h, o) || this.fresh(inst, x + dx, z + dz)) miss += 100;
            else miss = Math.max(miss, SEA_LEVEL + 3 - o.top, o.top - (SEA_LEVEL + 14), 0);
          }
          if (miss < best.miss) best = { x, z, miss };
          if (miss === 0) break search;
        }
      }
      sx = best.x;
      sz = best.z;
    } else {
      const sr = coastR - 16; // 물가에서 16칸 안쪽
      sx = Math.round(inst.x + fx * sr);
      sz = Math.round(inst.z + fz * sr);
    }
    // 연못은 시작 자리에서 안쪽으로 26칸, 옆으로 8칸
    const px = Math.round(sx - fx * 26 - fz * 8), pz = Math.round(sz - fz * 26 + fx * 8);
    d.start = { x: sx, z: sz, pond: { x: px, z: pz } };
    return d.start;
  }

  /* ---------------- 나무와 자원 ---------------- */
  build(inst: StructureInstance, w: BlockWriter, heightAt: (x: number, z: number) => number): void {
    const d = inst.data as ContinentData;
    const S = 5; // 배치 격자
    const gx0 = Math.floor((w.x0 - 5 - inst.x) / S), gx1 = Math.floor((w.x0 + 20 - inst.x) / S);
    const gz0 = Math.floor((w.z0 - 5 - inst.z) / S), gz1 = Math.floor((w.z0 + 20 - inst.z) / S);
    const seed = this.seed + (d.salt % 1009);
    const o = newInfo();
    for (let gz = gz0; gz <= gz1; gz++)
      for (let gx = gx0; gx <= gx1; gx++) {
        const rnd = (k: number) => hash2(gx * 131 + k, gz * 137 + k * 7, seed);
        const x = inst.x + gx * S + Math.floor(rnd(1) * S), z = inst.z + gz * S + Math.floor(rnd(2) * S);
        const h = heightAt(x, z);
        if (h < SEA_LEVEL + 1) continue;
        if (!this.info(inst, x, z, SEA_LEVEL, o)) continue;
        const kind = this.surfaceKind(inst, x, z, h);
        this.scatter(d, w, heightAt, x, z, h, kind, o, rnd, seed);
      }
    this.startPatch(inst, d, w, heightAt);
    const harbor = harborSiteOf(this.seed, inst, heightAt);
    if (harbor) buildStall(harbor, w, heightAt); // 나무보다 나중에 놓아 가판이 우선한다
  }

  /** 격자 칸 하나의 나무와 자원 */
  private scatter(d: ContinentData, w: BlockWriter, heightAt: (x: number, z: number) => number, x: number, z: number, h: number, kind: number, o: Info, rnd: (k: number) => number, seed: number): void {
    // 식물은 그 칸의 실제 지형 높이 바로 위에 놓는다. 옆 칸은 중심 칸과 지형 높이가 다를 수 있어서 중심 높이를 그대로 쓰면 공중에 뜨거나 땅에 묻힌다
    // yy 는 중심 높이 기준 층(1 = 땅 위 첫 칸, 2 = 그 위, 키 큰 풀의 둘째 칸)
    const set = (xx: number, yy: number, zz: number, id: number) => {
      const y = heightAt(xx, zz) + (yy - Math.round(h));
      const below = w.get(xx, y - 1, zz); // 청크 아래쪽 경계 밖이면 -1: 지형이 정한 높이를 믿는다
      if (w.get(xx, y, zz) !== Block.Air || below === Block.Water || below === Block.Air) return;
      w.set(xx, y, zz, id);
    };
    // 자원: 부싯돌(해변, 자갈밭, 돌 지대에 모여 있다)
    const flintChance = kind === SURF_SAND || kind === SURF_GRAVEL ? 0.75 : kind === SURF_STONE ? 0.35 : 0.05;
    if (rnd(3) < flintChance) {
      const n = 1 + Math.floor(rnd(4) * (kind === SURF_GRASS ? 1 : 3));
      for (let i = 0; i < n; i++) {
        const fx = x + Math.floor(rnd(10 + i) * 4) - 1, fz = z + Math.floor(rnd(20 + i) * 4) - 1;
        const fh = Math.round(h);
        if (w.get(fx, fh, fz) > 0 && w.get(fx, fh, fz) !== Block.Water) set(fx, fh + 1, fz, Block.FlintStone);
      }
    }
    const biome = this.biomeOf(d, x, z);
    const climate = this.climateOf(d, biome);
    if (this.biomeFeatures(biome, w, x, z, h, kind, o, rnd)) return;
    if (kind === SURF_STONE) return;
    // 황철석: 돌 언덕 바깥의 뭍에 가끔, 한두 칸이 붙어 있다
    if (h > SEA_LEVEL + 2 && rnd(5) < 0.018) {
      w.set(x, h, z, Block.Pyrite);
      if (rnd(6) < 0.5) w.set(x + 1, h, z, Block.Pyrite);
    }
    if (kind === SURF_SAND && o.t < 0.2) {
      // 해변의 야자수 (열대)
      if (climate === 0 && rnd(7) < 0.28) palm(w, x, z, h, rnd);
      return;
    }
    if (kind !== SURF_GRASS) return;
    // 쐐기풀: 강가에 무리 지어
    if (o.rd >= 0.02 && o.rd < RIVER_BANK && o.carve < 0.9 && rnd(8) < 0.55) {
      for (let i = 0; i < 3; i++) set(x + Math.floor(rnd(30 + i) * 3) - 1, Math.round(h) + 1, z + Math.floor(rnd(40 + i) * 3) - 1, Block.Nettle);
      return;
    }
    if (o.carve > 0.4) return; // 강가는 나무를 비운다
    // 나무: 기후와 안쪽 깊이에 따라 종류가 다르다
    const inner = o.t > 0.45;
    const treeChance = o.mount > 0.5 ? 0.06 : 0.3;
    if (rnd(9) < treeChance && h <= SEA_LEVEL + 18) {
      const pick = rnd(11);
      if (climate === 0) {
        if (!inner) {
          if (hash2(Math.floor(x / 24), Math.floor(z / 24), seed + 71) > 0.62) this.bamboo(w, x, z, h, rnd);
          else palm(w, x, z, h, rnd);
        } else if (pick < 0.6) oak(w, x, z, h, rnd);
        else palm(w, x, z, h, rnd);
      } else if (!inner) pine(w, x, z, h, rnd);
      else if (pick < 0.7) oak(w, x, z, h, rnd);
      else pine(w, x, z, h, rnd);
    } else if (rnd(12) < 0.3) {
      // 키 큰 풀: 드물게 두 칸까지 자란다
      for (let i = 0; i < 3; i++) {
        const gx = x + Math.floor(rnd(50 + i) * 5) - 2, gz = z + Math.floor(rnd(60 + i) * 5) - 2;
        set(gx, Math.round(h) + 1, gz, Block.TallGrass);
        if (rnd(80 + i) < 0.25) set(gx, Math.round(h) + 2, gz, Block.TallGrass);
      }
    }
  }

  /**
   * 바이옴 특산: 광석, 황, 산호, 향신료 덤불, 난파선. 이 칸에 나무와 풀을 더 심지 않으면 true.
   * 광석은 지표 블록을 바꿔 놓아 걸어 다니다 바로 눈에 띈다.
   */
  private biomeFeatures(biome: SeaBiomeId, w: BlockWriter, x: number, z: number, h: number, kind: number, o: Info, rnd: (k: number) => number): boolean {
    if (h < SEA_LEVEL + 1) return false;
    const y = Math.round(h);
    switch (biome) {
      case 'tropic':
        // 해변의 산호(진주가 가끔 나온다)와 안쪽 풀밭의 향신료 덤불
        if (kind === SURF_SAND && o.t < 0.25 && rnd(14) < 0.07) w.set(x, y, z, Block.Coral);
        else if (kind === SURF_GRASS && o.t > 0.15 && rnd(15) < 0.06) w.set(x, y + 1, z, Block.SpiceBush);
        return false;
      case 'north':
        // 돌과 자갈 지대에 구리 광석이 드러나 있다
        if ((kind === SURF_STONE || kind === SURF_GRAVEL) && rnd(16) < 0.12) w.set(x, y, z, Block.CopperOre);
        else if (kind === SURF_GRASS && h > SEA_LEVEL + 3 && rnd(17) < 0.015) w.set(x, y, z, Block.CopperOre);
        return false;
      case 'volcano':
        // 검은 암석 지대: 황, 철광석, 흑요석. 나무는 자라지 않는다
        if (kind === SURF_BASALT) {
          const r = rnd(18);
          if (r < 0.04) w.set(x, y, z, Block.Sulfur);
          else if (r < 0.09) w.set(x, y, z, Block.IronOre);
          else if (r < 0.105 && o.mount > 0.2) w.set(x, y, z, Block.Obsidian);
        }
        return kind === SURF_BASALT;
      case 'reef': {
        // 바위와 자갈뿐인 섬: 해변에 산호, 드물게 난파선 잔해와 보물 상자
        if (kind === SURF_GRAVEL && rnd(19) < 0.05) w.set(x, y, z, Block.Coral);
        if (o.t < 0.2 && rnd(20) < 0.02) this.wreck(w, x, z, y, rnd);
        return true;
      }
      default:
        return false;
    }
  }

  /** 해안에 얹힌 난파선 잔해: 판자 몇 장과 보물 상자 하나 */
  private wreck(w: BlockWriter, x: number, z: number, y: number, rnd: (k: number) => number): void {
    const dir = rnd(21) < 0.5;
    for (let i = -2; i <= 2; i++) {
      const bx = dir ? x + i : x, bz = dir ? z : z + i;
      w.set(bx, y + 1, bz, Block.Planks);
      if (Math.abs(i) === 2) w.set(bx, y + 2, bz, Block.Planks);
    }
    w.set(x, y + 1, dir ? z + 1 : z, Block.TreasureChest);
  }

  /** 대나무: 줄기 몇 개가 모여 자란다 (잎 없음) */
  private bamboo(w: BlockWriter, x: number, z: number, h: number, rnd: (k: number) => number): void {
    const n = 3 + Math.floor(rnd(76) * 3);
    for (let i = 0; i < n; i++) {
      const bx = x + Math.floor(rnd(80 + i) * 5) - 2, bz = z + Math.floor(rnd(90 + i) * 5) - 2;
      const bh = 4 + Math.floor(rnd(100 + i) * 6);
      if (w.get(bx, h, bz) <= 0) continue;
      for (let k = 1; k <= bh; k++) if (w.get(bx, h + k, bz) === Block.Air) w.set(bx, h + k, bz, Block.Bamboo);
    }
  }

  /** 시작 자리 둘레: 부싯돌, 나무, 풀이 반드시 있게 한다 (시드와 상관없이 맨손으로 시작할 수 있게) */
  private startPatch(inst: StructureInstance, d: ContinentData, w: BlockWriter, heightAt: (x: number, z: number) => number): void {
    if (!d.start) return;
    const s = d.start;
    if (w.x0 + 15 < s.x - 40 || w.x0 > s.x + 40 || w.z0 + 15 < s.z - 40 || w.z0 > s.z + 40) return;
    // 서 있는 자리 둘레 5 x 5, 머리 위 4칸은 비워 둔다 (나무와 풀이 겹쳐 있지 않게)
    const sh = heightAt(s.x, s.z);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (let dy = 1; dy <= 4; dy++) w.set(s.x + dx, sh + dy, s.z + dz, Block.Air);
    const seed = this.seed + 9001;
    const at = (k: number) => {
      const a = hash2(k, 1, seed) * Math.PI * 2, r = 4 + hash2(k, 2, seed) * 22;
      const x = Math.round(s.x + Math.cos(a) * r), z = Math.round(s.z + Math.sin(a) * r);
      return { x, z, h: heightAt(x, z) };
    };
    for (let k = 0; k < 16; k++) {
      const p = at(k);
      if (p.h < SEA_LEVEL + 1) continue;
      if (w.get(p.x, p.h + 1, p.z) === Block.Air) w.set(p.x, p.h + 1, p.z, Block.FlintStone); // 부싯돌 16개
    }
    for (let k = 20; k < 30; k++) {
      const p = at(k);
      if (p.h < SEA_LEVEL + 2) continue;
      if (k % 2) palm(w, p.x, p.z, p.h, (j) => hash2(k, j, seed));
      else this.bamboo(w, p.x, p.z, p.h, (j) => hash2(k, j, seed));
    }
    for (let k = 40; k < 58; k++) {
      const p = at(k);
      if (p.h >= SEA_LEVEL + 2 && w.get(p.x, p.h + 1, p.z) === Block.Air) {
        w.set(p.x, p.h + 1, p.z, Block.TallGrass);
        if (hash2(k, 90, seed) < 0.25) w.set(p.x, p.h + 2, p.z, Block.TallGrass);
      }
    }
    void inst;
  }
}

export class WorldGen2 implements WorldGenerator {
  readonly version: number;
  readonly planner: StructurePlanner;
  private readonly near: StructureInstance[] = [];
  private readonly tmp: StructureInstance[] = [];
  private readonly columns = new Map<number, { h: Int16Array; k: Uint8Array }>();
  private readonly continents: ContinentType;
  private start: { x: number; z: number } | null = null;
  private readonly land: boolean;
  private readonly lairs = new LairType();
  private readonly villages = new VillageType();
  private readonly dungeons = new DungeonType();
  private readonly groundTmp: StructureInstance[] = [];

  /** biomes: 규칙 v3. 바다 바이옴마다 대륙의 기후, 지표, 광물이 다르다 */
  constructor(readonly seed: number, biomes = false, land = false) {
    this.version = land ? 4 : biomes ? 3 : 2;
    this.land = land;
    this.continents = new ContinentType(biomes, land);
    const types: StructureType[] = [this.continents];
    if (land) types.push(this.lairs, this.villages, this.dungeons);
    this.planner = new StructurePlanner(types, seed);
    if (land) for (const t of [this.lairs, this.villages, this.dungeons]) t.setGround((x, z) => this.groundAt(x, z));
    // 시작 자리는 연못이 지표에 영향을 주기 전에 정해야 한다 (한 번만, 결정적). 대륙만 먼저 훑는다 (마을은 시작 자리가 정해진 뒤에 자리를 잡는다)
    const origin: StructureInstance[] = [];
    this.planner.query(0, 0, 0, 0, origin, 1);
    const inst = origin.find((i) => i.type === this.continents && i.x === 0 && i.z === 0);
    if (inst) {
      const s = this.continents.startSite(inst);
      this.start = { x: s.x, z: s.z };
      this.villages.setStart(this.start);
    }
  }

  baseSurface(x: number, z: number): number {
    return seabedHeight(this.seed, x, z);
  }

  startSite(): { x: number; z: number } | null {
    return this.start;
  }

  /** 시작 자리 높이에 서는 y (발 위치) */
  private heightIn(list: StructureInstance[], n: number, x: number, z: number): number {
    let hf = this.baseSurface(x, z);
    for (let i = 0; i < n; i++) {
      const s = list[i];
      if (s.type.usesSurface && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) hf = s.type.surface(s, x, z, hf);
    }
    return Math.round(hf);
  }

  /** 대륙만 반영한 지표 높이 (마을이 땅을 고르기 전): 마을·던전·둥지의 자리를 찾을 때 쓴다 */
  private groundAt(x: number, z: number): number {
    const n = this.planner.query(x, z, x, z, this.groundTmp, 1);
    return this.heightIn(this.groundTmp, n, x, z);
  }

  sites(kind: SiteKind, x0: number, z0: number, x1: number, z1: number): SiteInfo[] {
    if (!this.land) return [];
    const type = kind === 'lair' ? this.lairs : kind === 'village' ? this.villages : this.dungeons;
    const list: StructureInstance[] = [];
    const n = this.planner.query(x0, z0, x1, z1, list);
    const out: SiteInfo[] = [];
    for (let i = 0; i < n; i++) {
      if (list[i].type !== type) continue;
      const s = type.info(list[i]);
      if (s.x >= x0 && s.x <= x1 && s.z >= z0 && s.z <= z1) out.push(s);
    }
    return out;
  }

  surfaceAt(x: number, z: number): number {
    const n = this.planner.query(x, z, x, z, this.tmp);
    return this.heightIn(this.tmp, n, x, z);
  }

  isFreshColumn(x: number, z: number): boolean {
    const n = this.planner.query(x, z, x, z, this.tmp);
    for (let i = 0; i < n; i++) if (this.tmp[i].type === this.continents && this.continents.fresh(this.tmp[i], x, z)) return true;
    return false;
  }

  harborSites(x0: number, z0: number, x1: number, z1: number): HarborSite[] {
    const out: HarborSite[] = [];
    const list: StructureInstance[] = [];
    const n = this.planner.query(x0, z0, x1, z1, list);
    for (let i = 0; i < n; i++) {
      if (list[i].type !== this.continents) continue;
      const s = this.continents.harborSite(list[i], (x, z) => this.surfaceAt(x, z));
      if (s && s.x >= x0 && s.x <= x1 && s.z >= z0 && s.z <= z1) out.push(s);
    }
    return out;
  }

  /** 땅 표면 종류 (해변과 해저는 모래) */
  private kindIn(list: StructureInstance[], n: number, x: number, z: number, h: number): number {
    for (let i = 0; i < n; i++) {
      const s = list[i];
      if (s.type === this.continents && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) return this.continents.surfaceKind(s, x, z, h);
    }
    return SURF_SAND;
  }

  private column(cx: number, cz: number, near: StructureInstance[], n: number): { h: Int16Array; k: Uint8Array } {
    const key = (cx + 32768) * 65536 + (cz + 32768);
    let col = this.columns.get(key);
    if (!col) {
      col = { h: new Int16Array(N * N), k: new Uint8Array(N * N) };
      for (let lz = 0; lz < N; lz++)
        for (let lx = 0; lx < N; lx++) {
          const x = cx * N + lx, z = cz * N + lz;
          const h = this.heightIn(near, n, x, z);
          col.h[lz * N + lx] = h;
          col.k[lz * N + lx] = this.kindIn(near, n, x, z, h);
        }
      if (this.columns.size > 600) this.columns.delete(this.columns.keys().next().value as number);
      this.columns.set(key, col);
    }
    return col;
  }

  /** 땅속: 돌 속에 구리(얕게)와 철(깊게) 광맥이 박혀 있다 (v4) */
  private underground(x: number, y: number, z: number, h: number): number {
    const r = hash2(x * 31 + y * 7919, z, this.seed + 7001);
    const depth = h - y;
    if (depth >= 6 && depth <= 26 && r < 0.012) return Block.CopperOre;
    if (depth >= 12 && r > 0.992) return Block.IronOre;
    return Block.Stone;
  }

  generate(cx: number, cy: number, cz: number): Uint8Array {
    const data = new Uint8Array(CHUNK_VOLUME);
    const x0 = cx * N, y0 = cy * N, z0 = cz * N;
    if (y0 > CONFIG.world.maxGenY) return data;

    const near = this.near;
    const n = this.planner.query(x0, z0, x0 + N - 1, z0 + N - 1, near);
    const col = this.column(cx, cz, near, n);
    for (let lz = 0; lz < N; lz++) {
      for (let lx = 0; lx < N; lx++) {
        const h = col.h[lz * N + lx];
        const kind = col.k[lz * N + lx];
        const top = kind === SURF_SAND ? Block.Sand : kind === SURF_GRAVEL ? Block.Gravel : kind === SURF_STONE ? Block.Stone : kind === SURF_BASALT ? Block.Basalt : Block.Grass;
        const sub = kind === SURF_SAND ? Block.Sand : kind === SURF_STONE ? Block.Stone : kind === SURF_BASALT ? Block.Basalt : Block.Dirt;
        for (let ly = 0; ly < N; ly++) {
          const y = y0 + ly;
          let id: number;
          if (y > h) {
            if (y > SEA_Y) break;
            id = Block.Water;
          } else if (y === h) id = top;
          else if (y >= h - 3) id = sub;
          else id = this.land ? this.underground(x0 + lx, y, z0 + lz, h) : Block.Stone;
          data[lx + (lz << 4) + (ly << 8)] = id;
        }
      }
    }

    const W: BlockWriter = {
      x0,
      y0,
      z0,
      set(x, y, z, id) {
        if (x < x0 || x >= x0 + N || y < y0 || y >= y0 + N || z < z0 || z >= z0 + N) return;
        data[x - x0 + ((z - z0) << 4) + ((y - y0) << 8)] = id;
      },
      get(x, y, z) {
        if (x < x0 || x >= x0 + N || y < y0 || y >= y0 + N || z < z0 || z >= z0 + N) return -1;
        return data[x - x0 + ((z - z0) << 4) + ((y - y0) << 8)];
      },
    };
    const heightAt = (x: number, z: number) => this.surfaceAt(x, z);
    const list = near.slice(0, n);
    for (const s of list) if (s.type.usesBuild) s.type.build(s, W, heightAt);
    return data;
  }
}
