/**
 * CrewMember — 선원. 플레이어가 고용해서 배 위에서 일한다 (배 위의 좌표는 선박 로컬).
 * 자리(station)가 정해지면 갑판 길을 따라 걸어가서 그 자리의 일을 한다: 키를 돌리고, 돛 줄을 당기고, 노를 젓고, 닻을 올린다.
 * 지침은 CrewSystem 이 정하고, 선원은 사람처럼 정해진 속도로만 움직인다.
 * 일이 없으면 갑판에서 가만히 서 있다. 배가 사라지면 함께 사라진다.
 */
import type { EntityContext, EntitySnapshot } from './entity';
import { defineEntityType } from './entityRegistry';
import { LivingEntity } from './livingEntity';
import { DeckNav, type Cell } from '../ships/deckNav';
import { stationsOf } from '../ships/shipStations';
import type { Sim } from '../sim';
import { CrewCombat } from './crewCombat';
import { Item } from '../gameplay/content/itemIds';
import { hash2 } from '../core/noise';
import { isNavyTeam, isPirateTeam } from '../combat/teams';
import type { Ranged } from '../systems/seaFleet';

const WALK = 1.7; // m/s
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const TURN = 7;

export interface CrewLook {
  skin: number;
  shirt: number;
  pants: number;
  hat?: number;
  hair?: number;
  /** 복장 모양: 'pirate' | 'pirate_n' | 'navy' | 'merchant' | 'crew' (client/render/entities/humanoidModel.ts) */
  style?: string;
}

export class CrewMember extends LivingEntity {
  readonly type = 'crew';
  /** 이 선원이 원래 속한 배 (승선해 다른 배에 가 있어도 그대로). 0 = 없음 */
  home = 0;
  /** 지금 맡은 자리 id ('helm' | 'sail:3' | 'oar:x,y,z' | 'anchor') */
  station: string | null = null;
  /** 원거리 무기: 없음(칼만), 활, 총. 해적과 해군 선원은 배를 만들 때 정해진다 */
  ranged: Ranged = 'gun';
  private path: Cell[] | null = null;
  private pathGoal = '';
  private stuckT = 0;
  private lastX = 0;
  private lastZ = 0;
  private readonly fight = new CrewCombat(this);

  constructor(
    id: number,
    /** 고용한 플레이어 id */
    readonly owner: number,
    ship: number,
    name: string,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    team = 'player',
  ) {
    super(id, x, y, z, yaw, ship, name);
    this.home = ship;
    this.team = team;
    this.maxHealth = this.health = 70;
    this.lastX = x;
    this.lastZ = z;
  }

  /** 모습 색: 같은 편은 같은 옷 */
  get look(): CrewLook {
    if (this.team === 'pirate') return { skin: 0xc79a74, shirt: 0x7a2a2a, pants: 0x2a2a30, hat: 0x1d1d22, style: 'pirate' };
    if (this.team === 'pirate_n') return { skin: 0xc79a74, shirt: 0xb89a62, pants: 0x3a3226, hat: 0xb98a3e, style: 'pirate_n' };
    if (isNavyTeam(this.team)) return { skin: 0xd9a37a, shirt: 0x2f5fb0, pants: 0xe8e8ee, hat: 0xf2f2f6, style: 'navy' };
    if (this.team === 'merchant') return { skin: 0xd9a37a, shirt: 0x8a6a3a, pants: 0x4a3b2a, hat: 0xd8c9a0, style: 'merchant' };
    return { skin: 0xd9a37a, shirt: 0x2f7a6a, pants: 0x3a3a46, hat: 0xb83a3a, style: 'crew' };
  }

  /** 죽으면 해적은 전리품(금화·탄약)을 떨어뜨린다 */
  protected onDeath(sim: Sim): void {
    this.removed = true;
    if (this.team === 'merchant') {
      const w = this.worldPos(sim);
      sim.spawnDrop(Item.Coin, 5 + Math.floor(hash2(this.id, 5, sim.seed) * 15), w.x, w.y + 1, w.z, 0.3, 1.6, 0.2);
      if (hash2(this.id, 9, sim.seed) < 0.5) sim.spawnDrop(Item.SmokedFish, 2, w.x, w.y + 1, w.z, -0.2, 1.5, 0.3);
    }
    if (isNavyTeam(this.team)) {
      const w = this.worldPos(sim);
      sim.spawnDrop(Item.Coin, 6 + Math.floor(hash2(this.id, 5, sim.seed) * 18), w.x, w.y + 1, w.z, 0.3, 1.6, 0.2);
      if (hash2(this.id, 6, sim.seed) < 0.4) sim.spawnDrop(Item.Bullet, 3 + Math.floor(hash2(this.id, 7, sim.seed) * 6), w.x, w.y + 1, w.z, -0.3, 1.6, 0.3);
    }
    if (isPirateTeam(this.team)) {
      const w = this.worldPos(sim);
      const n = Math.floor(8 + hash2(this.id, 5, sim.seed) * 30);
      sim.spawnDrop(Item.Coin, n, w.x, w.y + 1, w.z, 0.4, 1.8, 0.2);
      if (hash2(this.id, 6, sim.seed) < 0.6) sim.spawnDrop(Item.Bullet, 4 + Math.floor(hash2(this.id, 7, sim.seed) * 8), w.x, w.y + 1, w.z, -0.3, 1.6, 0.3);
      if (hash2(this.id, 10, sim.seed) < 0.18) sim.spawnDrop(Item.TreasureMap, 1, w.x, w.y + 1, w.z, 0.2, 1.4, 0.1);
      if (hash2(this.id, 8, sim.seed) < 0.35) sim.spawnDrop(Item.Gunpowder, 2, w.x, w.y + 1, w.z, 0.1, 1.5, -0.4);
    }
    if (this.owner) sim.events.push(this.owner, `${this.name} 선원이 쓰러졌다`, 'bad');
  }

  describe(): string | null {
    const role = this.station ? STATION_NAME[this.station.split(':')[0]] ?? '' : '대기';
    const kind = this.team === 'pirate' ? '적대 해적' : this.team === 'pirate_n' ? '해적' : isNavyTeam(this.team) ? '해군' : '선원';
    return `${this.name} · ${kind} (${role})${this.healthText()}`;
  }

  /** 맞으면 그 배가 반응한다: 중립 해적은 반격하고, 해군은 플레이어가 때렸으면 적대가 된다 */
  protected onHurt(sim: Sim, byTeam: string): void {
    if (this.home) sim.traffic.provoke(this.home, byTeam, this.lastHitBy);
  }

  private cell(): Cell {
    return [Math.floor(this.x), Math.floor(this.y + 0.05), Math.floor(this.z)];
  }

  update(dt: number, ctx: EntityContext): void {
    const sim = ctx.sim;
    const ship = sim.getShip(this.ship);
    if (!ship) {
      this.removed = true;
      return;
    }
    if (this.dead) return;
    // 전투: 적이 가까우면 자리보다 싸움이 먼저다
    this.action = 'none';
    if (this.fight.update(dt, ctx, ship)) return;
    const st = this.station ? stationsOf(ship).find((s) => s.id === this.station) : undefined;
    if (this.station && !st) this.station = null; // 자리가 없어졌다 (블록이 부서졌다)
    const goal = st?.stand ?? this.restCell(sim, ship);
    const arrived = this.walkTo(ctx, ship, goal, dt);
    if (arrived && st) {
      // 자리를 바라보고 일한다
      const yaw = Math.atan2(-(st.look[0] - this.x), -(st.look[1] - this.z));
      this.yaw = wrap(this.yaw + Math.max(-TURN * dt, Math.min(TURN * dt, wrap(yaw - this.yaw))));
      this.action = sim.crew.operate(this, ship, st, dt);
    }
  }

  /** 일이 없을 때 서 있는 곳: 조타륜 근처 */
  private restCell(sim: Sim, ship: ReturnType<Sim['getShip']> & object): Cell {
    const helm = stationsOf(ship).find((s) => s.kind === 'helm');
    if (helm) {
      const n = sim.crew.restSpot(ship, this.id, helm.stand);
      if (n) return n;
    }
    return this.cell();
  }

  /** goal 칸까지 갑판 길을 걷는다. 도착했으면 true */
  moveTo(ctx: EntityContext, ship: NonNullable<ReturnType<Sim['getShip']>>, goal: Cell, dt: number): boolean {
    return this.walkTo(ctx, ship, goal, dt);
  }

  private walkTo(ctx: EntityContext, ship: NonNullable<ReturnType<Sim['getShip']>>, goal: Cell, dt: number): boolean {
    const here = this.cell();
    const key = goal.join(',');
    if (here[0] === goal[0] && here[2] === goal[2] && Math.abs(here[1] - goal[1]) <= 1) {
      // 칸 중심으로 살짝 다가선다
      const dx = goal[0] + 0.5 - this.x, dz = goal[2] + 0.5 - this.z;
      const d = Math.hypot(dx, dz);
      ctx.body.step(this, dt, d > 0.12 ? (dx / d) * 0.8 : 0, d > 0.12 ? (dz / d) * 0.8 : 0);
      this.path = null;
      return true;
    }
    if (!this.path || this.pathGoal !== key || this.stuckT > 1.2) {
      this.path = new DeckNav(ship).path(here, goal);
      this.pathGoal = key;
      this.stuckT = 0;
      if (!this.path) {
        ctx.body.step(this, dt, 0, 0);
        return false;
      }
    }
    // 다음 길목 칸 중심을 향해 걷는다
    while (this.path.length) {
      const w = this.path[0];
      if (Math.hypot(w[0] + 0.5 - this.x, w[2] + 0.5 - this.z) < 0.3 && Math.abs(w[1] - this.y) < 1.3) this.path.shift();
      else break;
    }
    const w = this.path[0];
    if (!w) {
      ctx.body.step(this, dt, 0, 0);
      return false;
    }
    const dx = w[0] + 0.5 - this.x, dz = w[2] + 0.5 - this.z;
    const d = Math.hypot(dx, dz) || 1;
    ctx.body.step(this, dt, (dx / d) * WALK, (dz / d) * WALK);
    const face = Math.atan2(-dx, -dz);
    this.yaw = wrap(this.yaw + Math.max(-TURN * dt, Math.min(TURN * dt, wrap(face - this.yaw))));
    // 한참 못 움직이면 길을 다시 찾는다
    if (Math.hypot(this.x - this.lastX, this.z - this.lastZ) < WALK * dt * 0.2) this.stuckT += dt;
    else this.stuckT = 0;
    this.lastX = this.x;
    this.lastZ = this.z;
    return false;
  }

  snapshot(): CrewSnapshot {
    return { ...super.snapshot(), owner: this.owner, station: this.station, home: this.home, ranged: this.ranged };
  }

  static from(s: CrewSnapshot): CrewMember {
    const c = new CrewMember(s.id, s.owner, s.ship, s.name, s.x, s.y, s.z, s.yaw, typeof s.team === 'string' ? s.team : 'player');
    c.restoreLiving(s);
    c.home = typeof s.home === 'number' ? s.home : s.ship;
    if (s.ranged) c.ranged = s.ranged;
    return c;
  }
}

export interface CrewSnapshot extends EntitySnapshot {
  owner: number;
  station: string | null;
  home?: number;
  ranged?: Ranged;
}

const STATION_NAME: Record<string, string> = { helm: '조타', sail: '돛', oar: '노', anchor: '닻' };

defineEntityType('crew', (s) => CrewMember.from(s as CrewSnapshot));
