/**
 * GameHost — 시뮬레이션을 돌리는 쪽(방장). 접속자(Link)를 받아 닉네임과 비밀번호를 확인하고,
 * 매 틱 접속자들의 입력을 모아 sim.tick 에 넘기고, 몇 틱마다 상태를 보낸다.
 * 방장 자신도 가상 연결(loopbackPair)로 같은 길을 써서 접속한다 (단일 플레이 = 접속자가 방장뿐인 방).
 */
import { TICK_DT } from '../core/constants';
import { emptyInput, type PlayerInput, type PlayerState } from '../player';
import type { Sim, SimSnapshot } from '../sim';
import type { Ship } from '../ships/ship';
import { isInstanceKey } from '../gameplay/itemInstances';
import { makeProof, randomHex, validNick } from './auth';
import { decode, encode } from './codec';
import type { Link } from './link';
import type { EntitySnapshot } from '../entity/entity';
import { NET_TIMEOUT_MS, NET_VERSION, type ClientMsg, type HostMsg, type NetShip, type RoomRules, type StateMsg } from './messages';

/** 계정: 닉네임, 소금, 비밀번호 검증값, 그 계정의 플레이어 id */
export interface Account {
  nick: string;
  salt: string;
  verifier: string;
  playerId: number;
}

interface Session {
  link: Link;
  nick: string;
  stage: 'hello' | 'auth' | 'play';
  nonce: string;
  salt: string;
  account: Account | null;
  isNew: boolean;
  queue: { input: PlayerInput; yaw: number; pitch: number; seq: number }[];
  /** 이번 틱에 처리한 입력 번호 (되풀이한 틱이면 -1) */
  acked: number;
  last: PlayerInput;
  look: { yaw: number; pitch: number };
  knownShips: Set<number>;
  /** 이 접속자에게 마지막으로 보낸 엔티티 id -> 내용(JSON) */
  entJson: Map<number, string>;
  /** 이 접속자에게 마지막으로 보낸 배 id -> 움직임(JSON) */
  shipJson: Map<number, string>;
  ordersJson: Map<number, string>;
  cannonsJson: string;
  weatherJson: string;
  invJson: string;
  skillsJson: string;
  statesJson: string;
  shipStatesJson: Map<number, string>;
  /** 입력이 안 온 연속 틱 수 */
  idle: number;
  /** 이 접속자에게서 마지막으로 뭔가 온 시각 (ms) */
  lastRecv: number;
}

export interface HostOptions {
  /** 게임 빌드 식별자: 다르면 접속을 막는다 */
  build: string;
  /** 이 세계의 고유 id 와 이름 (접속자가 서버를 알아보고 저장한 계정을 찾는 데 쓴다) */
  worldId?: string;
  worldName?: string;
  rules?: RoomRules;
  accounts?: Account[];
  /** 몇 틱마다 상태를 보내나 (기본 3: 초당 20번) */
  sendEvery?: number;
}

const CHAT_MAX = 120;
const MAX_QUEUE = 6;
/** 이 거리(m, 수평) 안의 것만 보낸다: 엔티티, 바닥 아이템, 배(배 반지름을 더해서) */
const ENTITY_RANGE = 192;
const DROP_RANGE = 96;
const SHIP_RANGE = 480;
/** 이만큼(틱) 입력이 없으면 입력을 비운다 */
const IDLE_TICKS = 12;

export class GameHost {
  readonly accounts = new Map<string, Account>();
  readonly rules: RoomRules;
  private readonly sessions = new Set<Session>();
  private readonly pendingBlocks: StateMsg['blocks'] = [];
  private pendingFx: StateMsg['fx'] = [];
  /** 이번 틱에 바뀐 블록 피해: 같은 칸은 마지막 값 하나만 보낸다 */
  private readonly pendingDamage = new Map<string, NonNullable<StateMsg['dmg']>[number]>();
  private readonly watchedShips = new Set<Ship>();
  private tick = 0;
  /** 접속하지 않은 사람의 캐릭터: 세계에서는 빠져 있고(보이지도 맞지도 않는다) 저장에는 들어간다 */
  private readonly parked = new Map<number, PlayerState>();
  private localNick = '';
  private localId = 0;
  private readonly sendEvery: number;
  private readonly build: string;
  private readonly worldId: string;
  private readonly worldName: string;

  constructor(readonly sim: Sim, opts: HostOptions) {
    this.build = opts.build;
    this.worldId = opts.worldId ?? '';
    this.worldName = opts.worldName ?? '';
    this.rules = opts.rules ?? { maxPlayers: 4, pvp: false };
    this.sendEvery = opts.sendEvery ?? 2;
    for (const a of opts.accounts ?? []) this.accounts.set(a.nick, a);
    sim.world.watchers.push((x, y, z, id) => this.pendingBlocks.push({ s: 0, x, y, z, id }));
    sim.world.damageWatchers.push((x, y, z, v) => this.noteDamage(0, x, y, z, v));
    sim.effects.watchers.push((f) => this.pendingFx.push(f));
  }

  private noteDamage(s: number, x: number, y: number, z: number, v: number): void {
    this.pendingDamage.set(`${s},${x},${y},${z}`, { s, x, y, z, v: Math.round(v * 100) / 100 });
  }

  /** 방장 자신의 플레이어를 닉네임에 묶는다 (이 계정으로는 다른 사람이 접속할 수 없다: 검증값이 없다) */
  /** 채팅을 받은 쪽(방장 화면)이 글을 보여 주는 곳 */
  onChat: ((from: string, text: string) => void) | null = null;

  /** 채팅 한 줄: 접속 중인 모두에게 보내고 방장 화면에도 보인다. 방장이 말할 때는 from 을 안 주면 방장 닉네임 */
  say(from: string | null, text: string): void {
    const t = text.trim().slice(0, CHAT_MAX);
    if (!t) return;
    const name = from ?? this.localNick;
    for (const s of this.sessions) if (s.stage === 'play') this.send(s, { t: 'chat', from: name, text: t });
    this.onChat?.(name, t);
  }

  /** PvP 를 켜거나 끈다 (방장만, 세계를 만든 뒤에도 바꿀 수 있다). 접속자에게도 알린다 */
  setPvp(on: boolean): void {
    if (this.sim.room.pvp === on) return;
    this.sim.room.pvp = on;
    this.rules.pvp = on;
    for (const s of this.sessions) if (s.stage === 'play') this.send(s, { t: 'pvp', on });
    this.say('알림', on ? 'PvP 가 켜졌다' : 'PvP 가 꺼졌다');
  }

  bindLocal(nick: string, playerId: number): void {
    this.localNick = nick;
    this.localId = playerId;
    this.accounts.set(nick, { nick, salt: '', verifier: '', playerId });
  }

  /** 지금 접속 중인 닉네임들 (방장 제외) */
  online(): string[] {
    return [...this.sessions].filter((s) => s.stage === 'play').map((s) => s.nick);
  }

  /** 접속 중인 플레이어 id -> 닉네임 (방장 포함) */
  names(): Record<number, string> {
    const out: Record<number, string> = {};
    if (this.localId) out[this.localId] = this.localNick;
    for (const s of this.sessions) if (s.stage === 'play' && s.account) out[s.account.playerId] = s.nick;
    return out;
  }

  /** 저장할 계정 목록 */
  accountList(): Account[] {
    return [...this.accounts.values()].filter((a) => a.verifier); // 방장 자신의 계정(검증값 없음)은 저장하지 않는다: 열 때마다 다시 묶는다
  }

  /** 접속자 한 명을 받는다 */
  accept(link: Link): void {
    const s: Session = { link, nick: '', stage: 'hello', nonce: '', salt: '', account: null, isNew: false, queue: [], acked: -1, last: emptyInput(), look: { yaw: 0, pitch: 0 }, knownShips: new Set(), entJson: new Map(), shipJson: new Map(), ordersJson: new Map(), cannonsJson: '', weatherJson: '', invJson: '', skillsJson: '', statesJson: '', shipStatesJson: new Map(), idle: 0, lastRecv: Date.now() };
    this.sessions.add(s);
    this.send(s, { t: 'info', world: this.worldId, name: this.worldName, rules: this.rules });
    link.onMessage = (text) => {
      s.lastRecv = Date.now();
      let msg: ClientMsg;
      try {
        msg = decode<ClientMsg>(text);
      } catch {
        return;
      }
      void this.onMsg(s, msg);
    };
    link.onClose = () => this.end(s);
  }

  /** 접속자 한 명이 나갔다: 캐릭터를 세계에서 뺀다 */
  private end(s: Session): void {
    this.sessions.delete(s);
    if (s.stage !== 'play' || !s.account) return;
    const p = this.sim.players.find((q) => q.id === s.account!.playerId);
    if (!p || p.id === this.localId) return;
    this.parked.set(p.id, p);
    this.sim.removePlayer(p);
  }

  /** 저장에서 불러온 세계: 방장 말고는 모두 접속하지 않은 사람이다 */
  adoptSaved(localId: number): void {
    for (const p of [...this.sim.players]) {
      if (p.id === localId) continue;
      this.parked.set(p.id, p);
      this.sim.removePlayer(p);
    }
  }

  /** 접속하지 않은 사람 포함, 저장할 세계 스냅샷 (계정과 방장의 플레이어 id 포함) */
  saveSnapshot(): SimSnapshot {
    const snap = this.sim.snapshot();
    snap.players = [...snap.players, ...[...this.parked.values()].map((p) => ({ ...p }))];
    snap.accounts = this.accountList();
    snap.hostPlayer = this.localId || undefined;
    return snap;
  }

  private send(s: Session, m: HostMsg): void {
    s.link.send(encode(m));
  }

  private reject(s: Session, reason: Extract<HostMsg, { t: 'reject' }>['reason']): void {
    this.send(s, { t: 'reject', reason });
    s.link.close();
    this.sessions.delete(s);
  }

  private playerOf(s: Session): PlayerState | undefined {
    return s.account ? this.sim.players.find((p) => p.id === s.account!.playerId) : undefined;
  }

  private async onMsg(s: Session, m: ClientMsg): Promise<void> {
    if (m.t === 'hello' && s.stage === 'hello') {
      if (m.net !== NET_VERSION || m.build !== this.build) return this.reject(s, 'version');
      if (!validNick(m.nick)) return this.reject(s, 'nick');
      if ([...this.sessions].some((o) => o !== s && o.stage !== 'hello' && o.nick === m.nick)) return this.reject(s, 'online');
      const acct = this.accounts.get(m.nick);
      if (!acct && this.accounts.size >= this.rules.maxPlayers) return this.reject(s, 'full');
      if (acct && [...this.sessions].filter((o) => o.stage === 'play').length >= this.rules.maxPlayers) return this.reject(s, 'full');
      s.nick = m.nick;
      s.account = acct ?? null;
      s.isNew = !acct;
      s.nonce = randomHex(16);
      s.salt = acct ? acct.salt : randomHex(16);
      s.stage = 'auth';
      this.send(s, { t: 'challenge', salt: s.salt, nonce: s.nonce, isNew: !acct, rules: this.rules });
      return;
    }
    if (m.t === 'auth' && s.stage === 'auth') {
      let acct = s.account;
      if (s.isNew) {
        if (!m.verifier || !/^[0-9a-f]{64}$/.test(m.verifier)) return this.reject(s, 'protocol');
        if (this.accounts.has(s.nick)) return this.reject(s, 'online');
        // 새 계정: 접속자가 보낸 검증값으로 만든 응답이 맞아야 만든다 (소금은 호스트가 정해 준 값)
        if ((await makeProof(m.verifier, s.nonce)) !== m.proof) return this.reject(s, 'password');
        const p = this.sim.spawnPlayer();
        acct = { nick: s.nick, salt: s.salt, verifier: m.verifier, playerId: p.id };
        this.accounts.set(s.nick, acct);
        s.account = acct;
      } else if (!acct || !acct.verifier || (await makeProof(acct.verifier, s.nonce)) !== m.proof) return this.reject(s, 'password');
      const back = this.parked.get(acct.playerId);
      if (back) {
        this.parked.delete(back.id);
        this.sim.players.push(back); // 나갔던 자리에서 이어진다
      }
      s.stage = 'play';
      this.send(s, { t: 'welcome', playerId: acct.playerId, snapshot: this.sim.snapshot(), chunks: this.sim.world.modifiedChunks(), rules: this.rules, names: this.names() });
      return;
    }
    if (s.stage !== 'play') return;
    if (m.t === 'input') {
      s.queue.push({ input: m.input, yaw: m.yaw, pitch: m.pitch, seq: m.seq });
      if (s.queue.length > MAX_QUEUE) s.queue.shift();
      return;
    }
    if (m.t === 'chat') {
      this.say(s.nick, m.text);
      return;
    }
    if (m.t === 'cmd') {
      const p = this.playerOf(s);
      if (!p) return;
      const result = this.sim.apply(p, m.cmd);
      this.send(s, { t: 'cmdResult', id: m.id, result });
    }
  }

  /** 한 틱 진행: 입력을 모아 시뮬레이션을 돌리고 때가 되면 상태를 보낸다 */
  step(local?: ReadonlyMap<number, PlayerInput>): void {
    // 통신이 죽은 접속자는 끊는다 (그 캐릭터가 세계에 서 있는 채로 남지 않게)
    const now = Date.now();
    for (const s of [...this.sessions])
      if (s.stage === 'play' && now - s.lastRecv > NET_TIMEOUT_MS) {
        s.link.close();
        this.end(s);
      }
    const inputs: PlayerInput[] = [];
    const byPlayer = new Map<number, Session>();
    for (const s of this.sessions) if (s.stage === 'play' && s.account) byPlayer.set(s.account.playerId, s);
    for (const p of this.sim.players) {
      const s = byPlayer.get(p.id);
      if (!s) {
        inputs.push(local?.get(p.id) ?? emptyInput()); // 방장 자신의 입력은 화면이 직접 넘긴다
        continue;
      }
      const next = s.queue.shift();
      s.acked = next ? next.seq : -1;
      if (next) {
        s.look = { yaw: next.yaw, pitch: next.pitch };
        s.last = next.input;
        s.idle = 0;
      } else if (++s.idle > IDLE_TICKS) s.last = emptyInput(); // 한참 입력이 없으면(탭이 멈추거나 끊김) 서 있게 한다
      else s.last = { ...s.last, toggleFly: false, dismount: false }; // 한 번만 먹는 입력은 되풀이하지 않는다
      p.yaw = s.look.yaw;
      p.pitch = s.look.pitch;
      inputs.push(s.last);
    }
    this.sim.tick(TICK_DT, inputs);
    this.tick++;
    if (this.tick % this.sendEvery === 0) this.broadcast(byPlayer);
  }

  private watchShips(): void {
    for (const ship of this.sim.ships) {
      if (this.watchedShips.has(ship)) continue;
      this.watchedShips.add(ship);
      ship.body.watchers.push((x, y, z, id) => this.pendingBlocks.push({ s: ship.id, x, y, z, id }));
      ship.body.damageWatchers.push((x, y, z, v) => this.noteDamage(ship.id, x, y, z, v));
    }
  }

  private netShip(s: Ship): NetShip {
    return {
      id: s.id,
      pos: [s.x, s.y, s.z],
      q: [s.q.x, s.q.y, s.q.z, s.q.w],
      v: [s.vx, s.vy, s.vz],
      w: [s.wx, s.wy, s.wz],
      steer: s.steer,
      oc: [...s.oarCmd],
      ws: [...s.wheelSpin],
      sg: s.sailGroups.map((g) => ({ c: [g.cells[0], g.cells[1], g.cells[2]] as [number, number, number], set: g.set, trim: g.trim })),
    };
  }

  private broadcast(byPlayer: Map<number, Session>): void {
    const sim = this.sim;
    this.watchShips();
    const blocks = this.pendingBlocks.splice(0);
    const dmg = [...this.pendingDamage.values()];
    this.pendingDamage.clear();
    const notes = sim.events.drain();
    const fx = this.pendingFx;
    this.pendingFx = [];
    const orderList = sim.crew.snapshot();
    const cannonsJson = JSON.stringify(sim.combat.loadedCannons());
    const weatherJson = JSON.stringify(sim.weatherOverride);
    const worldStates = sim.blockStates.snapshotWorld();
    const worldStatesJson = JSON.stringify(worldStates);
    const shipStates = sim.ships.map((sh) => ({ id: sh.id, states: sh.snapshotStates() }));
    const held: Record<number, number> = {};
    for (const p of sim.players) held[p.id] = sim.inventoryOf(p).held;
    const ents = sim.entities.list
      .filter((e) => !e.removed)
      .map((e) => {
        const w = e.worldPos(sim);
        return { id: e.id, x: w.x, z: w.z, snap: sim.entities.netSnapshot(e), json: null as string | null };
      });
    const drops = sim.drops.filter((d) => !d.ship);
    const base = {
      t: 'state' as const,
      tick: this.tick,
      time: sim.time,
      players: sim.players,
      names: this.names(),
      held,
      nextEntityId: sim.entities.nextId,
      anchors: sim.anchorSystem.snapshot(),
      blocks,
      dmg,
    };
    for (const [pid, s] of byPlayer) {
      const me = sim.players.find((q) => q.id === pid);
      const near = (x: number, z: number, r: number) => !me || Math.hypot(x - me.x, z - me.z) < r;
      // 가까운 배: 처음 보이면 전체를, 그 뒤로는 움직임이 바뀌었을 때만 보낸다
      const inShips = sim.ships.filter((sh) => near(sh.x, sh.z, SHIP_RANGE + sh.radius));
      const inIds = new Set(inShips.map((sh) => sh.id));
      for (const id of [...s.knownShips]) if (!inIds.has(id)) {
        s.knownShips.delete(id);
        s.shipJson.delete(id);
        s.shipStatesJson.delete(id);
      }
      const shipsFull = inShips.filter((sh) => !s.knownShips.has(sh.id)).map((sh) => sh.serialize());
      for (const sh of shipsFull) s.knownShips.add(sh.id);
      const movedShips: NetShip[] = [];
      for (const sh of inShips) {
        const ns = this.netShip(sh);
        const j = JSON.stringify(ns);
        if (s.shipJson.get(sh.id) === j) continue;
        s.shipJson.set(sh.id, j);
        movedShips.push(ns);
      }
      for (const id of [...s.ordersJson.keys()]) if (!inIds.has(id)) s.ordersJson.delete(id);
      const orders = orderList.filter((o) => {
        if (!inIds.has(o.ship)) return false;
        const j = JSON.stringify(o);
        if (s.ordersJson.get(o.ship) === j) return false;
        s.ordersJson.set(o.ship, j);
        return true;
      });
      // 가까운 엔티티: 새로 생기거나 바뀐 것만, 사라지거나 멀어진 것은 id 만
      const changed: EntitySnapshot[] = [];
      const present = new Set<number>();
      for (const e of ents) {
        if (!near(e.x, e.z, ENTITY_RANGE)) continue;
        present.add(e.id);
        e.json ??= JSON.stringify(e.snap);
        if (s.entJson.get(e.id) === e.json) continue;
        s.entJson.set(e.id, e.json);
        changed.push(e.snap);
      }
      const entGone: number[] = [];
      for (const id of s.entJson.keys()) if (!present.has(id)) entGone.push(id);
      for (const id of entGone) s.entJson.delete(id);
      const msg: StateMsg = {
        ...base,
        ack: s.acked,
        ships: movedShips,
        shipIds: [...inIds],
        orders,
        shipsFull,
        entities: changed,
        entGone,
        drops: drops.filter((d) => near(d.x, d.z, DROP_RANGE)).map((d) => ({ id: d.id, item: d.item, n: d.n, x: d.x, y: d.y, z: d.z, age: d.age })),
        fx,
        notes: notes.filter((n) => n.player === 0 || n.player === pid),
      };
      if (cannonsJson !== s.cannonsJson) {
        s.cannonsJson = cannonsJson;
        msg.cannons = JSON.parse(cannonsJson);
      }
      if (weatherJson !== s.weatherJson) {
        s.weatherJson = weatherJson;
        msg.weather = sim.weatherOverride;
      }
      if (worldStatesJson !== s.statesJson) {
        s.statesJson = worldStatesJson;
        msg.states = worldStates;
      }
      for (const ss of shipStates) {
        if (!s.knownShips.has(ss.id)) continue;
        const j = JSON.stringify(ss.states);
        if (s.shipStatesJson.get(ss.id) === j) continue;
        s.shipStatesJson.set(ss.id, j);
        (msg.shipStates ??= []).push(ss);
      }
      if (me) {
        const inv = sim.inventoryOf(me);
        const snap = inv.snapshot();
        const json = JSON.stringify(snap);
        const skillsJson = JSON.stringify(sim.progress.of(me.id).skills);
        if (skillsJson !== s.skillsJson) {
          s.skillsJson = skillsJson;
          msg.skills = sim.progress.of(me.id).skills;
        }
        if (json !== s.invJson) {
          s.invJson = json;
          msg.inv = snap;
          const keys = new Set<number>();
          for (const k of inv.allKeys()) if (isInstanceKey(k)) keys.add(k);
          for (const d of sim.drops) if (isInstanceKey(d.item)) keys.add(d.item);
          msg.items = sim.items.snapshot(keys);
        }
      }
      this.send(s, msg);
    }
  }
}
