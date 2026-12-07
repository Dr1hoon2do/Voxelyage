/**
 * MonsterSystem — 육지 몬스터를 플레이어 근처에 풀고 멀어지면 치운다 (월드 생성 v4 부터).
 * 바이옴이 난이도를 정한다: 그 자리 바이옴에 사는 몬스터만 나온다. 밤에는 더 많이 나온다. 마을 둘레는 안전하다.
 * 보스는 바이옴 둥지(lair)에 산다: 플레이어가 가까이 오면 나타나고, 쓰러지면 정해진 게임 일수 뒤에 다시 나온다 (쓰러진 날은 저장).
 * 던전에는 들어서면 몬스터가 채워진다 (이틀에 한 번 다시).
 */
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { Monster } from '../entity/monster';
import { BOSS_OF, MONSTERS, monstersOf } from '../entity/monsterDefs';
import type { Sim } from '../sim';
import { landBiomeAt } from '../world/landBiomes';

export const VILLAGE_SAFE = 75; // 마을 중심에서 이 거리 안에는 몬스터가 나오지 않는다
const SPAWN_MIN = 22;
const SPAWN_MAX = 44;
const CULL = 90;
const LAIR_WAKE = 70; // 둥지에 이만큼 다가가면 보스가 나타난다
const LAIR_SLEEP = 160; // 이보다 멀어지면 보스는 둥지로 돌아간다 (체력은 처음으로)
const DUNGEON_WAKE = 40;

export class MonsterSystem {
  /** 둥지 표식 -> 쓰러진 게임 일 */
  private readonly slain = new Map<string, number>();
  /** 던전 표식 -> 마지막으로 채운 게임 일 */
  private readonly filled = new Map<string, number>();
  /** 둥지 표식 -> 나와 있는 보스 개체 */
  private readonly bosses = new Map<string, number>();
  private t = 0;
  private slow = 0;

  constructor(private readonly sim: Sim) {}

  private get on(): boolean {
    return this.sim.gen.version >= 4;
  }

  update(dt: number): void {
    if (!this.on) return;
    this.t += dt;
    if (this.t < 1) return;
    this.t = 0;
    this.slow++;
    const mobs = this.sim.entities.ofType(Monster);
    for (const m of mobs) {
      if (m.isBoss) continue;
      if (!this.sim.players.some((p) => !p.dead && Math.hypot(p.x - m.x, p.z - m.z) < CULL)) m.removed = true;
    }
    for (const p of this.sim.players) if (!p.dead) this.spawnAround(p, mobs.filter((m) => !m.removed && !m.isBoss));
    if (this.slow % 2 === 0) {
      this.lairs();
      this.dungeons();
    }
  }

  /** 월드의 몬스터를 하나 세운다 (보스가 졸개를 부를 때도 쓴다) */
  spawnAt(kind: string, x: number, y: number, z: number): Monster {
    const m = new Monster(this.sim.entities.newId(), x, y, z, kind, this.sim.seed);
    return this.sim.entities.spawn(m);
  }

  private safe(x: number, z: number): boolean {
    return this.sim.gen.sites('village', x - VILLAGE_SAFE, z - VILLAGE_SAFE, x + VILLAGE_SAFE, z + VILLAGE_SAFE).some((v) => Math.hypot(v.x - x, v.z - z) < VILLAGE_SAFE);
  }

  /** 서 있을 만한 땅 (물가, 물속, 막힌 곳은 제외). 없으면 null */
  private ground(x: number, z: number): number | null {
    const gx = Math.floor(x), gz = Math.floor(z);
    const y = this.sim.gen.surfaceAt(gx, gz) + 1;
    if (y <= SEA_LEVEL + 1 || this.sim.gen.isFreshColumn(gx, gz)) return null;
    if (this.sim.world.isSolid(gx, y, gz) || this.sim.world.isSolid(gx, y + 1, gz)) return null;
    return y;
  }

  private spawnAround(p: { x: number; z: number; id: number }, near: Monster[]): void {
    const night = this.sim.clock.isNight;
    const cap = night ? 9 : 5;
    if (near.filter((m) => Math.hypot(m.x - p.x, m.z - p.z) < CULL).length >= cap) return;
    const n = Math.floor(this.sim.time) * 31 + p.id * 7 + near.length;
    const a = hash2(n, 1, this.sim.seed) * Math.PI * 2;
    const r = SPAWN_MIN + hash2(n, 2, this.sim.seed) * (SPAWN_MAX - SPAWN_MIN);
    const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    if (!night && hash2(n, 3, this.sim.seed) > 0.5) return; // 낮에는 드물게
    if (this.safe(x, z)) return;
    const y = this.ground(x, z);
    if (y === null) return;
    const list = monstersOf(landBiomeAt(this.sim.seed, x, z));
    if (!list.length) return;
    const total = list.reduce((s, d) => s + d.weight, 0);
    let pick = hash2(n, 4, this.sim.seed) * total;
    const def = list.find((d) => (pick -= d.weight) < 0) ?? list[0];
    this.spawnAt(def.id, x, y, z);
  }

  private lairs(): void {
    const day = this.sim.clock.day;
    for (const p of this.sim.players) {
      if (p.dead) continue;
      for (const s of this.sim.gen.sites('lair', p.x - LAIR_WAKE, p.z - LAIR_WAKE, p.x + LAIR_WAKE, p.z + LAIR_WAKE)) {
        if (this.bosses.has(s.key) || Math.hypot(s.x - p.x, s.z - p.z) > LAIR_WAKE) continue;
        const kind = BOSS_OF[s.biome];
        const gone = this.slain.get(s.key);
        if (gone !== undefined && day - gone < (MONSTERS[kind].boss?.respawnDays ?? 3)) continue;
        const b = this.spawnAt(kind, s.x + 0.5, s.y, s.z + 0.5);
        b.site = s.key;
        this.bosses.set(s.key, b.id);
        this.sim.events.push(p.id, `${b.def.name}이(가) 모습을 드러냈다`, 'bad');
      }
    }
    for (const [key, id] of this.bosses) {
      const b = this.sim.entities.get(id);
      if (!b || b.removed) this.bosses.delete(key);
      else if (!this.sim.players.some((p) => !p.dead && Math.hypot(p.x - b.x, p.z - b.z) < LAIR_SLEEP)) {
        b.removed = true;
        this.bosses.delete(key);
      }
    }
  }

  private dungeons(): void {
    const day = this.sim.clock.day;
    for (const p of this.sim.players) {
      if (p.dead) continue;
      for (const s of this.sim.gen.sites('dungeon', p.x - DUNGEON_WAKE, p.z - DUNGEON_WAKE, p.x + DUNGEON_WAKE, p.z + DUNGEON_WAKE)) {
        const last = this.filled.get(s.key);
        if (Math.hypot(s.x - p.x, s.z - p.z) > DUNGEON_WAKE || (last !== undefined && day - last < 2)) continue;
        this.filled.set(s.key, day);
        const list = monstersOf(s.biome);
        if (!list.length) continue;
        for (let i = 0; i < 5; i++) {
          const a = hash2(i, day, this.sim.seed + 9) * Math.PI * 2;
          const x = s.x + Math.cos(a) * 6, z = s.z + Math.sin(a) * 6;
          const y = this.ground(x, z);
          if (y !== null) this.spawnAt(list[i % list.length].id, x, y, z);
        }
      }
    }
  }

  /** 보스가 쓰러졌다: 쓰러진 날을 기록하고 근처 플레이어에게 알린다 */
  onDeath(m: Monster): void {
    if (!m.site) return;
    this.slain.set(m.site, this.sim.clock.day);
    this.bosses.delete(m.site);
    for (const p of this.sim.players) if (Math.hypot(p.x - m.x, p.z - m.z) < 120) this.sim.events.push(p.id, `${m.def.name}을(를) 쓰러뜨렸다!`, 'good');
  }

  snapshot(): { slain: Record<string, number>; filled: Record<string, number> } {
    return { slain: Object.fromEntries(this.slain), filled: Object.fromEntries(this.filled) };
  }

  restore(s: { slain?: Record<string, number>; filled?: Record<string, number> } | undefined): void {
    this.slain.clear();
    this.filled.clear();
    for (const [k, v] of Object.entries(s?.slain ?? {})) this.slain.set(k, v);
    for (const [k, v] of Object.entries(s?.filled ?? {})) this.filled.set(k, v);
  }
}
