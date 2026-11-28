/**
 * FaunaSystem — 야생 동물(물고기 떼, 갈매기)을 플레이어 둘레에서만 만들고 치운다.
 * 동물은 저장하지 않는다 (가까이 가면 다시 생긴다). 물고기는 무리(school) 단위로 생기고,
 * 무리의 중심은 이 시스템이 물속에서 서서히 떠돌게 한다.
 */
import { Block } from '../world/blocks';
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { Fish } from '../entity/fish';
import { Seagull } from '../entity/seagull';
import { LandAnimal, type Species } from '../entity/landAnimal';
import type { Sim } from '../sim';

const FISH_NEAR = 70;
const MAX_FISH_PER_PLAYER = 16;
const MAX_GULLS_PER_PLAYER = 4;
const MAX_LAND_PER_PLAYER = 4;
const DESPAWN = 120;
const EVERY = 1.5;

interface School {
  x: number;
  y: number;
  z: number;
  t: number;
}

export class FaunaSystem {
  /** 사용자 지정 월드 생성기를 쓰는 시험에서는 끈다 (직접 spawn 으로 부른다) */
  auto = true;
  private readonly schools = new Map<number, School>();
  private nextSchool = 1;
  private t = 0;
  private n = 0;

  constructor(private readonly sim: Sim) {}

  schoolCenter(id: number): School | undefined {
    return this.schools.get(id);
  }

  /** (x,y,z) 에서 range m 안의 가장 가까운 물고기 (찌가 부를 때) */
  nearestFish(x: number, y: number, z: number, range: number, free = true): Fish | null {
    let best: Fish | null = null;
    let bd = range;
    for (const f of this.sim.entities.ofType(Fish)) {
      if (f.removed || f.dead || (free && f.lure)) continue;
      const d = Math.hypot(f.x - x, f.y - y, f.z - z);
      if (d < bd) {
        bd = d;
        best = f;
      }
    }
    return best;
  }

  update(dt: number): void {
    // 무리 중심은 항상 서서히 떠돈다
    for (const [id, s] of this.schools) {
      s.t -= dt;
      if (s.t <= 0) {
        const a = hash2(id, this.n++, this.sim.seed) * Math.PI * 2;
        const nx = s.x + Math.cos(a) * 7, nz = s.z + Math.sin(a) * 7;
        if (this.sim.world.getBlock(Math.floor(nx), Math.floor(s.y), Math.floor(nz)) === Block.Water) {
          s.x = nx;
          s.z = nz;
        }
        s.y = Math.max(SEA_LEVEL - 11, Math.min(SEA_LEVEL - 2, s.y + (hash2(id, this.n++, this.sim.seed) - 0.5) * 3));
        s.t = 4 + hash2(id, this.n++, this.sim.seed) * 4;
      }
    }
    this.t -= dt;
    if (this.t > 0) return;
    this.t = EVERY;
    this.cull();
    if (this.auto) this.populate();
  }

  /** 플레이어에게서 멀어진 동물과 빈 무리를 치운다 */
  private cull(): void {
    const sim = this.sim;
    for (const e of sim.entities.list) {
      if (!(e instanceof Fish || e instanceof Seagull || e instanceof LandAnimal)) continue;
      let d = Infinity;
      for (const p of sim.players) d = Math.min(d, Math.hypot(p.x - e.x, p.z - e.z));
      if (d > DESPAWN) e.removed = true;
    }
    const used = new Set(sim.entities.ofType(Fish).filter((f) => !f.removed).map((f) => f.school));
    for (const id of [...this.schools.keys()]) if (!used.has(id)) this.schools.delete(id);
  }

  private populate(): void {
    const sim = this.sim;
    for (const p of sim.players) {
      if (p.dead) continue;
      const fish = sim.entities.ofType(Fish).filter((f) => !f.removed && Math.hypot(f.x - p.x, f.z - p.z) < FISH_NEAR).length;
      if (fish < MAX_FISH_PER_PLAYER) this.spawnSchool(p.x, p.z);
      const gulls = sim.entities.ofType(Seagull).filter((g) => !g.removed && Math.hypot(g.x - p.x, g.z - p.z) < 100).length;
      if (sim.gen.version >= 2) {
        const land = sim.entities.ofType(LandAnimal).filter((a) => !a.removed && Math.hypot(a.x - p.x, a.z - p.z) < 90).length;
        if (land < MAX_LAND_PER_PLAYER && hash2(this.n++, 8, sim.seed) < 0.5) this.spawnLand(p.x, p.z);
      }
      if (gulls < MAX_GULLS_PER_PLAYER && hash2(this.n++, 7, sim.seed) < 0.4) this.spawnGull(p.x, p.z);
    }
  }

  /** 플레이어 둘레의 물속에 물고기 무리를 만든다. 만들었으면 true */
  private spawnSchool(px: number, pz: number): boolean {
    const sim = this.sim;
    for (let k = 0; k < 8; k++) {
      const a = hash2(this.n++, 11, sim.seed) * Math.PI * 2;
      const d = 14 + hash2(this.n++, 12, sim.seed) * 36;
      const x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
      const y = SEA_LEVEL - 3 - hash2(this.n++, 13, sim.seed) * 6;
      if (!sim.world.hasChunkAt(x, y, z)) continue;
      if (sim.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) !== Block.Water) continue;
      this.spawnSchoolAt(x, y, z, 3 + Math.floor(hash2(this.n++, 14, sim.seed) * 4));
      return true;
    }
    return false;
  }

  /** (x,y,z) 에 물고기 무리를 만든다 (시험·특별한 자리용) */
  spawnSchoolAt(x: number, y: number, z: number, count: number): number {
    const sim = this.sim;
    const school = this.nextSchool++;
    this.schools.set(school, { x, y, z, t: 4 });
    for (let i = 0; i < count; i++) {
      const fx = x + (hash2(this.n++, 21, sim.seed) - 0.5) * 3, fz = z + (hash2(this.n++, 22, sim.seed) - 0.5) * 3;
      const water = sim.world.getBlock(Math.floor(fx), Math.floor(y), Math.floor(fz)) === Block.Water;
      sim.entities.spawn(new Fish(sim.entities.newId(), water ? fx : x, y, water ? fz : z, school, sim.seed));
    }
    return school;
  }

  /** 플레이어 둘레의 풀밭에 육지 동물을 한 마리 만든다 (멧돼지, 닭, 소). 만들었으면 true */
  private spawnLand(px: number, pz: number): boolean {
    const sim = this.sim;
    for (let k = 0; k < 6; k++) {
      const a = hash2(this.n++, 41, sim.seed) * Math.PI * 2;
      const d = 28 + hash2(this.n++, 42, sim.seed) * 40;
      const x = Math.floor(px + Math.cos(a) * d), z = Math.floor(pz + Math.sin(a) * d);
      const h = sim.gen.surfaceAt(x, z);
      if (!sim.world.hasChunkAt(x, h, z)) continue;
      if (sim.world.getBlock(x, h, z) !== Block.Grass || sim.world.getBlock(x, h + 1, z) !== Block.Air || sim.world.getBlock(x, h + 2, z) !== Block.Air) continue;
      const r = hash2(this.n++, 43, sim.seed);
      this.spawnLandAt(r < 0.3 ? 'boar' : r < 0.6 ? 'chicken' : 'cow', x + 0.5, h + 1, z + 0.5);
      return true;
    }
    return false;
  }

  /** (x,y,z) 에 육지 동물을 만든다 (시험·특별한 자리용) */
  spawnLandAt(species: Species, x: number, y: number, z: number): LandAnimal {
    const e = new LandAnimal(this.sim.entities.newId(), x, y, z, species, this.sim.seed);
    this.sim.entities.spawn(e);
    return e;
  }

  private spawnGull(px: number, pz: number): void {
    const sim = this.sim;
    const a = hash2(this.n++, 31, sim.seed) * Math.PI * 2;
    const d = 40 + hash2(this.n++, 32, sim.seed) * 50;
    sim.entities.spawn(new Seagull(sim.entities.newId(), px + Math.cos(a) * d, SEA_LEVEL + 8 + hash2(this.n++, 33, sim.seed) * 12, pz + Math.sin(a) * d));
  }
}
