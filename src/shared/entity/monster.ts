/**
 * Monster — 육지의 적대 생물(일반 몬스터와 보스). 알아챈 플레이어를 쫓아 가까이 가면 문다.
 * 종류는 monsterDefs.ts 의 표를 따른다. 보스는 여기에 기술(내려찍기, 졸개 부르기, 돌진, 원거리 공격)이 더해진다.
 * 몬스터는 저장하지 않는다 (MonsterSystem 이 플레이어 근처에서 만들고 멀어지면 치운다). 보스만 BossSystem 이 기억한다.
 */
import { hash2 } from '../core/noise';
import type { Sim } from '../sim';
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { LivingEntity } from './livingEntity';
import { MINION_OF, MONSTERS, type MonsterDef } from './monsterDefs';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class Monster extends LivingEntity {
  readonly type = 'monster';
  readonly def: MonsterDef;
  /** 보스의 둥지 표식 (보스가 아니면 빈 문자열). 죽으면 BossSystem 이 이 표식으로 쓰러진 때를 기록한다 */
  site = '';
  /** 던전 시련에서 나온 몬스터의 던전 표식 (아니면 빈 문자열). 시련이 끝나기 전에는 치워지지 않는다 */
  trial = '';
  private heading: number;
  private think = 0;
  private atkCd = 0;
  private moveCd = 3;
  private mode: 'idle' | 'wander' | 'chase' = 'idle';
  /** 돌진하는 중이면 남은 시간과 방향 */
  private dash = 0;
  private dashYaw = 0;
  /** 이 보스가 부른 졸개 수 */
  private minions = 0;

  override get hitRadius(): number {
    return this.def.width / 2 + 0.2;
  }
  override get hitHeight(): number {
    return this.def.height + 0.1;
  }

  constructor(id: number, x: number, y: number, z: number, kind: string, seed: number) {
    const d = MONSTERS[kind];
    super(id, x, y, z, 0, 0, d.name);
    this.def = d;
    this.width = d.width;
    this.height = d.height;
    this.maxHealth = this.health = d.hp;
    this.bodyMass = 40 + d.hp * 0.8;
    this.hardness = d.boss ? 40 : 15;
    this.team = 'monster';
    this.persistent = false;
    this.heading = hash2(id, 5, seed) * Math.PI * 2;
  }

  get isBoss(): boolean {
    return !!this.def.boss;
  }

  snapshot(): EntitySnapshot {
    return { ...super.snapshot(), kind: this.def.id, site: this.site };
  }

  /** 접속자 화면용: 호스트가 보낸 모습으로 되살린다 */
  static from(s: EntitySnapshot, sim: Sim): Monster {
    const kind = typeof s.kind === 'string' && MONSTERS[s.kind] ? s.kind : 'slime';
    const m = new Monster(s.id, s.x, s.y, s.z, kind, sim.seed);
    m.yaw = s.yaw;
    m.site = typeof s.site === 'string' ? s.site : '';
    m.restoreLiving(s);
    return m;
  }

  /** 죽으면 드랍을 떨어뜨린다. 보스는 전용 재료가 꼭 나오고, 죽인 사람에게 알린다 */
  protected onDeath(sim: Sim): void {
    this.removed = true;
    const at = (item: number, n: number) => n > 0 && sim.spawnDrop(item, n, this.x + (hash2(item, this.id, sim.seed) - 0.5), this.y + 0.8, this.z + (hash2(item, this.id + 1, sim.seed) - 0.5), 0, 1.6, 0);
    const roll = (r: [number, number, number, number], k: number) => {
      if (hash2(this.id, k * 17 + r[0], sim.seed + Math.floor(sim.time * 10)) > r[3]) return;
      at(r[0], r[1] + Math.floor(hash2(this.id, k * 31 + r[0], sim.seed) * (r[2] - r[1] + 1)));
    };
    this.def.drops.forEach((r, i) => roll(r, i));
    this.def.boss?.loot.forEach((r, i) => roll(r, 100 + i));
    sim.monsters.onDeath(this);
  }

  private nearestPlayer(sim: Sim): { p: (typeof sim.players)[number]; d: number } | null {
    let best: { p: (typeof sim.players)[number]; d: number } | null = null;
    for (const p of sim.players) {
      if (p.dead) continue;
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (Math.abs(p.y - this.y) < 8 && (!best || d < best.d)) best = { p, d };
    }
    return best;
  }

  update(dt: number, ctx: EntityContext): void {
    const sim = ctx.sim;
    const d = this.def;
    this.atkCd = Math.max(0, this.atkCd - dt);
    this.speed = 0;
    if (this.knocked(dt, (vx, vz) => ctx.body.step(this, dt, vx, vz))) return;
    const np = this.nearestPlayer(sim);
    // 돌진 중: 정해진 방향으로 달리고, 닿으면 크게 문다
    if (this.dash > 0) {
      this.dash -= dt;
      this.speed = d.speed * 2.6;
      this.yaw = this.dashYaw;
      ctx.body.step(this, dt, -Math.sin(this.dashYaw) * this.speed, -Math.cos(this.dashYaw) * this.speed);
      if (np && np.d < d.reach + 0.6 && this.atkCd <= 0) this.bite(sim, np.p, 1.5);
      return;
    }
    this.think -= dt;
    if (this.think <= 0) {
      const n = Math.floor(sim.time * 2) + this.id * 13;
      this.think = 0.5 + hash2(n, this.id, sim.seed) * 0.6;
      const sees = np && np.d < d.sight * (sim.clock.isNight ? 1.15 : 1);
      if (sees || (this.isBoss && np && np.d < d.sight * 1.5)) this.mode = 'chase';
      else if (hash2(n, this.id + 1, sim.seed) < 0.4) {
        this.mode = 'wander';
        this.heading = hash2(n, this.id + 2, sim.seed) * Math.PI * 2;
      } else this.mode = 'idle';
    }
    let want = this.yaw;
    let sp = 0;
    if (this.mode === 'chase' && np) {
      want = Math.atan2(-(np.p.x - this.x), -(np.p.z - this.z));
      sp = d.speed;
      if (np.d < d.reach + 0.5) {
        sp = 0;
        if (this.atkCd <= 0 && Math.abs(np.p.y - this.y) < d.height + 1) this.bite(sim, np.p, 1);
      }
      if (this.isBoss) this.bossMoves(dt, sim, np, ctx);
      else if (d.shape === 'blob' && Math.floor(sim.time * 1.6 + this.id) % 2 === 0) sp *= 0.25; // 슬라임은 튀어 오르며 나아간다
    } else if (this.mode === 'wander') {
      want = this.heading;
      sp = d.speed * 0.3;
    }
    if (sp > 0) this.yaw = wrap(this.yaw + Math.max(-4 * dt, Math.min(4 * dt, wrap(want - this.yaw))));
    this.speed = sp;
    ctx.body.step(this, dt, -Math.sin(this.yaw) * sp, -Math.cos(this.yaw) * sp);
  }

  private bite(sim: Sim, p: (typeof sim.players)[number], mul: number): void {
    this.atkCd = this.def.cooldown;
    sim.vitals.damage(p, this.def.damage * mul, this.def.name);
    sim.effects.push('hit', p.x, p.y + 1, p.z, 1);
    sim.events.push(p.id, `${this.def.name}에게 맞았다 (체력 -${Math.ceil(this.def.damage * mul)})`, 'bad');
  }

  /** 보스 기술: 일정 간격마다 하나씩 쓴다 (내려찍기 = 둘레 폭발, 부르기 = 졸개, 돌진, 원거리 탄) */
  private bossMoves(dt: number, sim: Sim, np: { p: (typeof sim.players)[number]; d: number }, _ctx: EntityContext): void {
    const moves = this.def.boss!.moves;
    this.moveCd -= dt;
    if (this.moveCd > 0) return;
    this.moveCd = 5 + hash2(this.id, Math.floor(sim.time), sim.seed) * 3;
    const m = moves[Math.floor(hash2(this.id + 3, Math.floor(sim.time * 3), sim.seed) * moves.length)];
    if (m === 'slam') {
      sim.effects.push('explosion', this.x, this.y + 0.3, this.z, 3.5);
      for (const p of sim.players) {
        const d = Math.hypot(p.x - this.x, p.z - this.z);
        if (!p.dead && d < 5 && Math.abs(p.y - this.y) < 3) sim.vitals.damage(p, this.def.damage * 1.6 * (1 - d / 6), this.def.name);
      }
    } else if (m === 'summon') {
      const kind = MINION_OF[this.def.id];
      if (kind && this.minions < 4) {
        for (let i = 0; i < 2; i++) {
          const a = hash2(this.id, i + Math.floor(sim.time), sim.seed) * Math.PI * 2;
          const x = this.x + Math.cos(a) * 3, z = this.z + Math.sin(a) * 3;
          const y = sim.gen.surfaceAt(Math.floor(x), Math.floor(z)) + 1;
          sim.monsters.spawnAt(kind, x, y, z);
          this.minions++;
        }
      }
    } else if (m === 'charge') {
      this.dash = 0.9;
      this.dashYaw = Math.atan2(-(np.p.x - this.x), -(np.p.z - this.z));
    } else {
      const dx = np.p.x - this.x, dy = np.p.y + 1 - (this.y + this.def.height * 0.7), dz = np.p.z - this.z;
      const l = Math.hypot(dx, dy, dz) || 1;
      sim.combat.spawnBullet(this.def.damage * 0.9, 38, 0.02, 'monster', this.id, 0, 0, this.x, this.y + this.def.height * 0.7, this.z, dx / l, dy / l, dz / l);
    }
  }
}

defineEntityType('monster', (s, sim) => Monster.from(s, sim));
