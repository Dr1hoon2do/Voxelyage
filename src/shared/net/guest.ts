/**
 * GameGuest — 접속하는 쪽. 호스트가 보낸 상태로 "복제 세계"(Sim)를 맞춰 두고, 화면은 이 복제 세계를 그린다.
 * 복제 세계는 틱을 돌리지 않는다: 위치와 배, 엔티티, 바뀐 블록은 호스트가 보낸 대로 덮어쓴다.
 * 입력과 명령은 호스트로 보낸다.
 */
import { Sim } from '../sim';
import { Inventory } from '../gameplay/items';
import { Ship } from '../ships/ship';
import type { PlayerInput, PlayerState } from '../player';
import type { ClientCommand, CommandResult } from '../protocol';
import type { SimNote } from '../systems/events';
import { makeProof, makeVerifier } from './auth';
import { decode, encode } from './codec';
import type { Link } from './link';
import { NET_VERSION, type ClientMsg, type HostMsg, type RoomRules, type StateMsg } from './messages';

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
  onClose: (() => void) | null = null;
  lastTick = 0;
  /** 이 서버에서 쓴 비밀번호 검증값 (다음 접속 때 비밀번호 대신 쓰도록 저장한다) */
  verifier = '';
  private nextCmd = 1;
  private readonly waiting = new Map<number, (r: CommandResult) => void>();

  private constructor(private readonly link: Link, sim: Sim, readonly playerId: number, rules: RoomRules, names: Record<number, string>) {
    this.sim = sim;
    this.names = new Map(Object.entries(names).map(([k, v]) => [Number(k), v]));
    this.rules = rules;
    this.me = sim.players.find((p) => p.id === playerId)!;
    link.onMessage = (t) => this.onMsg(decode<HostMsg>(t));
    link.onClose = () => {
      for (const w of this.waiting.values()) w({ ok: false, text: '연결이 끊겼다' });
      this.waiting.clear();
      this.onClose?.();
    };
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
    this.link.send(encode({ t: 'input', input, yaw, pitch } satisfies ClientMsg));
  }

  /** 명령 하나를 보내고 결과를 기다린다 */
  command(cmd: ClientCommand): Promise<CommandResult> {
    const id = this.nextCmd++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.link.send(encode({ t: 'cmd', id, cmd } satisfies ClientMsg));
    });
  }

  leave(): void {
    this.link.close();
  }

  private onMsg(m: HostMsg): void {
    if (m.t === 'cmdResult') {
      this.waiting.get(m.id)?.(m.result);
      this.waiting.delete(m.id);
    } else if (m.t === 'state') this.applyState(m);
  }

  private applyState(m: StateMsg): void {
    const sim = this.sim;
    this.lastTick = m.tick;
    sim.time = m.time;
    // 플레이어: 객체를 그대로 두고 값만 덮어쓴다 (화면이 들고 있는 참조가 유지된다)
    for (const np of m.players) {
      const cur = sim.players.find((p) => p.id === np.id);
      if (cur) Object.assign(cur, np);
      else sim.players.push({ ...np });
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
    const live = new Set(m.ships.map((s) => s.id));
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
      for (const sg of ns.sg) {
        const g = ship.sailGroupAt(sg.c[0], sg.c[1], sg.c[2]);
        if (g) {
          g.set = sg.set;
          g.trim = sg.trim;
        }
      }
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
    sim.entities.restore(m.entities, m.nextEntityId);
    sim.drops = m.drops.map((d) => ({ ...d, vx: 0, vy: 0, vz: 0, ship: 0 }));
    sim.anchorSystem.restore(m.anchors);
    if (m.items) sim.items.restore(m.items);
    if (m.inv) {
      const inv = Inventory.from(m.inv, sim.items);
      inv.clock = sim.clock;
      sim.inventories.set(this.playerId, inv);
    }
    if (m.states) sim.blockStates.restoreWorld(m.states);
    for (const ss of m.shipStates ?? []) sim.ships.find((sh) => sh.id === ss.id)?.applyStates(ss.states);
    for (const f of m.fx) sim.effects.push(f.kind, f.x, f.y, f.z, f.size);
    if (m.notes.length) this.onNotes?.(m.notes);
  }
}
