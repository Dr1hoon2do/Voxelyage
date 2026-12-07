/**
 * GameGuest — 접속하는 쪽. 호스트가 보낸 상태로 "복제 세계"(Sim)를 맞춰 두고, 화면은 이 복제 세계를 그린다.
 * 복제 세계는 틱을 돌리지 않는다: 위치와 배, 엔티티, 바뀐 블록은 호스트가 보낸 대로 덮어쓴다.
 * 입력과 명령은 호스트로 보낸다.
 * 내 이동은 이 화면이 먼저 계산한다(예측): 같은 플레이어 물리를 복제 세계에서 직접 돌리고, 호스트가 처리한 결과와 비교해 조금씩 맞춘다.
 * 배 위에 있거나 조타·돛줄·노·수레를 잡았거나 죽었을 때는 예측하지 않고 호스트가 준 위치를 보간해 쓴다.
 * 상태는 일정한 간격으로 오므로, 화면은 받은 상태를 그대로 쓰지 않고 조금 지난 시각의 모습을 두 상태 사이에서 보간해 그린다 (present).
 */
import { CONFIG } from '../core/config';
import { TICK_DT } from '../core/constants';
import { Sim } from '../sim';
import type { EntitySnapshot } from '../entity/entity';
import { Inventory } from '../gameplay/items';
import { Ship } from '../ships/ship';
import type { V3 } from '../core/math3d';
import type { PlayerInput, PlayerState } from '../player';
import type { ClientCommand, CommandResult } from '../protocol';
import type { SimNote } from '../systems/events';
import { makeProof, makeVerifier } from './auth';
import { decode, encode } from './codec';
import type { Link } from './link';
import { NET_TIMEOUT_MS, NET_VERSION, type ClientMsg, type HostMsg, type RoomRules, type StateMsg } from './messages';

export type JoinError = 'version' | 'nick' | 'full' | 'online' | 'password' | 'protocol' | 'closed';

export class JoinFailed extends Error {
  constructor(readonly reason: JoinError) {
    super(`접속 실패: ${reason}`);
  }
}

export interface JoinOptions {
  nick: string;
  /** 비밀번호 또는 저장해 둔 검증값 (둘 중 하나) */
  password?: string;
  verifier?: string;
  build: string;
  kdfIterations?: number;
}

/** 접속 전에 호스트가 알려 주는 방 소개 */
export interface RoomInfo {
  world: string;
  name: string;
  rules: RoomRules;
}

/** 한 번 받은 상태에서 움직이는 것들의 자세 */
interface Pose {
  t: number;
  players: Map<number, [number, number, number]>;
  ships: Map<number, { p: [number, number, number]; q: [number, number, number, number] }>;
  ents: Map<number, [number, number, number]>;
}

/** 화면은 이만큼(ms) 지난 모습을 그린다: 상태 간격(약 33ms)보다 조금 길어야 늦게 온 상태에도 끊기지 않는다 */
const RENDER_DELAY = 90;
const MAX_POSES = 8;
/** 예측과 호스트 결과가 이만큼(m) 넘게 어긋나면 한 번에 맞추고, 그 안이면 조금씩 맞춘다 */
const SNAP_DIST = 2.5;
const NUDGE = 0.2;
const HIST = 180;

export class GameGuest {
  /** 복제 세계 */
  readonly sim: Sim;
  /** 내 플레이어 (복제 세계 안의 객체: 상태가 올 때마다 값이 덮어써진다) */
  me: PlayerState;
  readonly rules: RoomRules;
  /** 플레이어 id -> 손에 든 아이템 */
  readonly held = new Map<number, number>();
  /** 지금 접속 중인 플레이어 id -> 닉네임 */
  names = new Map<number, string>();
  /** 호스트가 보낸 소식(토스트 거리) */
  onNotes: ((notes: SimNote[]) => void) | null = null;
  /** 채팅 한 줄이 왔다 (내가 보낸 것도 호스트를 거쳐 돌아온다) */
  onChat: ((from: string, text: string) => void) | null = null;
  onClose: (() => void) | null = null;
  lastTick = 0;
  /** 이 서버에서 쓴 비밀번호 검증값 (다음 접속 때 비밀번호 대신 쓰도록 저장한다) */
  verifier = '';
  private readonly poses: Pose[] = [];
  /** 호스트가 보내 온 엔티티의 마지막 내용 */
  private readonly entCache = new Map<number, EntitySnapshot>();
  private seq = 0;
  /** 보낸 입력 번호별로, 그 입력까지 계산한 내 예측 위치 */
  private readonly hist: { seq: number; x: number; y: number; z: number; ship: number; l: V3 | null }[] = [];
  /** 지금 내 이동을 이 화면에서 먼저 계산하고 있는가 (화면이 카메라를 틱 보간으로 그릴지 정한다) */
  predicting = false;
  private nextCmd = 1;
  private lastRecv = Date.now();
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private gone = false;
  private readonly waiting = new Map<number, (r: CommandResult) => void>();

  private constructor(private readonly link: Link, sim: Sim, readonly playerId: number, rules: RoomRules, names: Record<number, string>) {
    this.sim = sim;
    this.names = new Map(Object.entries(names).map(([k, v]) => [Number(k), v]));
    this.rules = rules;
    this.me = sim.players.find((p) => p.id === playerId)!;
    link.onMessage = (t) => {
      this.lastRecv = Date.now();
      this.onMsg(decode<HostMsg>(t));
    };
    // 방장 쪽이 꺼지거나 네트워크가 죽어도 연결 끊김 알림이 안 오는 경우가 있다: 일정 시간 아무것도 안 오면 끊긴 것으로 본다
    this.watchdog = setInterval(() => {
      this.link.send(encode({ t: 'ping' } satisfies ClientMsg)); // 입력을 안 보내는 동안(메뉴)에도 방장이 살아 있음을 알 수 있게 한다
      if (typeof document !== 'undefined' && document.hidden) this.lastRecv = Date.now(); // 이 탭이 백그라운드로 멈춰 있던 시간은 세지 않는다
      if (Date.now() - this.lastRecv > NET_TIMEOUT_MS) {
        this.link.close();
        this.dropped();
      }
    }, 1000);
    link.onClose = () => this.dropped();
  }

  /** 연결이 끊겼다 (한 번만 알린다) */
  private dropped(): void {
    if (this.gone) return;
    this.gone = true;
    clearInterval(this.watchdog);
    for (const w of this.waiting.values()) w({ ok: false, text: '연결이 끊겼다' });
    this.waiting.clear();
    this.onClose?.();
  }

  /** 연결을 열고 호스트의 방 소개를 받는다. 소개를 본 뒤 join 으로 닉네임과 비밀번호를 보낸다 */
  static open(link: Link): Promise<{ info: RoomInfo; join(o: JoinOptions): Promise<GameGuest> }> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new JoinFailed('protocol')), 8000);
      link.onClose = () => {
        clearTimeout(timer);
        reject(new JoinFailed('closed'));
      };
      link.onMessage = (text) => {
        const m = decode<HostMsg>(text);
        if (m.t !== 'info') return;
        clearTimeout(timer);
        resolve({ info: { world: m.world, name: m.name, rules: m.rules }, join: (o) => GameGuest.login(link, o) });
      };
    });
  }

  /** 호스트에 접속한다 (방 소개 확인 없이 한 번에) */
  static async join(link: Link, o: JoinOptions): Promise<GameGuest> {
    return (await GameGuest.open(link)).join(o);
  }

  /** 닉네임과 비밀번호로 인증을 마치고 첫 세계를 받으면 끝난다. 실패하면 JoinFailed */
  private static login(link: Link, o: JoinOptions): Promise<GameGuest> {
    return new Promise((resolve, reject) => {
      const fail = (r: JoinError) => reject(new JoinFailed(r));
      const send = (m: ClientMsg) => link.send(encode(m));
      let verifier = '';
      link.onClose = () => fail('closed');
      link.onMessage = async (text) => {
        const m = decode<HostMsg>(text);
        if (m.t === 'reject') return fail(m.reason);
        if (m.t === 'challenge') {
          verifier = o.verifier ?? (await makeVerifier(o.password ?? '', m.salt, o.kdfIterations));
          send({ t: 'auth', proof: await makeProof(verifier, m.nonce), verifier: m.isNew ? verifier : undefined });
        } else if (m.t === 'welcome') {
          const sim = Sim.restore(m.snapshot, { autoGenerate: true });
          sim.world.loadSaved(m.chunks);
          const g = new GameGuest(link, sim, m.playerId, m.rules, m.names);
          g.verifier = verifier;
          resolve(g);
        }
      };
      send({ t: 'hello', net: NET_VERSION, build: o.build, nick: o.nick });
    });
  }

  /** 이번 틱의 입력과 시선을 보낸다 */
  sendInput(input: PlayerInput, yaw: number, pitch: number): void {
    const seq = ++this.seq;
    this.predicting = this.canPredict();
    if (this.predicting) {
      this.stepLocal(input);
      const me = this.me;
      this.hist.push({ seq, x: me.x, y: me.y, z: me.z, ship: this.ride?.id ?? 0, l: this.ride ? { ...this.ride.l } : null });
      if (this.hist.length > HIST) this.hist.shift();
    } else {
      this.hist.length = 0;
      this.ride = null;
    }
    this.link.send(encode({ t: 'input', input, yaw, pitch, seq } satisfies ClientMsg));
  }

  /** 배 위에 있는 동안 내 몸이 붙어 있는 배와 그 배 기준 위치 (배는 화면에 그려지는 자세로 움직이므로, 몸을 배에 붙여 따라가게 한다) */
  private ride: { id: number; l: V3 } | null = null;

  private canPredict(): boolean {
    const p = this.me;
    return !p.dead && !p.mounted && !p.rope && !p.oar && !p.cart;
  }

  /** 복제 세계의 물리를 내 플레이어 하나만 한 틱 돌린다 (배는 호스트가 준 자세에 고정된 발판으로 둔다) */
  private stepLocal(input: PlayerInput): void {
    const sim = this.sim, p = this.me;
    p.px = p.x;
    p.py = p.y;
    p.pz = p.z;
    const inv = sim.inventories.get(p.id);
    p.speedMul = (inv ? inv.speedMul() : 1) * sim.thirst.debuffMul(p);
    p.jumpMul = inv ? inv.jumpMul() : 1;
    p.mass = CONFIG.player.bodyMass + (inv ? inv.totalMass() : 0);
    for (const sh of sim.ships) sh.pinned = true;
    this.present(performance.now()); // 배는 화면에 그려지는 자세로 둔다
    const ride = this.ride && sim.getShip(this.ride.id);
    if (ride && this.ride) {
      const t = ride.localToWorld(this.ride.l.x, this.ride.l.y, this.ride.l.z, { x: 0, y: 0, z: 0 });
      sim.physics.players.shift(p, t.x - p.x, t.y - p.y, t.z - p.z); // 배가 움직인 만큼 몸도 따라간다
    }
    const w = sim.wind();
    sim.physics.step(sim.ships, TICK_DT, { world: sim.world, windX: w.x, windZ: w.z, windSpeed: sim.windSpeed() }, sim, [{ p, input: sim.vitals.filterInput(p, input) }], [], [], sim.entityPoses());
    this.updateRide();
  }

  /** 걷고 난 뒤: 배 위에 서 있거나 (뛰어올라) 공중에 있으면 그 배에 계속 붙어 있고, 뭍이나 물에 닿으면 떨어진다 */
  private updateRide(): void {
    const sim = this.sim, p = this.me;
    const id = p.groundShip || (this.ride && !p.onGround && !p.inWater && !p.fly ? this.ride.id : 0);
    const ship = id ? sim.getShip(id) : undefined;
    this.ride = ship ? { id, l: ship.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 }) } : null;
  }

  /** 호스트가 처리한 입력 번호의 위치와 내 예측을 비교해 어긋난 만큼 맞춘다 */
  private reconcile(ack: number, host: PlayerState): void {
    const i = this.hist.findIndex((h) => h.seq === ack);
    if (i < 0) return;
    const h = this.hist[i];
    this.hist.splice(0, i);
    // 배 위에서는 배 기준 위치로 비교한다 (배 자세가 호스트와 화면이 달라도 어긋나 보이지 않는다)
    const ship = h.l && (host.groundShip === h.ship || !host.onGround) ? this.sim.getShip(h.ship) : undefined;
    let ex: number, ey: number, ez: number;
    if (ship && h.l) {
      const hl = ship.worldToLocal(host.x, host.y, host.z, { x: 0, y: 0, z: 0 });
      ex = hl.x - h.l.x;
      ey = hl.y - h.l.y;
      ez = hl.z - h.l.z;
    } else {
      ex = host.x - h.x;
      ey = host.y - h.y;
      ez = host.z - h.z;
    }
    const dist = Math.hypot(ex, ey, ez);
    if (dist < 0.01) return;
    const f = dist > SNAP_DIST ? 1 : NUDGE;
    const cx = ex * f, cy = ey * f, cz = ez * f;
    if (ship) {
      const d = ship.dirToWorld(cx, cy, cz, { x: 0, y: 0, z: 0 });
      this.sim.physics.players.shift(this.me, d.x, d.y, d.z);
      if (this.ride?.id === h.ship) {
        this.ride.l.x += cx;
        this.ride.l.y += cy;
        this.ride.l.z += cz;
      }
      for (const e of this.hist) {
        if (e.l && e.ship === h.ship) {
          e.l.x += cx;
          e.l.y += cy;
          e.l.z += cz;
        } else {
          e.x += d.x;
          e.y += d.y;
          e.z += d.z;
        }
      }
      return;
    }
    this.sim.physics.players.shift(this.me, cx, cy, cz);
    for (const e of this.hist) {
      e.x += cx;
      e.y += cy;
      e.z += cz;
    }
  }

  /** 명령 하나를 보내고 결과를 기다린다 */
  command(cmd: ClientCommand): Promise<CommandResult> {
    const id = this.nextCmd++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.link.send(encode({ t: 'cmd', id, cmd } satisfies ClientMsg));
    });
  }

  /** 채팅 한 줄을 보낸다 */
  say(text: string): void {
    this.link.send(encode({ t: 'chat', text } satisfies ClientMsg));
  }

  leave(): void {
    this.gone = true;
    clearInterval(this.watchdog);
    this.link.close();
  }

  private onMsg(m: HostMsg): void {
    if (m.t === 'cmdResult') {
      this.waiting.get(m.id)?.(m.result);
      this.waiting.delete(m.id);
    } else if (m.t === 'chat') this.onChat?.(m.from, m.text);
    else if (m.t === 'pvp') this.sim.room.pvp = this.rules.pvp = m.on;
    else if (m.t === 'state') this.applyState(m);
  }

  private applyState(m: StateMsg): void {
    const sim = this.sim;
    this.lastTick = m.tick;
    sim.time = m.time;
    // 플레이어: 객체를 그대로 두고 값만 덮어쓴다 (화면이 들고 있는 참조가 유지된다)
    for (const np of m.players) {
      const cur = sim.players.find((p) => p.id === np.id);
      if (!cur) sim.players.push({ ...np });
      else if (cur.id === this.playerId) {
        // 시선은 내 화면이 정한다: 호스트가 돌려준 (조금 전의) 시선으로 덮으면 화면이 뒤로 끌린다
        // 예측 중에는 이동 관련 값도 내 화면이 정한다 (호스트 결과와의 차이는 아래에서 조금씩 맞춘다)
        const keep = this.predicting
          ? { x: cur.x, y: cur.y, z: cur.z, px: cur.px, py: cur.py, pz: cur.pz, vx: cur.vx, vy: cur.vy, vz: cur.vz, onGround: cur.onGround, inWater: cur.inWater, headUnder: cur.headUnder, groundShip: cur.groundShip, wetT: cur.wetT, fly: cur.fly, yaw: cur.yaw, pitch: cur.pitch }
          : { yaw: cur.yaw, pitch: cur.pitch };
        Object.assign(cur, np, keep);
      } else Object.assign(cur, np);
    }
    this.me = sim.players.find((p) => p.id === this.playerId) ?? this.me;
    this.names = new Map(Object.entries(m.names).map(([k, v]) => [Number(k), v]));
    this.held.clear();
    for (const k of Object.keys(m.held)) this.held.set(Number(k), m.held[Number(k)]);
    // 선박: 새 배는 통째로, 있던 배는 움직임만, 없어진 배는 지운다
    for (const full of m.shipsFull) {
      sim.ships = sim.ships.filter((s) => s.id !== full.id);
      sim.ships.push(Ship.deserialize(full));
    }
    const live = new Set(m.shipIds);
    sim.ships = sim.ships.filter((s) => live.has(s.id));
    for (const ns of m.ships) {
      const ship = sim.ships.find((s) => s.id === ns.id);
      if (!ship) continue;
      [ship.x, ship.y, ship.z] = ns.pos as [number, number, number];
      ship.q.set(ns.q[0], ns.q[1], ns.q[2], ns.q[3]);
      ship.updateR();
      [ship.vx, ship.vy, ship.vz] = ns.v as [number, number, number];
      [ship.wx, ship.wy, ship.wz] = ns.w as [number, number, number];
      ship.steer = ns.steer;
      ship.oarCmd.set(ns.oc.slice(0, ship.oarCmd.length));
      ship.wheelSpin.set(ns.ws.slice(0, ship.wheelSpin.length));
      for (const sg of ns.sg) {
        const g = ship.sailGroupAt(sg.c[0], sg.c[1], sg.c[2]);
        if (g) {
          g.set = sg.set;
          g.trim = sg.trim;
        }
      }
    }
    if (this.predicting && m.ack >= 0) {
      const host = m.players.find((q) => q.id === this.playerId);
      if (host) this.reconcile(m.ack, host);
    }
    // 바뀐 블록
    const touchedShips = new Set<Ship>();
    for (const b of m.blocks) {
      if (b.s === 0) sim.world.setBlock(b.x, b.y, b.z, b.id);
      else {
        const ship = sim.ships.find((s) => s.id === b.s);
        if (ship) {
          ship.body.setBlock(b.x, b.y, b.z, b.id);
          touchedShips.add(ship);
        }
      }
    }
    for (const s of touchedShips) s.refresh();
    // 남이 캐고 있는 블록의 균열 (같은 틱에 부서진 블록이면 위에서 이미 피해가 지워졌다)
    for (const d of m.dmg ?? []) {
      if (d.s === 0) sim.world.setDamage(d.x, d.y, d.z, d.v);
      else sim.ships.find((s) => s.id === d.s)?.body.setDamage(d.x, d.y, d.z, d.v);
    }
    // 엔티티: 호스트는 가까운 것 중 바뀐 것만 보내므로, 받은 것을 모아 둔 목록에 합쳐서 세계를 다시 맞춘다
    for (const id of m.entGone) this.entCache.delete(id);
    for (const e of m.entities) this.entCache.set(e.id, e);
    sim.entities.restoreNet([...this.entCache.values()], m.nextEntityId);
    sim.drops = m.drops.map((d) => ({ ...d, vx: 0, vy: 0, vz: 0, ship: 0 }));
    sim.anchorSystem.restore(m.anchors);
    if (m.items) sim.items.restore(m.items);
    if (m.inv) {
      const inv = Inventory.from(m.inv, sim.items);
      inv.clock = sim.clock;
      sim.inventories.set(this.playerId, inv);
    }
    if (m.skills) sim.skills.apply(this.playerId, m.skills);
    if (m.states) sim.blockStates.restoreWorld(m.states);
    if (m.cannons) sim.combat.setLoadedCannons(m.cannons);
    if (m.weather !== undefined) sim.weatherOverride = m.weather;
    if (m.orders?.length) sim.crew.apply(m.orders);
    for (const ss of m.shipStates ?? []) sim.ships.find((sh) => sh.id === ss.id)?.applyStates(ss.states);
    for (const f of m.fx) sim.effects.push(f.kind, f.x, f.y, f.z, f.size);
    if (m.notes.length) this.onNotes?.(m.notes);
    this.recordPose(m.players);
    if (this.ride) this.present(performance.now()); // 배는 다시 화면에 그려지는 자세로
  }

  private recordPose(players: readonly PlayerState[]): void {
    const sim = this.sim;
    const pose: Pose = { t: performance.now(), players: new Map(), ships: new Map(), ents: new Map() };
    for (const p of players) pose.players.set(p.id, [p.x, p.y, p.z]);
    for (const sh of sim.ships) pose.ships.set(sh.id, { p: [sh.x, sh.y, sh.z], q: [sh.q.x, sh.q.y, sh.q.z, sh.q.w] });
    for (const e of sim.entities.list) pose.ents.set(e.id, [e.x, e.y, e.z]);
    this.poses.push(pose);
    if (this.poses.length > MAX_POSES) this.poses.shift();
  }

  /** 매 프레임, 그리기 전에: 움직이는 것들을 (지금 - 지연) 시각의 모습으로 맞춘다 */
  present(nowMs: number): void {
    const n = this.poses.length;
    if (n < 2) return;
    const rt = nowMs - RENDER_DELAY;
    let i = n - 1;
    while (i > 0 && this.poses[i - 1].t >= rt) i--; // poses[i-1] 이 rt 이전, poses[i] 가 이후가 되게
    const a = this.poses[Math.max(0, i - 1)], b = this.poses[i];
    const k = b === a ? 1 : Math.min(1, Math.max(0, (rt - a.t) / (b.t - a.t)));
    const lerp = (u: number, v: number) => u + (v - u) * k;
    // 순간이동(부활 등)처럼 크게 벌어진 것은 사이를 훑지 않고 바로 맞춘다
    const near = (f: readonly number[], t: readonly number[]) => Math.hypot(f[0] - t[0], f[1] - t[1], f[2] - t[2]) < 8;
    const sim = this.sim;
    for (const p of sim.players) {
      if (p.id === this.playerId && this.predicting) continue; // 내 몸은 이 화면이 직접 움직이는 중
      const pa = a.players.get(p.id), pb = b.players.get(p.id);
      if (!pb) continue;
      const f = pa && near(pa, pb) ? pa : pb;
      p.x = lerp(f[0], pb[0]);
      p.y = lerp(f[1], pb[1]);
      p.z = lerp(f[2], pb[2]);
    }
    for (const sh of sim.ships) {
      const sb = b.ships.get(sh.id);
      if (!sb) continue;
      const sa0 = a.ships.get(sh.id);
      const sa = sa0 && near(sa0.p, sb.p) ? sa0 : sb;
      sh.x = lerp(sa.p[0], sb.p[0]);
      sh.y = lerp(sa.p[1], sb.p[1]);
      sh.z = lerp(sa.p[2], sb.p[2]);
      // 회전: 가까운 쪽으로 선형 보간 후 정규화 (한 틱 사이의 작은 각도라서 충분하다)
      const dot = sa.q[0] * sb.q[0] + sa.q[1] * sb.q[1] + sa.q[2] * sb.q[2] + sa.q[3] * sb.q[3];
      const sg = dot < 0 ? -1 : 1;
      let qx = lerp(sa.q[0] * sg, sb.q[0]), qy = lerp(sa.q[1] * sg, sb.q[1]), qz = lerp(sa.q[2] * sg, sb.q[2]), qw = lerp(sa.q[3] * sg, sb.q[3]);
      const len = Math.hypot(qx, qy, qz, qw) || 1;
      qx /= len; qy /= len; qz /= len; qw /= len;
      sh.q.set(qx, qy, qz, qw);
      sh.updateR();
      // 화면의 틱 보간이 따로 끼어들지 않도록 직전 자세도 같은 값으로 둔다
      sh.px = sh.x; sh.py = sh.y; sh.pz = sh.z;
      sh.pq.copy(sh.q);
    }
    for (const e of sim.entities.list) {
      const eb = b.ents.get(e.id);
      if (!eb) continue;
      const ea0 = a.ents.get(e.id);
      const ea = ea0 && near(ea0, eb) ? ea0 : eb;
      e.x = lerp(ea[0], eb[0]);
      e.y = lerp(ea[1], eb[1]);
      e.z = lerp(ea[2], eb[2]);
    }
  }
}
