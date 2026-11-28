/**
 * SeaTraffic — 바다 위의 NPC 배(상선과 해적선)를 세우고 움직이고 치운다.
 *
 *  상선(merchant): 선원 둘이 돛으로 먼 곳을 향해 항해한다. 해적이 가까우면 달아난다. 쓰러뜨리면 약간의 전리품.
 *  해적선(pirate): 선원 다섯에 대포 둘. 플레이어(의 배)를 알아채면 쫓아와서 대포를 쏘고, 가까워지면 건너와 칼부림을 건다(승선).
 *  해적을 다 쓰러뜨리면 배는 빈 배(전리품 상자 같은 더미를 남긴다)가 된다.
 * 배·선원은 보통 엔티티·선박으로 저장되고, 배의 종류만 여기서 따로 저장한다. 플레이어에서 멀어지면 치운다.
 * 선원의 자리 일은 CrewSystem 이 그대로 해 주므로, 여기서는 지침(목적지·사격)만 정한다.
 */
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { CrewMember } from '../entity/crewMember';
import { Item } from '../gameplay/content/itemIds';
import { DeckNav } from '../ships/deckNav';
import { gunTierFor, newShipGun } from '../ships/shipGun';
import { Ship } from '../ships/ship';
import { buildSloop } from '../ships/shipBuilder';
import { stationsOf } from '../ships/shipStations';
import type { Sim } from '../sim';
import { Block } from '../world/blocks';

/** 이 밝기(0 밤~1 낮) 아래를 밤으로 보고, 해저가 해수면 아래 이만큼 이상이면 깊은 바다로 본다 */
const PIRATE_NIGHT = 0.3;
const PIRATE_DEEP = 22;

export type TrafficKind = 'merchant' | 'pirate';

export interface TrafficSnapshot {
  ship: number;
  kind: TrafficKind;
  derelict: boolean;
}

const SPAWN_MIN = 230;
const SPAWN_MAX = 330;
const DESPAWN = 800;
const MAX_PER_PLAYER = 2;
const NOTICE_PIRATE = 420; // 해적이 플레이어를 알아채는 거리
const FIRE_RANGE = 105;
const BOARD_RANGE = 17;
const SPAWN_EVERY = 14; // 초
const THINK_EVERY = 0.6;

interface Rec {
  kind: TrafficKind;
  derelict: boolean;
  alerted: boolean;
  boardT: number;
  born: number;
}

export class SeaTraffic {
  /** 사용자 지정 월드 생성기를 쓰는 시험에서는 끈다 (직접 spawn 으로 부른다) */
  auto = true;
  private readonly recs = new Map<number, Rec>();
  private spawnT = 4;
  private thinkT = 0;
  private seq = 0;

  constructor(private readonly sim: Sim) {}

  kindOf(shipId: number): TrafficKind | null {
    return this.recs.get(shipId)?.kind ?? null;
  }

  isDerelict(shipId: number): boolean {
    return this.recs.get(shipId)?.derelict ?? false;
  }

  get count(): number {
    return this.recs.size;
  }

  update(dt: number): void {
    this.spawnT -= dt;
    this.thinkT -= dt;
    if (this.thinkT > 0 && this.spawnT > 0) return;
    if (this.thinkT <= 0) {
      this.thinkT = THINK_EVERY;
      this.think();
    }
    if (this.spawnT <= 0) {
      this.spawnT = SPAWN_EVERY;
      if (this.auto) this.maybeSpawn();
    }
  }

  /* ---------------- 생성 ---------------- */
  private maybeSpawn(): void {
    const sim = this.sim;
    for (const p of sim.players) {
      if (p.dead) continue;
      let near = 0;
      for (const [id] of this.recs) {
        const s = sim.getShip(id);
        if (s && Math.hypot(s.x - p.x, s.z - p.z) < 700) near++;
      }
      if (near >= MAX_PER_PLAYER) continue;
      const n = this.seq++;
      if (hash2(n, 3, sim.seed + 91) > 0.55) continue;
      // 밤과 폭풍에는 해적이 더 많다
      const night = 1 - sim.clock.daylight;
      const pirateP = 0.3 + 0.25 * night + 0.15 * sim.weather.at().storm;
      let kind: TrafficKind = hash2(n, 4, sim.seed + 91) < pirateP ? 'pirate' : 'merchant';
      const spot = this.findSpot(p.x, p.z, n);
      if (!spot) continue;
      // 해적선은 밤이면서 깊은 바다일 때만 나타난다 (둘 다 만족해야 한다)
      if (kind === 'pirate' && !(sim.clock.daylight < PIRATE_NIGHT && this.isDeep(spot.x, spot.z))) kind = 'merchant';
      this.spawn(kind, spot.x, spot.z, kind === 'pirate' ? Math.atan2(-(p.x - spot.x), -(p.z - spot.z)) : hash2(n, 5, sim.seed) * Math.PI * 2);
    }
  }

  /** 깊은 바다인가: 둘레 몇 점의 해저가 모두 깊다 (육지에서 먼 망망대해) */
  private isDeep(x: number, z: number): boolean {
    const gen = this.sim.gen;
    for (const [dx, dz] of [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]]) if (gen.surfaceAt(x + dx, z + dz) > SEA_LEVEL - PIRATE_DEEP) return false;
    return true;
  }

  /** 플레이어 둘레에서 깊은 바다(섬·여울이 없는) 자리를 찾는다 */
  private findSpot(px: number, pz: number, n: number): { x: number; z: number } | null {
    const gen = this.sim.gen;
    for (let k = 0; k < 14; k++) {
      const a = hash2(n, k + 10, this.sim.seed) * Math.PI * 2;
      const d = SPAWN_MIN + hash2(n, k + 40, this.sim.seed) * (SPAWN_MAX - SPAWN_MIN);
      const x = Math.round(px + Math.cos(a) * d), z = Math.round(pz + Math.sin(a) * d);
      let ok = true;
      for (let dx = -12; dx <= 12 && ok; dx += 6) for (let dz = -12; dz <= 12 && ok; dz += 6) if (gen.surfaceAt(x + dx, z + dz) > SEA_LEVEL - 9) ok = false;
      if (ok) return { x, z };
    }
    return null;
  }

  /** NPC 배 한 척과 선원을 만든다. heading: 뱃머리 방위(rad) */
  spawn(kind: TrafficKind, x: number, z: number, heading = 0): Ship {
    const sim = this.sim;
    const ship = new Ship(sim.nextShipId++);
    buildSloop(ship);
    if (kind === 'pirate') {
      this.addCannons(ship);
      ship.gun = newShipGun(gunTierFor(hash2(ship.id, 12, sim.seed + 33))); // 해적선마다 대포 힘이 다르다
    }
    ship.placeAt(x, SEA_LEVEL - 2.1, z);
    ship.setHeading(heading);
    sim.ships.push(ship);
    const o = sim.crew.ordersOf(ship.id);
    o.team = kind;
    this.recs.set(ship.id, { kind, derelict: false, alerted: false, boardT: 0, born: sim.time });
    this.keepLoaded(ship);
    const nav = new DeckNav(ship);
    const helm = stationsOf(ship).find((s) => s.kind === 'helm');
    const base = helm ? helm.stand : ([3, 3, 8] as [number, number, number]);
    const crewN = kind === 'pirate' ? 5 : 2;
    for (let i = 0; i < crewN; i++) {
      const cell = nav.nearestWalkable(base[0] + 0.5 + ((i * 2) % 5) - 2, base[1], base[2] - 0.5 - (i % 3), 4);
      if (!cell) continue;
      const id = sim.entities.newId();
      const names = kind === 'pirate' ? PIRATE_NAMES : TRADER_NAMES;
      sim.entities.spawn(new CrewMember(id, 0, ship.id, names[(id * 3 + i) % names.length], cell[0] + 0.5, cell[1], cell[2] + 0.5, 0, kind));
    }
    if (kind === 'merchant') o.sails = 'full';
    return ship;
  }

  /** 해적선: 양쪽 뒷갑판에 대포 하나씩 */
  private addCannons(ship: Ship): void {
    const nav = new DeckNav(ship);
    for (const x of [1, 5]) {
      const c = nav.nearestWalkable(x + 0.5, 3, 8.5, 1);
      if (c) ship.body.setBlock(c[0], c[1], c[2], Block.Cannon);
    }
    ship.refresh();
  }

  /** 배 둘레의 청크를 만들어 둔다 (멀리 있어도 물리가 멈추지 않게) */
  private keepLoaded(ship: Ship): void {
    const w = this.sim.world;
    const cx = Math.floor(ship.x) >> 4, cz = Math.floor(ship.z) >> 4;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (let cy = 0; cy <= 3; cy++) w.ensureChunk(cx + dx, cy, cz + dz);
  }

  /* ---------------- 행동 ---------------- */
  private think(): void {
    const sim = this.sim;
    for (const [id, r] of [...this.recs]) {
      const ship = sim.getShip(id);
      if (!ship || ship.y < SEA_LEVEL - 28) {
        this.remove(id);
        continue;
      }
      // 플레이어에게서 멀어졌으면 치운다 (빈 배는 한참 뒤에)
      const dp = this.nearestPlayerDist(ship);
      if (dp > DESPAWN || (r.derelict && sim.time - r.born > 600 && dp > 120)) {
        this.remove(id);
        continue;
      }
      this.keepLoaded(ship);
      const own = sim.entities.ofType(CrewMember).filter((c) => c.home === id && !c.removed && !c.dead);
      if (!r.derelict && own.length === 0) {
        this.becomeDerelict(ship, r);
        continue;
      }
      if (r.derelict) continue;
      if (r.kind === 'merchant') this.thinkMerchant(ship, r);
      else this.thinkPirate(ship, r, own);
    }
  }

  private nearestPlayerDist(ship: Ship): number {
    let d = Infinity;
    for (const p of this.sim.players) if (!p.dead) d = Math.min(d, Math.hypot(p.x - ship.x, p.z - ship.z));
    return d;
  }

  /** 상선: 먼 곳을 향해 항해하다 도착하면 새 곳을 정한다. 해적이 가까우면 반대로 달아난다 */
  private thinkMerchant(ship: Ship, r: Rec): void {
    const sim = this.sim;
    const o = sim.crew.ordersOf(ship.id);
    let pirate: Ship | null = null;
    let pd = 260;
    for (const [id, rr] of this.recs) {
      if (rr.kind !== 'pirate' || rr.derelict) continue;
      const s = sim.getShip(id);
      const d = s ? Math.hypot(s.x - ship.x, s.z - ship.z) : Infinity;
      if (s && d < pd) {
        pd = d;
        pirate = s;
      }
    }
    if (pirate) {
      const dx = ship.x - pirate.x, dz = ship.z - pirate.z, l = Math.hypot(dx, dz) || 1;
      o.goto = { x: ship.x + (dx / l) * 400, z: ship.z + (dz / l) * 400 };
      o.origin = { x: ship.x, z: ship.z };
      o.sails = 'full';
      return;
    }
    if (!o.goto) {
      const a = hash2(ship.id, this.seq++, sim.seed + 7) * Math.PI * 2;
      o.goto = { x: ship.x + Math.cos(a) * 450, z: ship.z + Math.sin(a) * 450 };
      o.origin = { x: ship.x, z: ship.z };
    }
    void r;
  }

  /** 해적선: 가까운 플레이어(의 배)를 쫓고, 사거리에서 대포를 쏘고, 맞닿으면 승선한다 */
  private thinkPirate(ship: Ship, r: Rec, own: CrewMember[]): void {
    const sim = this.sim;
    const o = sim.crew.ordersOf(ship.id);
    // 가장 가까운 목표: 플레이어
    let tp = null as null | { x: number; z: number; dist: number; id: number };
    for (const p of sim.players) {
      if (p.dead) continue;
      const d = Math.hypot(p.x - ship.x, p.z - ship.z);
      if (!tp || d < tp.dist) tp = { x: p.x, z: p.z, dist: d, id: p.id };
    }
    if (!tp || tp.dist > NOTICE_PIRATE) {
      o.fire = false;
      if (!o.goto) {
        const a = hash2(ship.id, this.seq++, sim.seed + 8) * Math.PI * 2;
        o.goto = { x: ship.x + Math.cos(a) * 300, z: ship.z + Math.sin(a) * 300 };
        o.origin = { x: ship.x, z: ship.z };
        o.sails = 'full';
      }
      return;
    }
    if (!r.alerted) {
      r.alerted = true;
      sim.events.push(tp.id, ship.gun ? `${ship.gun.spec.label}을(를) 쓰는 해적선이 다가온다!` : '해적선이 다가온다!', 'bad');
    }
    o.sails = 'full';
    if (tp.dist > 14) {
      o.goto = { x: tp.x, z: tp.z };
      o.origin = o.origin ?? { x: ship.x, z: ship.z };
    } else {
      o.goto = null; // 맞닿았다: 멈추고 승선
      o.sails = 'furl';
      o.rowing = 'off';
    }
    // 사격은 사거리 안, 승선 직전에는 멈춘다
    o.fire = tp.dist < FIRE_RANGE && tp.dist > BOARD_RANGE;
    // 승선: 맞닿았으면 한가한 해적을 한 명씩 건너보낸다
    if (tp.dist < BOARD_RANGE + 4) {
      r.boardT -= THINK_EVERY;
      if (r.boardT <= 0) {
        const targetShip = this.playerShip(tp.id);
        const raider = own.find((c) => c.ship === ship.id && c.station !== 'helm');
        if (targetShip && raider && Math.hypot(targetShip.x - ship.x, targetShip.z - ship.z) < BOARD_RANGE + 6) {
          this.board(raider, ship, targetShip);
          r.boardT = 2.2;
        }
      }
    }
  }

  private playerShip(playerId: number): Ship | undefined {
    const p = this.sim.players.find((q) => q.id === playerId);
    if (!p) return undefined;
    const direct = this.sim.getShip(p.groundShip || p.mounted);
    if (direct) return direct;
    // 점프하는 순간 등 발밑 배를 놓쳤으면 플레이어를 품고 있는 가장 가까운 배
    let best: Ship | undefined;
    let bd = Infinity;
    for (const s of this.sim.ships) {
      if (this.recs.has(s.id)) continue;
      const d = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
      if (d < s.radius + 1 && d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  /** 해적 한 명을 상대 배 갑판으로 옮긴다 (갈고리를 걸어 건너오는 것을 줄여서 그린다) */
  private board(c: CrewMember, from: Ship, to: Ship): void {
    const w = c.worldPos(this.sim);
    const l = to.worldToLocal(w.x, w.y, w.z, { x: 0, y: 0, z: 0 });
    const cell = new DeckNav(to).closestWalkable(l.x, l.y, l.z);
    if (!cell) return;
    c.ship = to.id;
    c.station = null;
    c.x = cell[0] + 0.5;
    c.y = cell[1];
    c.z = cell[2] + 0.5;
    this.sim.effects.push('smoke', w.x, w.y + 1, w.z, 1);
    void from;
  }

  /** 해적을 다 잃은 배: 빈 배가 되어 전리품을 남긴다 */
  private becomeDerelict(ship: Ship, r: Rec): void {
    r.derelict = true;
    r.born = this.sim.time;
    const o = this.sim.crew.ordersOf(ship.id);
    o.goto = null;
    o.fire = false;
    o.sails = 'furl';
    if (r.kind === 'pirate') {
      const w = ship.localToWorld(3.5, 4, 6.5, { x: 0, y: 0, z: 0 });
      const n = this.seq++;
      this.sim.spawnDrop(Item.Coin, 60 + Math.floor(hash2(n, 1, this.sim.seed) * 90), w.x, w.y, w.z, 0.5, 2, 0.2);
      this.sim.spawnDrop(Item.Gunpowder, 4, w.x, w.y, w.z, -0.4, 2, 0.3);
      this.sim.spawnDrop(Item.Cannonball, 3, w.x, w.y, w.z, 0.3, 2, -0.5);
      this.sim.spawnDrop(Item.Bullet, 12, w.x, w.y, w.z, 0.0, 2, 0.5);
      this.sim.spawnDrop(Item.Plank, 4, w.x, w.y, w.z, -0.2, 2, -0.3);
      if (hash2(n, 6, this.sim.seed) < 0.5) this.sim.spawnDrop(Item.TreasureMap, 1, w.x, w.y, w.z, 0.1, 2, 0.4);
    } else {
      const w = ship.localToWorld(3.5, 4, 6.5, { x: 0, y: 0, z: 0 });
      this.sim.spawnDrop(Item.Coin, 20, w.x, w.y, w.z, 0.3, 2, 0.1);
      this.sim.spawnDrop(Item.Cloth, 3, w.x, w.y, w.z, -0.3, 2, 0.2);
    }
  }

  /** 배와 선원을 월드에서 치운다 */
  remove(shipId: number): void {
    const sim = this.sim;
    this.recs.delete(shipId);
    for (const c of sim.entities.ofType(CrewMember)) if (c.home === shipId || c.ship === shipId) {
      if (c.ship === shipId || c.team !== 'player') c.removed = true;
    }
    sim.ships = sim.ships.filter((s) => s.id !== shipId);
  }

  /* ---------------- 저장 ---------------- */
  snapshot(): TrafficSnapshot[] {
    return [...this.recs].map(([ship, r]) => ({ ship, kind: r.kind, derelict: r.derelict }));
  }

  restore(list: TrafficSnapshot[] | undefined): void {
    this.recs.clear();
    for (const s of list ?? []) this.recs.set(s.ship, { kind: s.kind, derelict: s.derelict, alerted: false, boardT: 0, born: this.sim.time });
  }
}

const PIRATE_NAMES = ['검은수염', '붉은 잭', '맹독', '철갈고리', '해골 톰', '독니', '뱀눈', '칼날 마크'];
const TRADER_NAMES = ['선원 앤', '선원 브루노', '선원 토비', '선원 하나', '선원 쿠로'];

