/**
 * Monster — 육지의 적대 생물(일반 몬스터와 보스). 알아챈 플레이어를 쫓다가 거리와 쿨다운이 맞는 공격 패턴을 골라 쓴다.
 * 종류와 패턴은 monsterDefs.ts 의 표를 따른다. 공격은 준비(wind) → 실행(act) → 마무리(rec)로 진행하고,
 * 준비 동안 몸짓으로 미리 알리며 마무리는 빈틈이다. 지금 하는 공격은 스냅샷의 act("종류:단계")로 접속자 화면에 간다 (모델이 몸짓을 정한다).
 * 몬스터는 저장하지 않는다 (MonsterSystem 이 플레이어 근처에서 만들고 멀어지면 치운다). 보스만 BossSystem 이 기억한다.
 */
import { hash2 } from '../core/noise';
import type { Sim } from '../sim';
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { LivingEntity } from './livingEntity';
import { createAttack } from './attacks';
import type { MonsterAttack, Target } from './attacks/monsterAttack';
import { MONSTERS, type MonsterDef } from './monsterDefs';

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
  private mode: 'idle' | 'wander' | 'chase' = 'idle';
  /** 지금 하는 공격과 단계, 단계가 시작된 뒤 지난 시간 */
  private atk: MonsterAttack | null = null;
  private ph: '' | 'wind' | 'act' | 'rec' = '';
  private phT = 0;
  /** 공격마다 남은 쿨다운 */
  private readonly cds: number[];
  /** 쫓는데 앞으로 못 나아간 시간, 그리고 뛰어 넘기 남은 시간 (구덩이나 턱에 갇혔을 때 뛰어 빠져나온다) */
  private stuck = 0;
  private hop = 0;
  /** 이 개체를 부른 보스의 id (졸개가 아니면 0) */
  master = 0;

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
    // 멀리서 쓰는 공격(돌진, 던지기)은 알아채자마자 쓰고, 가까이서 쓰는 공격은 조금 뒤에 쓴다
    this.cds = d.attacks.map((a) => (a.min >= 3 ? 0.3 : 0.8 + hash2(id, 9, seed) * 1.5));
    this.heading = hash2(id, 5, seed) * Math.PI * 2;
  }

  get isBoss(): boolean {
    return !!this.def.boss;
  }

  snapshot(): EntitySnapshot {
    return { ...super.snapshot(), kind: this.def.id, site: this.site, act: this.atk && this.ph ? `${this.atk.def.kind}:${this.ph}` : '' };
  }

  /** 접속자 화면용: 호스트가 보낸 모습으로 되살린다 */
  static from(s: EntitySnapshot, sim: Sim): Monster {
    const kind = typeof s.kind === 'string' && MONSTERS[s.kind] ? s.kind : 'slime';
    const m = new Monster(s.id, s.x, s.y, s.z, kind, sim.seed);
    m.yaw = s.yaw;
    m.site = typeof s.site === 'string' ? s.site : '';
    m.action = typeof s.act === 'string' && s.act ? s.act : 'none';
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

  private nearestPlayer(sim: Sim): Target | null {
    let best: Target | null = null;
    for (const p of sim.players) {
      if (p.dead) continue;
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (Math.abs(p.y - this.y) < 8 && (!best || d < best.d)) best = { p, d };
    }
    return best;
  }

  /** 체력이 반 이하인 보스는 격해져서 준비가 빠르고 쿨다운이 짧다 */
  private get fury(): number {
    return this.isBoss && this.health < this.maxHealth * 0.5 ? 0.75 : 1;
  }

  private turn(want: number, dt: number, rate = 4): void {
    this.yaw = wrap(this.yaw + Math.max(-rate * dt, Math.min(rate * dt, wrap(want - this.yaw))));
  }

  update(dt: number, ctx: EntityContext): void {
    const sim = ctx.sim;
    const d = this.def;
    for (let i = 0; i < this.cds.length; i++) this.cds[i] = Math.max(0, this.cds[i] - dt);
    this.speed = 0;
    if (this.knocked(dt, (vx, vz) => ctx.body.step(this, dt, vx, vz))) {
      if (this.ph === 'wind') this.endAttack(false); // 맞아서 밀리면 준비하던 공격이 끊긴다 (돌진·도약 중은 그대로)
      return;
    }
    const np = this.nearestPlayer(sim);
    if (this.atk) {
      this.runAttack(dt, ctx, np);
      this.action = this.ph ? `${this.atk.def.kind}:${this.ph}` : 'none';
      return;
    }
    this.action = 'none';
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
      const stay = d.keep ?? d.reach * 0.8;
      sp = np.d > stay ? d.speed : d.keep && np.d < d.keep * 0.6 ? -d.speed * 0.6 : 0; // 원거리형은 가까워지면 물러선다
      const pick = this.chooseAttack(sim, np);
      if (pick >= 0) {
        this.begin(pick);
        return;
      }
      if (d.shape === 'blob' && Math.floor(sim.time * 1.6 + this.id) % 2 === 0) sp *= 0.25; // 슬라임은 튀어 오르며 나아간다
    } else if (this.mode === 'wander') {
      want = this.heading;
      sp = d.speed * 0.3;
    }
    if (this.hop > 0) {
      this.hop -= dt;
      sp = d.speed * 1.6;
    }
    if (sp !== 0) this.turn(sp < 0 ? want + Math.PI : want, dt);
    this.speed = Math.abs(sp);
    const x0 = this.x, z0 = this.z;
    ctx.body.step(this, dt, -Math.sin(this.yaw) * sp, -Math.cos(this.yaw) * sp);
    this.escapeIfStuck(dt, sp, Math.hypot(this.x - x0, this.z - z0));
  }

  /** 가려는데 계속 제자리면 위로 뛰어올라 앞으로 넘어간다 */
  private escapeIfStuck(dt: number, sp: number, moved: number): void {
    if (this.mode !== 'chase' || sp <= 0 || this.hop > 0 || moved > sp * dt * 0.3) {
      this.stuck = 0;
      return;
    }
    this.stuck += dt;
    if (this.stuck < 1) return;
    this.stuck = 0;
    this.hop = 0.9;
    this.y += 0.15;
    this.vy = 8.5;
  }

  /** 지금 쓸 수 있는 공격(거리 안, 쿨다운 끝) 중 하나를 고른다. 없으면 -1 */
  private chooseAttack(sim: Sim, np: Target): number {
    const ok: number[] = [];
    this.def.attacks.forEach((a, i) => {
      if (this.cds[i] <= 0 && np.d >= a.min && np.d <= a.max && Math.abs(np.p.y - this.y) < this.def.height + 2.5) ok.push(i);
    });
    if (!ok.length) return -1;
    return ok[Math.floor(hash2(this.id, Math.floor(sim.time * 4), sim.seed + 5) * ok.length)];
  }

  private begin(i: number): void {
    const def = this.def.attacks[i];
    this.atk = createAttack(def, this);
    this.cds[i] = def.cd * this.fury;
    this.ph = 'wind';
    this.phT = 0;
  }

  private endAttack(cool = true): void {
    this.atk = null;
    this.ph = '';
    this.phT = 0;
    this.action = 'none';
    if (cool) this.think = 0.2;
  }

  private face(np: Target | null, dt: number, rate = 6): void {
    if (np) this.turn(Math.atan2(-(np.p.x - this.x), -(np.p.z - this.z)), dt, rate);
  }

  /** 공격 한 단계씩 진행한다 */
  private runAttack(dt: number, ctx: EntityContext, np: Target | null): void {
    const atk = this.atk!;
    const a = atk.def;
    this.phT += dt;
    if (this.ph === 'wind') {
      this.face(np, dt, atk.turnRate);
      ctx.body.step(this, dt, 0, 0); // 제자리에서 힘을 모은다 (중력은 받는다)
      if (this.phT >= a.wind * this.fury) {
        this.ph = 'act';
        this.phT = 0;
        atk.fire(ctx, np);
      }
      return;
    }
    if (this.ph === 'act') {
      if (atk.step(dt, ctx, np)) {
        this.ph = 'rec';
        this.phT = 0;
      }
      return;
    }
    // 마무리: 빈틈 (돌진이 벽에 막혀 어지러우면 더 길다)
    ctx.body.step(this, dt, 0, 0);
    if (this.phT >= a.rec * atk.recoverScale) this.endAttack();
  }

  /** 이 개체가 부른 졸개 중 살아 있는 수 */
  minionCount(sim: Sim): number {
    return sim.entities.ofType(Monster).filter((m) => m.master === this.id && !m.removed).length;
  }
}

defineEntityType('monster', (s, sim) => Monster.from(s, sim));
