/**
 * Monster — 육지의 적대 생물(일반 몬스터와 보스). 알아챈 플레이어를 쫓다가 거리와 쿨다운이 맞는 공격 패턴을 골라 쓴다.
 * 종류와 패턴은 monsterDefs.ts 의 표를 따른다. 공격은 준비(wind) → 실행(act) → 마무리(rec)로 진행하고,
 * 준비 동안 몸짓으로 미리 알리며 마무리는 빈틈이다. 지금 하는 공격은 스냅샷의 act("종류:단계")로 접속자 화면에 간다 (모델이 몸짓을 정한다).
 * 몬스터는 저장하지 않는다 (MonsterSystem 이 플레이어 근처에서 만들고 멀어지면 치운다). 보스만 BossSystem 이 기억한다.
 */
import { hash2 } from '../core/noise';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { LivingEntity } from './livingEntity';
import { MONSTERS, type AttackDef, type MonsterDef } from './monsterDefs';
import { blink, fanShot, hurtPlayer, lobRock, meteors, ripBlock, shockwave, strikeCone } from '../systems/monsterAttacks';
import { MINION_OF } from './monsterDefs';

/** 가장 가까운 플레이어와 거리 */
type Near = { p: PlayerState; d: number };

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
  private atk: AttackDef | null = null;
  private ph: '' | 'wind' | 'act' | 'rec' = '';
  private phT = 0;
  /** 공격마다 남은 쿨다운 */
  private readonly cds: number[];
  /** 실행 단계에 정한 방향(돌진)과 도약 속도, 막혀서 어지러운 중인가 */
  private dashYaw = 0;
  private leapVx = 0;
  private leapVz = 0;
  private dazed = false;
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
    return { ...super.snapshot(), kind: this.def.id, site: this.site, act: this.atk && this.ph ? `${this.atk.kind}:${this.ph}` : '' };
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

  private nearestPlayer(sim: Sim): Near | null {
    let best: Near | null = null;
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
      this.action = this.ph ? `${this.atk.kind}:${this.ph}` : 'none';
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
    if (sp !== 0) this.turn(sp < 0 ? want + Math.PI : want, dt);
    this.speed = Math.abs(sp);
    ctx.body.step(this, dt, -Math.sin(this.yaw) * sp, -Math.cos(this.yaw) * sp);
  }

  /** 지금 쓸 수 있는 공격(거리 안, 쿨다운 끝) 중 하나를 고른다. 없으면 -1 */
  private chooseAttack(sim: Sim, np: Near): number {
    const ok: number[] = [];
    this.def.attacks.forEach((a, i) => {
      if (this.cds[i] <= 0 && np.d >= a.min && np.d <= a.max && Math.abs(np.p.y - this.y) < this.def.height + 2.5) ok.push(i);
    });
    if (!ok.length) return -1;
    return ok[Math.floor(hash2(this.id, Math.floor(sim.time * 4), sim.seed + 5) * ok.length)];
  }

  private begin(i: number): void {
    this.atk = this.def.attacks[i];
    this.cds[i] = this.atk.cd * this.fury;
    this.ph = 'wind';
    this.phT = 0;
    this.dazed = false;
  }

  private endAttack(cool = true): void {
    this.atk = null;
    this.ph = '';
    this.phT = 0;
    this.action = 'none';
    if (cool) this.think = 0.2;
  }

  private face(np: Near | null, dt: number, rate = 6): void {
    if (np) this.turn(Math.atan2(-(np.p.x - this.x), -(np.p.z - this.z)), dt, rate);
  }

  /** 공격 한 단계씩 진행한다 */
  private runAttack(dt: number, ctx: EntityContext, np: Near | null): void {
    const a = this.atk!;
    const f = this.fury;
    this.phT += dt;
    if (this.ph === 'wind') {
      this.face(np, dt, a.kind === 'charge' ? 8 : 6);
      ctx.body.step(this, dt, 0, 0); // 제자리에서 힘을 모은다 (중력은 받는다)
      if (this.phT >= a.wind * f) {
        this.ph = 'act';
        this.phT = 0;
        this.act(ctx, np);
      }
      return;
    }
    if (this.ph === 'act') {
      if (this.moveAct(dt, ctx, np)) {
        this.ph = 'rec';
        this.phT = 0;
      }
      return;
    }
    // 마무리: 빈틈 (돌진이 벽에 막혀 어지러우면 더 길다)
    ctx.body.step(this, dt, 0, 0);
    if (this.phT >= a.rec * (this.dazed ? 2 : 1)) this.endAttack();
  }

  /** 실행 단계가 시작되는 순간 한 번 하는 일 */
  private act(ctx: EntityContext, np: Near | null): void {
    const sim = ctx.sim;
    const a = this.atk!;
    const d = this.def;
    const dmg = d.damage * a.dmg;
    const p = np?.p;
    switch (a.kind) {
      case 'bite':
        strikeCone(this, sim, a.max, 80, dmg, 3);
        break;
      case 'thrust':
        strikeCone(this, sim, a.max, 50, dmg, 6);
        break;
      case 'swing':
        if (strikeCone(this, sim, a.max, a.radius ?? 100, dmg, 7)) sim.effects.push('hit', this.x - Math.sin(this.yaw) * 1.5, this.y + 1, this.z - Math.cos(this.yaw) * 1.5, 1);
        break;
      case 'slam':
        shockwave(sim, this.x, this.y, this.z, a.radius ?? 4, dmg, d.name);
        break;
      case 'leap': {
        // 도약: 목표 지점까지 공중에 떠 있는 시간(약 0.8초)에 맞춰 날아간다
        const dx = p ? p.x - this.x : -Math.sin(this.yaw) * 3, dz = p ? p.z - this.z : -Math.cos(this.yaw) * 3;
        const dist = Math.min(Math.hypot(dx, dz), a.max + 1), l = Math.hypot(dx, dz) || 1;
        this.leapVx = (dx / l) * (dist / 0.8);
        this.leapVz = (dz / l) * (dist / 0.8);
        this.y += 0.15;
        this.vy = 7.2;
        break;
      }
      case 'charge':
        this.dashYaw = this.yaw;
        break;
      case 'throw':
      case 'rip': {
        if (!p) break;
        const n = a.n ?? 1;
        for (let i = 0; i < n; i++) {
          const hex = a.kind === 'rip' ? ripBlock(this, sim) : 0x7a7a80;
          const side = (i - (n - 1) / 2) * 2.2; // 여러 개는 옆으로 퍼뜨려 던진다
          const sx = -Math.cos(this.yaw) * side * 0.4, sz = Math.sin(this.yaw) * side * 0.4;
          lobRock(this, sim, { x: this.x + sx - Math.sin(this.yaw), y: this.y + d.height * 0.8, z: this.z + sz - Math.cos(this.yaw) }, { x: p.x - sz * 2.5, y: p.y + 0.8, z: p.z + sx * 2.5 }, hex, dmg, 0.5);
        }
        break;
      }
      case 'shoot':
        if (p) fanShot(this, sim, p, 1, 0, dmg);
        break;
      case 'fan':
        if (p) fanShot(this, sim, p, a.n ?? 5, 0.9, dmg);
        break;
      case 'summon': {
        const kind = MINION_OF[d.id];
        const have = sim.entities.ofType(Monster).filter((m) => m.master === this.id && !m.removed).length;
        for (let i = 0; kind && i < (a.n ?? 2) && have + i < 4; i++) {
          const ang = hash2(this.id, i + Math.floor(sim.time), sim.seed) * Math.PI * 2;
          const x = this.x + Math.cos(ang) * 3, z = this.z + Math.sin(ang) * 3;
          const m = sim.monsters.spawnAt(kind, x, sim.gen.surfaceAt(Math.floor(x), Math.floor(z)) + 1, z);
          m.master = this.id;
          sim.effects.push('smoke', x, m.y + 0.5, z, 1);
        }
        break;
      }
      case 'meteor':
        if (p) meteors(this, sim, p, a.n ?? 3, dmg);
        break;
      case 'blink':
        if (p) blink(this, sim, p);
        break;
    }
  }

  /** 실행 단계 동안 매 틱 하는 일. 끝났으면 true */
  private moveAct(dt: number, ctx: EntityContext, np: Near | null): boolean {
    const sim = ctx.sim;
    const a = this.atk!;
    const dmg = this.def.damage * a.dmg;
    if (a.kind === 'leap') {
      this.vx = this.leapVx;
      this.vz = this.leapVz;
      ctx.body.step(this, dt, this.leapVx, this.leapVz);
      this.speed = Math.hypot(this.leapVx, this.leapVz);
      const landed = this.phT > 0.25 && this.vy === 0;
      if (landed || this.phT > a.act + 1) {
        this.vx = this.vz = 0;
        const R = a.radius ?? 1.5;
        if (R >= 3) shockwave(sim, this.x, this.y, this.z, R, dmg, this.def.name); // 큰 놈은 착지가 충격파
        else if (np && Math.hypot(np.p.x - this.x, np.p.z - this.z) < R + 0.6 && Math.abs(np.p.y - this.y) < 2.5) hurtPlayer(sim, np.p, dmg, this.def.name, np.p.x - this.x, np.p.z - this.z, 4, 3);
        else sim.effects.push('smoke', this.x, this.y + 0.2, this.z, 0.6);
        return true;
      }
      return false;
    }
    if (a.kind === 'charge') {
      this.yaw = this.dashYaw;
      const sp = this.def.speed * 3.4;
      this.speed = sp;
      ctx.body.step(this, dt, -Math.sin(this.dashYaw) * sp, -Math.cos(this.dashYaw) * sp);
      for (const p of sim.players) {
        if (p.dead || Math.hypot(p.x - this.x, p.z - this.z) > this.def.width / 2 + 0.9 || Math.abs(p.y - this.y) > this.def.height + 1) continue;
        hurtPlayer(sim, p, dmg, this.def.name, -Math.sin(this.dashYaw), -Math.cos(this.dashYaw), 9, 4);
        return true; // 들이받으면 멈춘다
      }
      if (this.phT > 0.3 && Math.hypot(this.vx, this.vz) < sp * 0.35) {
        // 벽에 막혔다: 쿵 부딪히고 어지러워한다
        this.dazed = true;
        sim.effects.push('explosion', this.x - Math.sin(this.dashYaw), this.y + 0.8, this.z - Math.cos(this.dashYaw), 1.5);
        return true;
      }
      return this.phT >= a.act;
    }
    ctx.body.step(this, dt, 0, 0);
    return this.phT >= a.act;
  }
}

defineEntityType('monster', (s, sim) => Monster.from(s, sim));
