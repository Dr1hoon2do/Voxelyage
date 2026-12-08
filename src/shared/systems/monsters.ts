/**
 * MonsterSystem — 육지 몬스터를 플레이어 근처에 풀고 멀어지면 치운다 (월드 생성 v4 부터).
 * 바이옴이 난이도를 정한다: 그 자리 바이옴에 사는 몬스터만 나온다. 밤에는 더 많이 나온다. 마을 둘레는 안전하다.
 * 보스는 바이옴 둥지(lair)에 산다: 플레이어가 가까이 오면 나타나고, 쓰러지면 정해진 게임 일수 뒤에 다시 나온다 (쓰러진 날은 저장).
 * 던전은 시련형이다: 던전 핵을 건드리면 몬스터가 두 물결로 몰려나오고, 모두 쓰러뜨리면 보상을 받는다
 * (그 던전을 처음 깬 사람은 후한 보상, 이후는 보통. 핵은 하루 뒤 다시 쓸 수 있다).
 */
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { Monster } from '../entity/monster';
import { BOSS_OF, MONSTERS, monstersOf } from '../entity/monsterDefs';
import type { Sim } from '../sim';
import { LAND_BIOMES, landBiomeAt, type LandBiomeId } from '../world/landBiomes';
import { Item } from '../gameplay/content/itemIds';
import type { PlayerState } from '../player';

export const VILLAGE_SAFE = 75; // 마을 중심에서 이 거리 안에는 몬스터가 나오지 않는다
const SPAWN_MIN = 22;
const SPAWN_MAX = 44;
const CULL = 90;
const LAIR_WAKE = 70; // 둥지에 이만큼 다가가면 보스가 나타난다
const LAIR_SLEEP = 160; // 이보다 멀어지면 보스는 둥지로 돌아간다 (체력은 처음으로)
const TRIAL_SIZE = 5; // 물결마다 나오는 몬스터 수
const TRIAL_WAVES = 2;
const TRIAL_RANGE = 45; // 이 안에 아무도 없으면 시련이 중단된다

export class MonsterSystem {
  /** 둥지 표식 -> 쓰러진 게임 일 */
  private readonly slain = new Map<string, number>();
  /** 던전 표식 -> 이 날부터 다시 시련을 할 수 있다 */
  private readonly ready = new Map<string, number>();
  /** 시련 중인 던전: 몇 번째 물결, 남은 몬스터, 플레이어가 멀리 있은 초 */
  private readonly trials = new Map<string, { x: number; y: number; z: number; biome: LandBiomeId; wave: number; left: number; away: number }>();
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
      if (m.isBoss || m.trial) continue;
      if (!this.sim.players.some((p) => !p.dead && Math.hypot(p.x - m.x, p.z - m.z) < CULL)) m.removed = true;
    }
    for (const p of this.sim.players) if (!p.dead) this.spawnAround(p, mobs.filter((m) => !m.removed && !m.isBoss));
    if (this.slow % 2 === 0) {
      this.lairs();
      this.watchTrials();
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

  /** 던전 핵을 건드렸다: 시련 시작, 진행 상황, 식는 중 안내 */
  useCore(p: PlayerState, x: number, z: number): { ok: boolean; text: string } {
    const day = this.sim.clock.day;
    const site = this.sim.gen.sites('dungeon', x - 3, z - 3, x + 3, z + 3).find((d) => Math.hypot(d.x - x, d.z - z) < 3);
    if (!site) return { ok: false, text: '핵이 반응하지 않는다' };
    const t = this.trials.get(site.key);
    if (t) return { ok: true, text: `시련 진행 중: ${t.wave}번째 물결, 몬스터 ${t.left}마리 남음` };
    const ready = this.ready.get(site.key) ?? 0;
    if (day < ready) return { ok: false, text: `핵이 식어 있다 (${ready - day}일 뒤)` };
    this.trials.set(site.key, { x: site.x, y: site.y, z: site.z, biome: site.biome, wave: 0, left: 0, away: 0 });
    this.nextWave(site.key);
    this.sim.events.push(p.id, '시련이 시작되었다! 몬스터를 모두 쓰러뜨려라', 'bad');
    return { ok: true, text: '시련이 시작되었다' };
  }

  private nextWave(key: string): void {
    const t = this.trials.get(key)!;
    t.wave++;
    const list = monstersOf(t.biome);
    for (let i = 0; i < TRIAL_SIZE; i++) {
      const a = (i / TRIAL_SIZE) * Math.PI * 2;
      const m = this.spawnAt(list[(i + t.wave) % list.length].id, t.x + Math.cos(a) * 7, t.y, t.z + Math.sin(a) * 7);
      m.trial = key;
      t.left++;
    }
  }

  /** 시련 중인 던전을 살핀다: 아무도 가까이 없으면 중단하고, 끝났으면 보상 */
  private watchTrials(): void {
    for (const [key, t] of this.trials) {
      if (this.sim.players.some((p) => !p.dead && Math.hypot(p.x - t.x, p.z - t.z) < TRIAL_RANGE)) t.away = 0;
      else if (++t.away >= 10) {
        for (const m of this.sim.entities.ofType(Monster)) if (m.trial === key) m.removed = true;
        this.trials.delete(key);
      }
    }
  }

  private reward(key: string, t: { x: number; z: number; biome: LandBiomeId }): void {
    const tier = LAND_BIOMES[t.biome].tier;
    const mat = monstersOf(t.biome)[0].drops[0][0];
    for (const p of this.sim.players) {
      if (p.dead || Math.hypot(p.x - t.x, p.z - t.z) > TRIAL_RANGE) continue;
      const first = !this.sim.progress.of(p.id).dungeons.has(key);
      this.sim.progress.of(p.id).dungeons.add(key);
      // 처음 깼을 때는 후하게, 그다음부터는 보통으로
      const loot: [number, number][] = first
        ? [[Item.Coin, 150 + tier * 100], [mat, 8], [Item.IronIngot, 4 + tier * 2], [Item.TreasureMap, 1]]
        : [[Item.Coin, 40 + tier * 30], [mat, 3]];
      const inv = this.sim.inventoryOf(p);
      for (const [item, n] of loot) {
        const got = inv.add(item, n);
        if (got < n) this.sim.spawnDrop(item, n - got, p.x, p.y + 1, p.z, 0.2, 1.5, 0.2);
      }
      this.sim.events.push(p.id, first ? '시련 완료! 처음 깬 보상이 쏟아졌다' : '시련 완료! 보상을 받았다', 'good');
    }
  }

  /** 보스가 쓰러졌다: 쓰러진 날을 기록하고 근처 플레이어에게 알린다 */
  onDeath(m: Monster): void {
    const t = m.trial ? this.trials.get(m.trial) : undefined;
    if (t && --t.left <= 0) {
      if (t.wave < TRIAL_WAVES) this.nextWave(m.trial);
      else {
        this.trials.delete(m.trial);
        this.ready.set(m.trial, this.sim.clock.day + 1);
        this.reward(m.trial, t);
      }
    }
    if (!m.site) return;
    this.slain.set(m.site, this.sim.clock.day);
    this.bosses.delete(m.site);
    for (const p of this.sim.players) if (Math.hypot(p.x - m.x, p.z - m.z) < 120) this.sim.events.push(p.id, `${m.def.name}을(를) 쓰러뜨렸다!`, 'good');
  }

  snapshot(): { slain: Record<string, number>; ready: Record<string, number> } {
    return { slain: Object.fromEntries(this.slain), ready: Object.fromEntries(this.ready) };
  }

  restore(s: { slain?: Record<string, number>; ready?: Record<string, number> } | undefined): void {
    this.slain.clear();
    this.ready.clear();
    for (const [k, v] of Object.entries(s?.slain ?? {})) this.slain.set(k, v);
    for (const [k, v] of Object.entries(s?.ready ?? {})) this.ready.set(k, v);
  }
}
