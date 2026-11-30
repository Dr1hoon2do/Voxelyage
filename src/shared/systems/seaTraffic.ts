/**
 * SeaTraffic — 바다 위의 NPC 배(상선, 해적선, 해군)를 세우고 움직이고 치운다.
 *
 *  상선(merchant): 선원 둘이 돛으로 먼 곳을 향해 항해한다. 적대 해적이 가까우면 달아난다. 쓰러뜨리면 약간의 전리품.
 *  해적선: 크기(소형, 중형, 대형)와 선체 9종, 성향이 있다 (내용: seaFleet.ts, 선체: ships/seaHulls.ts).
 *    중립 해적(pirate_n, 황토색 돛)은 순찰만 한다. 해군을 알아채면 먼저 달아나고, 해군에게 맞으면 맞서 싸운다. 플레이어가 공격하거나 부딪히면 그 배만 적대가 된다.
 *    적대 해적(pirate, 검은 돛)은 좁은 인식 범위 안의 플레이어(의 배)를 쫓아 대포를 쏘고, 가까워지면 건너와 칼부림을 건다(승선). 해군과는 그냥 싸운다.
 *  해군(navy, 파란 돛): 모든 해적을 쫓아 쏜다. 플레이어에게는 우호적이고 장교와 거래할 수 있다. 플레이어가 공격하거나 부딪히면 그 배만 적대(navy_h)가 된다.
 *  선원을 다 잃은 배는 빈 배가 되어 전리품 더미를 남긴다.
 * 배·선원은 보통 엔티티·선박으로 저장되고, 배의 종류만 여기서 따로 저장한다. 플레이어에서 멀어지면 치운다.
 * 선원의 자리 일은 CrewSystem 이 그대로 해 주므로, 여기서는 지침(목적지·사격)만 정한다.
 * 바이옴(world/seaBiomes.ts)마다 어떤 배가 얼마나 나타나는지가 다르다. 시작 해역에는 해적이 없다.
 */
import { isNavyTeam, isPirateTeam } from '../combat/teams';
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { CrewMember } from '../entity/crewMember';
import { Item } from '../gameplay/content/itemIds';
import { Npc } from '../npc/npc';
import { DeckNav } from '../ships/deckNav';
import { HULL_BY_ID, buildHull, hullsOf, type HullSize } from '../ships/seaHulls';
import { newShipGun } from '../ships/shipGun';
import { Ship } from '../ships/ship';
import { buildSloop } from '../ships/shipBuilder';
import { stationsOf } from '../ships/shipStations';
import type { Sim } from '../sim';
import { SEA_BIOMES, seaBiomeAt, type SeaBiomeId } from '../world/seaBiomes';
import { NAVY_NAMES, NEUTRAL_RATE, SAIL_TINT, SPAWN_FREQ, crewCount, crewRanged, gunTierOf, pickSize, shipLoot, type FleetTeam } from './seaFleet';

export type TrafficKind = 'merchant' | 'pirate' | 'navy';

export interface TrafficSnapshot {
  ship: number;
  kind: TrafficKind;
  derelict: boolean;
  size?: HullSize;
  hull?: string;
  team?: FleetTeam;
  fightNavy?: boolean;
}

const SPAWN_MIN = 400;
const SPAWN_MAX = 600;
const DESPAWN = 1000;
const MAX_PER_PLAYER = 3;
const NOTICE_PIRATE = 150; // 적대 해적이 플레이어를 알아채는 거리
const NOTICE_NAVY = 220; // 적대 해적과 중립 해적이 해군을 알아채는 거리
const NAVY_SIGHT = 300; // 해군이 해적을 알아채는 거리
const FIRE_RANGE = 105;
const BOARD_RANGE = 17;
const SPAWN_EVERY = 14; // 초
const THINK_EVERY = 0.6;
const BUMP_SPEED = 1; // 이보다 빠르게 닿아야 부딪힌 것으로 본다 (m/s)

interface Rec {
  kind: TrafficKind;
  team: FleetTeam;
  size: HullSize;
  hull: string;
  derelict: boolean;
  alerted: boolean;
  boardT: number;
  born: number;
  /** 중립 해적이 해군에게 맞았다: 맞서 싸운다 */
  fightNavy: boolean;
}

const lengthOf = (s: Ship): number => Math.max(s.maxX - s.minX, s.maxZ - s.minZ) + 1;

export class SeaTraffic {
  /** 사용자 지정 월드 생성기를 쓰는 시험에서는 끈다 (직접 spawn 으로 부른다) */
  auto = true;
  private readonly recs = new Map<number, Rec>();
  private readonly biomeOf = new Map<number, SeaBiomeId>();
  private spawnT = 4;
  private thinkT = 0;
  private seq = 0;

  constructor(private readonly sim: Sim) {}

  kindOf(shipId: number): TrafficKind | null {
    return this.recs.get(shipId)?.kind ?? null;
  }

  teamOf(shipId: number): FleetTeam | null {
    return this.recs.get(shipId)?.team ?? null;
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
      this.announceBiomes();
    }
    if (this.spawnT <= 0) {
      this.spawnT = SPAWN_EVERY;
      if (this.auto) this.maybeSpawn();
    }
  }

  /** 플레이어가 다른 바이옴으로 들어서면 알려 준다 */
  private announceBiomes(): void {
    const sim = this.sim;
    for (const p of sim.players) {
      if (p.dead) continue;
      const b = seaBiomeAt(sim.seed, p.x, p.z);
      const prev = this.biomeOf.get(p.id);
      this.biomeOf.set(p.id, b);
      if (prev && prev !== b) sim.events.push(p.id, `${SEA_BIOMES[b].name}에 들어섰다`, SEA_BIOMES[b].danger === 2 ? 'bad' : 'good');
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
        if (s && Math.hypot(s.x - p.x, s.z - p.z) < 800) near++;
      }
      if (near >= MAX_PER_PLAYER) continue;
      const n = this.seq++;
      if (hash2(n, 3, sim.seed + 91) > 0.5) continue;
      const spot = this.findSpot(p.x, p.z, n);
      if (!spot) continue;
      const biome = SEA_BIOMES[seaBiomeAt(sim.seed, spot.x, spot.z)];
      const u = hash2(n, 4, sim.seed + 91);
      const k = biome.kinds;
      const kind: TrafficKind = u < k.merchant ? 'merchant' : u < k.merchant + k.pirate ? 'pirate' : 'navy';
      const toPlayer = Math.atan2(-(p.x - spot.x), -(p.z - spot.z));
      if (kind === 'merchant') {
        this.spawn('merchant', spot.x, spot.z, hash2(n, 5, sim.seed) * Math.PI * 2);
        continue;
      }
      const size = pickSize(hash2(n, 6, sim.seed + 91), biome.sizes);
      // 큰 배일수록 드물다. 해적은 낮에 드물고 밤과 폭풍에 늘어난다
      let accept = SPAWN_FREQ[size];
      if (kind === 'pirate') accept *= Math.min(1, 0.45 + 0.4 * (1 - sim.clock.daylight) + 0.2 * sim.weather.at().storm);
      if (hash2(n, 7, sim.seed + 91) > accept) continue;
      // 크리에이티브에서는 적대 해적이 나오지 않는다 (건축을 방해하지 않게)
      const team: FleetTeam = kind === 'navy' ? 'navy' : sim.creative || hash2(n, 8, sim.seed + 91) < NEUTRAL_RATE[size] ? 'pirate_n' : 'pirate';
      this.spawn(kind, spot.x, spot.z, kind === 'pirate' && team === 'pirate' ? toPlayer : hash2(n, 5, sim.seed) * Math.PI * 2, { size, team });
    }
  }

  /** 플레이어 둘레에서 깊은 바다(섬·여울이 없는) 자리를 찾는다 */
  private findSpot(px: number, pz: number, n: number): { x: number; z: number } | null {
    const gen = this.sim.gen;
    for (let k = 0; k < 14; k++) {
      const a = hash2(n, k + 10, this.sim.seed) * Math.PI * 2;
      const d = SPAWN_MIN + hash2(n, k + 40, this.sim.seed) * (SPAWN_MAX - SPAWN_MIN);
      const x = Math.round(px + Math.cos(a) * d), z = Math.round(pz + Math.sin(a) * d);
      let ok = true;
      for (let dx = -14; dx <= 14 && ok; dx += 7) for (let dz = -14; dz <= 14 && ok; dz += 7) if (gen.surfaceAt(x + dx, z + dz) > SEA_LEVEL - 9) ok = false;
      if (ok) return { x, z };
    }
    return null;
  }

  /**
   * NPC 배 한 척과 선원을 만든다. heading: 뱃머리 방위(rad).
   * 해적과 해군은 크기(size)와 선체(hull)를 정할 수 있고, 안 정하면 중형이다. 해적의 성향(team)은 기본이 적대다.
   */
  spawn(kind: TrafficKind, x: number, z: number, heading = 0, opts: { size?: HullSize; hull?: string; team?: FleetTeam } = {}): Ship {
    const sim = this.sim;
    const ship = new Ship(sim.nextShipId++);
    const team: FleetTeam = kind === 'merchant' ? 'merchant' : opts.team ?? (kind === 'navy' ? 'navy' : 'pirate');
    const size: HullSize = kind === 'merchant' ? 'small' : opts.hull ? HULL_BY_ID[opts.hull].size : opts.size ?? 'medium';
    const designs = hullsOf(size);
    const design = kind === 'merchant' ? null : opts.hull ? HULL_BY_ID[opts.hull] : designs[Math.floor(hash2(ship.id, 11, sim.seed) * designs.length) % designs.length];
    if (design) buildHull(ship, design);
    else buildSloop(ship);
    const navy = kind === 'navy';
    if (kind !== 'merchant') {
      ship.sailTint = navy ? SAIL_TINT.navy : team === 'pirate' ? SAIL_TINT.pirate : SAIL_TINT.pirate_n;
      if (ship.cannonCells.length) ship.gun = newShipGun(gunTierOf(size, navy, hash2(ship.id, 12, sim.seed + 33)));
    }
    ship.placeAt(x, SEA_LEVEL - 2.1, z);
    ship.setHeading(heading);
    sim.ships.push(ship);
    const o = sim.crew.ordersOf(ship.id);
    o.team = team;
    this.recs.set(ship.id, { kind, team, size, hull: design?.id ?? 'sloop', derelict: false, alerted: false, boardT: 0, born: sim.time, fightNavy: false });
    this.keepLoaded(ship);
    this.crewUp(ship, kind, team, size);
    if (kind !== 'pirate') o.sails = 'full';
    if (navy) this.spawnOfficer(ship, size);
    return ship;
  }

  private crewUp(ship: Ship, kind: TrafficKind, team: FleetTeam, size: HullSize): void {
    const sim = this.sim;
    const nav = new DeckNav(ship);
    const helm = stationsOf(ship).find((s) => s.kind === 'helm');
    const base = helm ? helm.stand : ([3, 3, 8] as [number, number, number]);
    const navy = kind === 'navy';
    const crewN = kind === 'merchant' ? 2 : crewCount(size, navy, hash2(ship.id, 13, sim.seed));
    const names = navy ? NAVY_CREW : kind === 'pirate' ? PIRATE_NAMES : TRADER_NAMES;
    const span = Math.max(3, Math.min(base[2] - ship.minZ - 3, 14));
    for (let i = 0; i < crewN; i++) {
      const dz = (i * 2) % span;
      const cell = nav.nearestWalkable(base[0] + 0.5 + ((i % 3) - 1) * 1.5, base[1], base[2] - 0.5 - dz, 5);
      if (!cell) continue;
      const id = sim.entities.newId();
      const c = new CrewMember(id, 0, ship.id, names[(id * 3 + i) % names.length], cell[0] + 0.5, cell[1], cell[2] + 0.5, 0, team);
      c.ranged = kind === 'merchant' ? 'none' : crewRanged(size, navy, i, hash2(id, 14, sim.seed));
      sim.entities.spawn(c);
    }
  }

  /** 해군 배의 장교: 갑판 가운데에 서서 거래해 준다 */
  private spawnOfficer(ship: Ship, size: HullSize): void {
    const nav = new DeckNav(ship);
    const cell = nav.nearestWalkable((ship.minX + ship.maxX) / 2 + 0.5, 3, ship.minZ + (ship.maxZ - ship.minZ) * 0.45, 6);
    if (!cell) return;
    const npc = this.sim.spawnNpc('navy_officer', cell[0] + 0.5, cell[1], cell[2] + 0.5, 0, { ship: ship.id, name: `${NAVY_NAMES[size]} 장교` });
    npc.team = 'navy';
  }

  /** 배 둘레의 청크를 만들어 둔다 (멀리 있어도 물리가 멈추지 않게) */
  private keepLoaded(ship: Ship): void {
    const w = this.sim.world;
    const cx = Math.floor(ship.x) >> 4, cz = Math.floor(ship.z) >> 4;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (let cy = 0; cy <= 3; cy++) w.ensureChunk(cx + dx, cy, cz + dz);
  }

  /* ---------------- 자극과 성향 변화 ---------------- */
  /** 이 배의 사람이 맞았다 (byTeam: 때린 편). 중립 해적은 플레이어에게 맞으면 적대가 되고 해군에게 맞으면 맞서 싸운다. 해군은 플레이어에게 맞으면 적대가 된다 */
  provoke(shipId: number, byTeam: string, byPlayer = 0): void {
    const r = this.recs.get(shipId);
    if (!r || r.derelict) return;
    if (r.team === 'pirate_n') {
      if (byTeam === 'player') this.setTeam(shipId, r, 'pirate', byPlayer);
      else if (isNavyTeam(byTeam)) r.fightNavy = true;
    } else if (r.team === 'navy' && byTeam === 'player') this.setTeam(shipId, r, 'navy_h', byPlayer);
  }

  /** 폭발이 (x,y,z) 에서 일어났다: 가까이 있는 배는 그 편에게 자극받는다 */
  onBlast(x: number, y: number, z: number, reach: number, byTeam: string, byPlayer: number): void {
    for (const [id, r] of this.recs) {
      if (r.derelict) continue;
      const s = this.sim.getShip(id);
      if (s && Math.hypot(s.x - x, s.y - y, s.z - z) < s.radius + reach) this.provoke(id, byTeam, byPlayer);
    }
  }

  /** 배의 편을 바꾼다 (지침, 선원, 장교). 돛 색은 그대로다 */
  private setTeam(shipId: number, r: Rec, team: FleetTeam, byPlayer: number): void {
    r.team = team;
    r.alerted = false;
    this.sim.crew.ordersOf(shipId).team = team;
    const sim = this.sim;
    for (const c of sim.entities.ofType(CrewMember)) if (c.home === shipId && !c.removed) c.team = team;
    for (const n of sim.entities.ofType(Npc)) {
      if (n.ship !== shipId) continue;
      n.team = team;
      if (team === 'navy_h') n.merchant = null;
    }
    if (byPlayer) sim.events.push(byPlayer, team === 'navy_h' ? '해군이 적대로 돌아섰다!' : '해적이 적대로 돌아섰다!', 'bad');
  }

  /** 플레이어의 배와 NPC 중립 배(중립 해적, 해군)가 부딪혔는지 본다 */
  private checkBumps(): void {
    const sim = this.sim;
    for (const [id, r] of [...this.recs]) {
      if (r.derelict || (r.team !== 'pirate_n' && r.team !== 'navy')) continue;
      const s = sim.getShip(id);
      if (!s) continue;
      for (const p of sim.players) {
        if (p.dead) continue;
        const mine = this.playerShip(p.id);
        if (!mine) continue;
        const d = Math.hypot(mine.x - s.x, mine.z - s.z);
        const rel = Math.hypot(mine.vx - s.vx, mine.vz - s.vz);
        if (d < 0.45 * (lengthOf(mine) + lengthOf(s)) && rel > BUMP_SPEED) this.provoke(id, 'player', p.id);
      }
    }
  }

  /* ---------------- 행동 ---------------- */
  private think(): void {
    const sim = this.sim;
    this.checkBumps();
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
      if (r.kind === 'merchant') this.thinkMerchant(ship);
      else if (r.team === 'pirate') this.thinkHostile(ship, r, own, 'pirate');
      else if (r.team === 'pirate_n') this.thinkNeutralPirate(ship, r);
      else if (r.team === 'navy') this.thinkNavy(ship, r);
      else this.thinkHostile(ship, r, own, 'navy_h');
    }
  }

  private nearestPlayerDist(ship: Ship): number {
    let d = Infinity;
    for (const p of this.sim.players) if (!p.dead) d = Math.min(d, Math.hypot(p.x - ship.x, p.z - ship.z));
    return d;
  }

  /** 조건에 맞는 가장 가까운 NPC 배 (빈 배 제외) */
  private nearestShip(ship: Ship, within: number, pick: (r: Rec) => boolean): Ship | null {
    let best: Ship | null = null;
    let bd = within;
    for (const [id, r] of this.recs) {
      if (id === ship.id || r.derelict || !pick(r)) continue;
      const s = this.sim.getShip(id);
      const d = s ? Math.hypot(s.x - ship.x, s.z - ship.z) : Infinity;
      if (s && d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  /** 순찰: 목적지가 없으면 새로 정한다 */
  private patrol(ship: Ship, dist: number): void {
    const o = this.sim.crew.ordersOf(ship.id);
    o.fire = false;
    if (o.goto) return;
    const a = hash2(ship.id, this.seq++, this.sim.seed + 7) * Math.PI * 2;
    o.goto = { x: ship.x + Math.cos(a) * dist, z: ship.z + Math.sin(a) * dist };
    o.origin = { x: ship.x, z: ship.z };
    o.sails = 'full';
  }

  private flee(ship: Ship, from: Ship): void {
    const o = this.sim.crew.ordersOf(ship.id);
    const dx = ship.x - from.x, dz = ship.z - from.z, l = Math.hypot(dx, dz) || 1;
    o.goto = { x: ship.x + (dx / l) * 400, z: ship.z + (dz / l) * 400 };
    o.origin = { x: ship.x, z: ship.z };
    o.sails = 'full';
    o.fire = false;
  }

  /** 상선: 먼 곳을 향해 항해하다 도착하면 새 곳을 정한다. 적대 해적이 가까우면 반대로 달아난다 */
  private thinkMerchant(ship: Ship): void {
    const pirate = this.nearestShip(ship, 260, (r) => r.team === 'pirate');
    if (pirate) this.flee(ship, pirate);
    else this.patrol(ship, 450);
  }

  /** 맞서 싸울 배를 향해 가며 사거리에서 쏜다 */
  private engage(ship: Ship, target: { x: number; z: number }, dist: number): void {
    const o = this.sim.crew.ordersOf(ship.id);
    o.sails = 'full';
    o.goto = { x: target.x, z: target.z };
    o.origin = o.origin ?? { x: ship.x, z: ship.z };
    o.fire = dist < FIRE_RANGE;
  }

  /** 적대 해적(또는 적대가 된 해군): 가까운 플레이어(의 배)를 쫓고, 사거리에서 대포를 쏘고, 맞닿으면 승선한다. 해군과 해적은 서로 싸운다 */
  private thinkHostile(ship: Ship, r: Rec, own: CrewMember[], team: 'pirate' | 'navy_h'): void {
    const sim = this.sim;
    const o = sim.crew.ordersOf(ship.id);
    const foeShip = this.nearestShip(ship, NOTICE_NAVY, (q) => (team === 'pirate' ? isNavyTeam(q.team) : isPirateTeam(q.team)));
    let tp = null as null | { x: number; z: number; dist: number; id: number };
    for (const p of sim.players) {
      if (p.dead) continue;
      const d = Math.hypot(p.x - ship.x, p.z - ship.z);
      if (!tp || d < tp.dist) tp = { x: p.x, z: p.z, dist: d, id: p.id };
    }
    if (tp && tp.dist > NOTICE_PIRATE) tp = null;
    const fd = foeShip ? Math.hypot(foeShip.x - ship.x, foeShip.z - ship.z) : Infinity;
    if (foeShip && (!tp || fd < tp.dist)) {
      this.engage(ship, foeShip, fd);
      return;
    }
    if (!tp) {
      this.patrol(ship, 300);
      return;
    }
    if (!r.alerted) {
      r.alerted = true;
      sim.events.push(tp.id, ship.gun ? `${ship.gun.spec.label}을(를) 쓰는 ${team === 'pirate' ? '적대 해적선' : '해군 함정'}이 다가온다!` : `${team === 'pirate' ? '적대 해적선' : '해군 함정'}이 다가온다!`, 'bad');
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
    // 승선: 맞닿았으면 한가한 선원을 한 명씩 건너보낸다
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

  /** 중립 해적: 순찰한다. 해군이 가까우면 먼저 달아나고, 해군에게 맞았으면 맞서 싸운다 */
  private thinkNeutralPirate(ship: Ship, r: Rec): void {
    const navy = this.nearestShip(ship, r.fightNavy ? NAVY_SIGHT : NOTICE_NAVY, (q) => isNavyTeam(q.team) && q.team === 'navy');
    if (!navy) {
      r.fightNavy = false;
      this.patrol(ship, 300);
      return;
    }
    if (r.fightNavy) this.engage(ship, navy, Math.hypot(navy.x - ship.x, navy.z - ship.z));
    else this.flee(ship, navy);
  }

  /** 해군: 가까운 해적(중립이든 적대든)을 쫓아 쏜다. 없으면 순찰한다 */
  private thinkNavy(ship: Ship, _r: Rec): void {
    const pirate = this.nearestShip(ship, NAVY_SIGHT, (q) => isPirateTeam(q.team));
    if (!pirate) {
      this.patrol(ship, 350);
      return;
    }
    this.engage(ship, pirate, Math.hypot(pirate.x - ship.x, pirate.z - ship.z));
  }

  private playerShip(playerId: number): Ship | undefined {
    const p = this.sim.players.find((q) => q.id === playerId);
    if (!p) return undefined;
    const direct = this.sim.getShip(p.groundShip || p.mounted);
    if (direct && !this.recs.has(direct.id)) return direct;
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

  /** 선원을 다 잃은 배: 빈 배가 되어 전리품을 남긴다 */
  private becomeDerelict(ship: Ship, r: Rec): void {
    r.derelict = true;
    r.born = this.sim.time;
    const o = this.sim.crew.ordersOf(ship.id);
    o.goto = null;
    o.fire = false;
    o.sails = 'furl';
    const n = this.seq++;
    const w = ship.localToWorld((ship.minX + ship.maxX) / 2 + 0.5, 4, (ship.minZ + ship.maxZ) / 2 + 0.5, { x: 0, y: 0, z: 0 });
    const loot = shipLoot(r.size, r.team, n, this.sim.seed);
    this.sim.spawnDrop(Item.Coin, loot.coins, w.x, w.y, w.z, 0.5, 2, 0.2);
    loot.items.forEach(([item, count], i) => this.sim.spawnDrop(item, count, w.x, w.y, w.z, Math.cos(i * 2.1) * 0.5, 2, Math.sin(i * 2.1) * 0.5));
    for (const npc of this.sim.entities.ofType(Npc)) if (npc.ship === ship.id) npc.removed = true;
  }

  /** 배와 선원을 월드에서 치운다 */
  remove(shipId: number): void {
    const sim = this.sim;
    this.recs.delete(shipId);
    for (const c of sim.entities.ofType(CrewMember)) if (c.home === shipId || c.ship === shipId) {
      if (c.ship === shipId || c.team !== 'player') c.removed = true;
    }
    for (const npc of sim.entities.ofType(Npc)) if (npc.ship === shipId) npc.removed = true;
    sim.ships = sim.ships.filter((s) => s.id !== shipId);
  }

  /* ---------------- 저장 ---------------- */
  snapshot(): TrafficSnapshot[] {
    return [...this.recs].map(([ship, r]) => ({ ship, kind: r.kind, derelict: r.derelict, size: r.size, hull: r.hull, team: r.team, fightNavy: r.fightNavy || undefined }));
  }

  restore(list: TrafficSnapshot[] | undefined): void {
    this.recs.clear();
    for (const s of list ?? []) {
      const team: FleetTeam = s.team ?? (s.kind === 'merchant' ? 'merchant' : s.kind === 'navy' ? 'navy' : 'pirate');
      this.recs.set(s.ship, { kind: s.kind, team, size: s.size ?? 'medium', hull: s.hull ?? 'sloop', derelict: s.derelict, alerted: false, boardT: 0, born: this.sim.time, fightNavy: !!s.fightNavy });
    }
  }
}

const PIRATE_NAMES = ['검은수염', '붉은 잭', '맹독', '철갈고리', '해골 톰', '독니', '뱀눈', '칼날 마크', '갈매기 샘', '쇠이빨', '녹슨 칼', '파도 베라'];
const NAVY_CREW = ['해군 이안', '해군 마리', '해군 도윤', '해군 리나', '해군 카를', '해군 세라', '해군 윤호', '해군 아르투', '해군 하랑', '해군 엘리'];
const TRADER_NAMES = ['선원 앤', '선원 브루노', '선원 토비', '선원 하나', '선원 쿠로'];
