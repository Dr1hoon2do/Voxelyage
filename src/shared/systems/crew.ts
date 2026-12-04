/**
 * CrewSystem — 배마다 내려진 지침(ShipOrders), 자리 배정, 선원의 일, 자동 항해, 고용.
 *
 * 흐름: 플레이어가 command() 로 지침을 내린다 → (목적지가 있으면) ShipAutopilot 이 키·돛 각도·노를 계산한다(Desired) →
 * 필요한 자리마다 쉬는 선원을 보낸다 → 선원이 자리에 도착하면 operate() 가 사람 속도로 줄·노·키·닻을 움직인다.
 * 선원이 없는 자리는 아무도 움직이지 않는다 (사람이 직접 하면 된다).
 */
import { CONFIG } from '../core/config';
import { CrewMember } from '../entity/crewMember';
import { Item } from '../gameplay/content/itemIds';
import { ShipAutopilot, type Desired } from '../ships/autopilot';
import { DeckNav, type Cell } from '../ships/deckNav';
import type { Ship } from '../ships/ship';
import { newOrders, type OrdersSnapshot, type ShipOrders } from '../ships/shipOrders';
import { stationsOf, type Station } from '../ships/shipStations';
import { trimRange } from '../ships/sailRig';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

export type CrewCommand =
  | { type: 'sails_full' | 'sails_furl' | 'anchor_drop' | 'anchor_raise' | 'row_fwd' | 'row_back' | 'row_stop' | 'halt' | 'fire_on' | 'fire_off' }
  | { type: 'goto'; x: number; z: number };

export interface CrewResult {
  ok: boolean;
  text: string;
}

export const CREW_COST = 120; // 고용 비용 (금화)
export const MAX_CREW = 8;
const NAMES = ['보리스', '시몬', '아델', '라울', '미나', '조', '카이', '네리', '다니엘', '유리'];
const CREW_RATE = 0.8; // 선원은 사람(플레이어)의 80% 속도로 줄을 당긴다
const ASSIGN_EVERY = 0.8;
const PLAN_EVERY = 0.25;

/** 배에서 이 거리(m) 안을 가리키면 목적지 취소로 본다 */
const GOTO_CLEAR = 12;

export class CrewSystem {
  private readonly orders = new Map<number, ShipOrders>();
  private readonly desired = new Map<number, Desired>();
  private readonly pilot = new ShipAutopilot();
  private assignT = 0;
  private planT = 0;
  private seq = 0;

  constructor(private readonly sim: Sim) {}

  /** 배에 내려진 지침 (없으면 새로 만든다) */
  ordersOf(shipId: number): ShipOrders {
    let o = this.orders.get(shipId);
    if (!o) {
      o = newOrders();
      this.orders.set(shipId, o);
    }
    return o;
  }

  /** 그 배에 탄 선원 (team 을 주면 그 편만: 기본은 그 배를 모는 편) */
  crewOf(shipId: number, team?: string): CrewMember[] {
    const t = team ?? this.orders.get(shipId)?.team ?? 'player';
    return this.sim.entities.ofType(CrewMember).filter((c) => c.ship === shipId && !c.removed && c.team === t);
  }

  /** 플레이어가 타고 있는(서 있거나 잡고 있는) 배 */
  shipOf(p: PlayerState): Ship | undefined {
    return this.sim.getShip(p.mounted || p.groundShip || p.rope || p.oar);
  }

  /** 일이 없는 선원이 서 있을 자리: 조타륜 둘레에서 선원마다 다른 칸 */
  restSpot(ship: Ship, crewId: number, around: Cell): Cell | null {
    const nav = new DeckNav(ship);
    const a = (crewId * 2.399) % (Math.PI * 2);
    return nav.nearestWalkable(around[0] + 0.5 + Math.cos(a) * 1.6, around[1], around[2] + 0.5 + Math.sin(a) * 1.6, 2);
  }

  /* ---------------- 지침 ---------------- */
  command(p: PlayerState, cmd: CrewCommand): CrewResult {
    const ship = this.shipOf(p);
    if (!ship) return { ok: false, text: '배 위에서 지시해야 한다' };
    if (!this.crewOf(ship.id).length) return { ok: false, text: '이 배에는 선원이 없다' };
    const o = this.ordersOf(ship.id);
    let text = '';
    switch (cmd.type) {
      case 'sails_full': o.sails = 'full'; text = '돛을 펴라!'; break;
      case 'sails_furl': o.sails = 'furl'; o.goto = null; text = '돛을 접어라!'; break;
      case 'anchor_drop': o.anchor = 'drop'; text = '닻을 내려라!'; break;
      case 'anchor_raise': o.anchor = 'raise'; text = '닻을 올려라!'; break;
      case 'row_fwd': o.rowing = 'fwd'; text = '노를 저어라!'; break;
      case 'row_back': o.rowing = 'back'; text = '거꾸로 저어라!'; break;
      case 'row_stop': o.rowing = 'off'; text = '노를 멈춰라!'; break;
      case 'fire_on': o.fire = true; text = '대포 사격 개시!'; break;
      case 'fire_off': o.fire = false; text = '사격 중지!'; break;
      case 'halt': Object.assign(o, newOrders(), { sails: 'furl' as const, team: o.team }); text = '멈춰라! 돛을 접고 대기한다'; break;
      case 'goto':
        // 지금 배 위치를 가리키면 찍어 둔 목적지를 모두 지운다. 다른 곳을 찍으면 이전 목적지는 바뀐다
        if (Math.hypot(cmd.x - ship.x, cmd.z - ship.z) < GOTO_CLEAR) {
          o.goto = null;
          o.origin = null;
          text = '목적지를 취소한다!';
        } else {
          o.goto = { x: cmd.x, z: cmd.z };
          o.origin = { x: ship.x, z: ship.z };
          o.sails = 'keep';
          text = '저곳으로 간다!';
        }
        break;
    }
    this.sim.events.push(p.id, `선원들: ${text}`, 'good');
    return { ok: true, text };
  }

  /* ---------------- 고용 ---------------- */
  /** 항구 상인 옆에서 선원을 고용해 플레이어의 배에 태운다 */
  hire(p: PlayerState, cost = CREW_COST): CrewResult {
    const ship = this.shipOf(p);
    if (!ship) return { ok: false, text: '고용한 선원이 탈 배 위에 서 있어야 한다' };
    if (this.crewOf(ship.id).length >= MAX_CREW) return { ok: false, text: '이 배에는 더 태울 수 없다' };
    const inv = this.sim.inventoryOf(p);
    if (inv.count(Item.Coin) < cost) return { ok: false, text: `금화가 모자란다 (${cost}냥 필요)` };
    const spot = this.spawnCell(ship);
    if (!spot) return { ok: false, text: '배에 설 자리가 없다' };
    inv.remove(Item.Coin, cost);
    const id = this.sim.entities.newId();
    const name = NAMES[(id * 5 + this.seq++) % NAMES.length];
    this.sim.entities.spawn(new CrewMember(id, p.id, ship.id, name, spot[0] + 0.5, spot[1], spot[2] + 0.5, 0));
    return { ok: true, text: `선원 ${name}을(를) 고용했다 (−${cost}냥)` };
  }

  private spawnCell(ship: Ship): Cell | null {
    const nav = new DeckNav(ship);
    const helm = stationsOf(ship).find((s) => s.kind === 'helm');
    const c = helm ? helm.stand : ([Math.floor((ship.minX + ship.maxX) / 2), ship.minY + 1, Math.floor((ship.minZ + ship.maxZ) / 2)] as Cell);
    return nav.nearestWalkable(c[0] + 0.5 + ((this.seq * 7) % 5) - 2, c[1], c[2] + 0.5 + ((this.seq * 3) % 5) - 2, 4);
  }

  /* ---------------- 매 틱 ---------------- */
  update(dt: number): void {
    this.planT += dt;
    this.assignT += dt;
    const planNow = this.planT >= PLAN_EVERY;
    if (planNow) this.planT = 0;
    const assignNow = this.assignT >= ASSIGN_EVERY;
    if (assignNow) this.assignT = 0;
    if (!planNow && !assignNow) return;
    const w = this.sim.wind(), ws = this.sim.windSpeed();
    for (const [shipId, o] of this.orders) {
      const ship = this.sim.getShip(shipId);
      if (!ship) {
        this.orders.delete(shipId);
        this.desired.delete(shipId);
        continue;
      }
      const crew = this.crewOf(shipId);
      if (!crew.length) {
        if (o.team === 'player') o.goto = null; // 선원이 없는 배에 남은 목적지는 나중에 고용한 선원이 따라가지 않게 지운다
        this.desired.delete(shipId);
        continue;
      }
      if (planNow) {
        const anchored = !!this.sim.anchorSystem.anchorOf(shipId);
        const d = this.pilot.compute(ship, o, w.x, w.z, ws, anchored);
        this.desired.set(shipId, d);
        if (d.arrived) {
          this.sim.events.push(crew[0].owner, '목적지에 도착했다', 'good');
          o.goto = null;
          o.sails = 'furl';
        }
        // 지시한 돛이 다 맞춰졌고 목적지가 없으면 임무 끝
        if (!o.goto && o.sails !== 'keep') {
          const target = o.sails === 'full' ? 1 : 0;
          if (ship.sailGroups.every((g) => Math.abs(g.set - target) < 0.03)) o.sails = 'keep';
        }
      }
      if (assignNow) this.assign(ship, o, crew);
    }
  }

  /** 필요한 자리마다 선원을 보낸다. 더 필요 없는 자리의 선원은 풀어 준다 */
  private assign(ship: Ship, o: ShipOrders, crew: CrewMember[]): void {
    const d = this.desired.get(ship.id);
    const stations = stationsOf(ship);
    const anchored = !!this.sim.anchorSystem.anchorOf(ship.id);
    const playerAtHelm = this.sim.players.some((p) => p.mounted === ship.id);
    const needed: Station[] = [];
    const want = (s: Station) => needed.push(s);
    const anchorJob = o.anchor !== 'keep' || (!!o.goto && anchored);
    for (const s of stations) if (s.kind === 'cannon' && o.fire) want(s);
    for (const s of stations) if (s.kind === 'anchor' && anchorJob) want(s);
    for (const s of stations) if (s.kind === 'helm' && !!o.goto && !playerAtHelm && !anchored) want(s);
    const rowOnly = !!d && d.rowOnly;
    for (const s of stations) if (s.kind === 'sail' && (o.sails !== 'keep' || (!!o.goto && !anchored)) && !rowOnly) want(s);
    const rowing = o.rowing !== 'off' || (d !== undefined && d.row !== 0);
    if (rowing) {
      // 노는 양쪽을 번갈아 채워야 곧게 간다 (한쪽만 저으면 배가 돈다)
      const mid = (ship.minX + ship.maxX + 1) / 2;
      const oars = stations.filter((s) => s.kind === 'oar');
      const left = oars.filter((s) => s.cell![0] + 0.5 < mid), right = oars.filter((s) => s.cell![0] + 0.5 >= mid);
      for (let i = 0; i < Math.max(left.length, right.length); i++) {
        if (right[i]) want(right[i]);
        if (left[i]) want(left[i]);
      }
    }
    const neededIds = new Set(needed.map((s) => s.id));
    // 풀어 주기
    for (const c of crew) {
      if (c.station && !neededIds.has(c.station)) {
        if (c.station.startsWith('oar:')) {
          const s = stations.find((x) => x.id === c.station);
          if (s?.cell) ship.setOarCmd(s.cell[0], s.cell[1], s.cell[2], 0);
        }
        c.station = null;
      }
    }
    // 새로 보내기: 가까운 쉬는 선원부터
    const taken = new Set(crew.filter((c) => c.station).map((c) => c.station!));
    for (const s of needed) {
      if (taken.has(s.id)) continue;
      let best: CrewMember | null = null;
      let bd = Infinity;
      for (const c of crew) {
        if (c.station || c.dead) continue;
        const dd = Math.hypot(c.x - s.stand[0], c.z - s.stand[2]);
        if (dd < bd) {
          bd = dd;
          best = c;
        }
      }
      if (!best) break;
      best.station = s.id;
      taken.add(s.id);
    }
  }

  /** 선원이 자리에 도착해 있는 동안 매 틱: 그 자리의 일을 사람 속도로 한다. 몸짓 이름을 돌려준다 */
  operate(crew: CrewMember, ship: Ship, st: Station, dt: number): string {
    const o = this.ordersOf(ship.id);
    const d = this.desired.get(ship.id);
    const S = CONFIG.ship.sail;
    const approach = (cur: number, target: number, rate: number) => cur + Math.max(-rate * dt, Math.min(rate * dt, target - cur));
    switch (st.kind) {
      case 'helm': {
        if (!d || d.steer === null || this.sim.players.some((p) => p.mounted === ship.id)) return 'none';
        ship.steer = approach(ship.steer, d.steer, CONFIG.ship.rudder.wheelRate * CREW_RATE);
        return 'steer';
      }
      case 'sail': {
        const g = ship.sailGroupById(st.group!);
        if (!g || !d) return 'none';
        let moved = false;
        if (d.sailSet !== null) {
          const ns = approach(g.set, d.sailSet, S.setRate * CREW_RATE);
          moved = Math.abs(ns - g.set) > 1e-6;
          g.set = Math.max(0, Math.min(1, ns));
        }
        const t = d.trim.get(g.id);
        if (t !== undefined && g.set > 0.05) {
          const [lo, hi] = trimRange(g);
          const nt = Math.max(lo, Math.min(hi, approach(g.trim, t, S.trimRate * CREW_RATE)));
          moved = moved || Math.abs(nt - g.trim) > 1e-6;
          g.trim = nt;
        }
        return moved ? 'pull' : 'none';
      }
      case 'oar': {
        if (!st.cell) return 'none';
        const row = d ? d.row : o.rowing === 'fwd' ? 1 : o.rowing === 'back' ? -1 : 0;
        ship.setOarCmd(st.cell[0], st.cell[1], st.cell[2], row);
        return row !== 0 ? 'row' : 'none';
      }
      case 'cannon': {
        if (!st.cell) return 'none';
        return this.operateCannon(crew, ship, st.cell);
      }
      case 'anchor': {
        const a = this.sim.anchorSystem.anchorOf(ship.id);
        if (o.anchor === 'drop' && !a && st.cell) {
          this.sim.dropAnchor(ship, st.cell[0], st.cell[1], st.cell[2]);
          o.anchor = 'keep';
          return 'pull';
        }
        if ((o.anchor === 'raise' || (d && d.needAnchorUp)) && a) {
          if (!a.hoisting) this.sim.anchorSystem.setHoisting(ship.id, true);
          return 'pull';
        }
        if (!a && o.anchor === 'raise') o.anchor = 'keep';
        if (o.anchor === 'drop' && a) o.anchor = 'keep';
        return 'none';
      }
    }
  }

  /** 포수: 장전하고(플레이어 선원은 주인의 포탄·화약을 쓴다) 가까운 적을 겨눠 쏜다 */
  private operateCannon(crew: CrewMember, ship: Ship, cell: Cell): string {
    const sim = this.sim;
    const [cx, cy, cz] = cell;
    if (!sim.combat.cannonReady(ship.id, cx, cy, cz) && !sim.combat.cannonLoaded({ kind: 'ship', ship, x: cx, y: cy, z: cz, nx: 0, ny: 0, nz: 0, dist: 0, id: 0 })) {
      // 장전: 해적 같은 AI 는 그냥 채우고, 플레이어 선원은 주인의 인벤토리를 쓴다
      if (crew.team === 'player') {
        const owner = sim.players.find((p) => p.id === crew.owner);
        if (!owner) return 'none';
        const inv = sim.inventoryOf(owner);
        if (!inv.has(Item.Cannonball) || !inv.has(Item.Gunpowder)) return 'none';
        inv.remove(Item.Cannonball, 1);
        inv.remove(Item.Gunpowder, 1);
      }
      sim.combat.loadCannon(ship.id, cx, cy, cz);
      return 'pull';
    }
    const from = ship.localToWorld(cx + 0.5, cy + 0.5, cz + 0.5, { x: 0, y: 0, z: 0 });
    const foe = sim.combat.nearestFoe(crew.team, from.x, from.y, from.z, 115, crew.id);
    if (!foe) return 'none';
    // 목표의 속도(배 위에 있으면 그 배의 속도)만큼 앞질러 겨눈다
    const R0 = Math.hypot(foe.x - from.x, foe.z - from.z);
    const t = R0 / 40;
    const tx = foe.x + foe.vx * t, tz = foe.z + foe.vz * t, ty = foe.y + 1;
    const dx = tx - from.x, dz = tz - from.z, R = Math.hypot(dx, dz) || 1;
    const v = 46, g = 14;
    const elev = Math.atan2(ty - from.y, R) + 0.5 * Math.asin(Math.min(0.95, (g * R) / (v * v)));
    const hx = dx / R, hz = dz / R;
    const fired = sim.combat.crewFireCannon(ship.id, cx, cy, cz, ship, Math.cos(elev) * hx, Math.sin(elev), Math.cos(elev) * hz, crew.team, crew.id, crew.owner);
    return fired ? 'pull' : 'aim';
  }

  /* ---------------- 저장 ---------------- */
  snapshot(): OrdersSnapshot[] {
    return [...this.orders].map(([ship, o]) => ({ ship, sails: o.sails, rowing: o.rowing, goto: o.goto, team: o.team, fire: o.fire }));
  }

  /** 접속자: 호스트가 보낸 지침을 그 배에만 덮어쓴다 */
  apply(list: readonly OrdersSnapshot[]): void {
    for (const s of list) {
      const o = this.ordersOf(s.ship);
      o.sails = s.sails;
      o.rowing = s.rowing;
      o.goto = s.goto;
      o.team = s.team ?? 'player';
      o.fire = !!s.fire;
    }
  }

  restore(list: OrdersSnapshot[] | undefined): void {
    this.orders.clear();
    for (const s of list ?? []) {
      const o = this.ordersOf(s.ship);
      o.sails = s.sails;
      o.rowing = s.rowing;
      o.goto = s.goto;
      o.team = s.team ?? 'player';
      o.fire = !!s.fire;
      o.origin = null; // 불러온 뒤에는 현재 위치에서 다시 기준 항로를 잡는다
    }
  }
}
