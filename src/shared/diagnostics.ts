/**
 * 진단 기록: 마지막 몇 초의 틱마다 플레이어·발밑 판정·가까운 구조물 상태를 링 버퍼에 남기고,
 * 이상 동작(순간이동, 접지 깜빡임, 미끄러짐 등)을 자동으로 표시한다.
 * 모바일처럼 직접 재현하기 어려운 곳에서 "이 순간 무슨 일이 있었나"를 JSON 으로 복사해 보내려는 용도다.
 *
 * DOM 에 의존하지 않는다. 틱마다 객체를 새로 만들지 않고 슬롯을 덮어쓴다.
 */
import type { PlayerInput } from './player';
import type { Ship } from './ships/ship';
import type { Sim } from './sim';

export const DIAG_VERSION = 1;
const CAP = 720; // 12초 (60 Hz)
const NEAR_SHIPS = 3;
const NEAR_RADIUS = 40;

interface ShipRow {
  id: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  asleep: boolean;
  debris: boolean;
  /** 로컬 위쪽이 월드 위쪽과 이루는 각 (도) */
  tilt: number;
}

interface Slot {
  tick: number;
  time: number;
  p: { x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; onGround: boolean; groundShip: number; inWater: boolean; fly: boolean; mounted: number };
  in: { mx: number; mz: number; jump: boolean; sprint: boolean };
  g: { touching: boolean; walkable: boolean; nx: number; ny: number; nz: number; walls: number; ship: number };
  ships: ShipRow[];
  flags: string[];
}

export interface Anomaly {
  tick: number;
  kind: string;
  detail: string;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

const emptySlot = (): Slot => ({
  tick: 0,
  time: 0,
  p: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, onGround: false, groundShip: 0, inWater: false, fly: false, mounted: 0 },
  in: { mx: 0, mz: 0, jump: false, sprint: false },
  g: { touching: false, walkable: false, nx: 0, ny: 1, nz: 0, walls: 0, ship: 0 },
  ships: [],
  flags: [],
});

export class DiagnosticRecorder {
  private readonly ring: Slot[] = Array.from({ length: CAP }, emptySlot);
  private head = 0;
  private count = 0;
  private tick = 0;
  readonly anomalies: Anomaly[] = [];
  /** 마지막으로 이상이 감지된 틱 (UI 에서 알림을 띄우는 기준) */
  lastAnomalyTick = -1;
  private prevGround = 0;
  private flips: number[] = [];
  private cooldown = new Map<string, number>();
  /** 클라이언트가 덧붙이는 정보 (기기, 화면 등) */
  meta: Record<string, unknown> = {};

  /** 이번 틱의 상태를 기록한다 (Sim.tick 끝에서 부른다) */
  record(sim: Sim, input: PlayerInput | undefined): void {
    const p = sim.players[0];
    if (!p) return;
    const slot = this.ring[this.head];
    this.head = (this.head + 1) % CAP;
    this.count = Math.min(CAP, this.count + 1);
    this.tick++;
    slot.tick = this.tick;
    slot.time = r3(sim.time);
    slot.flags.length = 0;
    const sp = slot.p;
    sp.x = r3(p.x); sp.y = r3(p.y); sp.z = r3(p.z);
    sp.vx = r3(p.vx); sp.vy = r3(p.vy); sp.vz = r3(p.vz);
    sp.yaw = r3(p.yaw);
    sp.onGround = p.onGround; sp.groundShip = p.groundShip; sp.inWater = p.inWater; sp.fly = p.fly; sp.mounted = p.mounted;
    const si = slot.in;
    si.mx = input ? r3(input.moveX) : 0;
    si.mz = input ? r3(input.moveZ) : 0;
    si.jump = !!input?.jump;
    si.sprint = !!input?.sprint;
    const gi = sim.physics.players.recOf(p)?.info;
    const g = slot.g;
    if (gi) {
      g.touching = gi.touching; g.walkable = gi.walkable;
      g.nx = r3(gi.nx); g.ny = r3(gi.ny); g.nz = r3(gi.nz);
      g.walls = gi.walls; g.ship = gi.ship;
    }
    this.fillShips(sim, p.x, p.y, p.z, slot);
    this.detect(slot);
  }

  private fillShips(sim: Sim, x: number, y: number, z: number, slot: Slot): void {
    const near: { s: Ship; d: number }[] = [];
    for (const s of sim.ships) {
      const d = Math.hypot(s.x - x, s.y - y, s.z - z);
      if (d <= NEAR_RADIUS + s.radius) near.push({ s, d });
    }
    near.sort((a, b) => a.d - b.d);
    slot.ships.length = 0;
    for (const { s } of near.slice(0, NEAR_SHIPS)) {
      slot.ships.push({
        id: s.id, x: r3(s.x), y: r3(s.y), z: r3(s.z), vx: r3(s.vx), vy: r3(s.vy), vz: r3(s.vz),
        asleep: s.asleep, debris: s.debris, tilt: Math.round((Math.acos(Math.max(-1, Math.min(1, s.R[4]))) * 180) / Math.PI),
      });
    }
  }

  /** 이상 동작 감지 */
  private detect(slot: Slot): void {
    const prev = this.ring[(this.head - 2 + CAP) % CAP];
    const p = slot.p;
    if (this.count > 1 && !p.fly && !p.mounted && !prev.p.fly && !prev.p.mounted) {
      // 한 틱에 크게 옮겨짐 (순간이동처럼 보임): 구조물이 같이 움직인 만큼은 뺀다
      let shipMove = 0;
      if (p.groundShip) {
        const row = slot.ships.find((r) => r.id === p.groundShip);
        const prow = prev.ships.find((r) => r.id === p.groundShip);
        if (row && prow) shipMove = Math.hypot(row.x - prow.x, row.y - prow.y, row.z - prow.z) + 0.3;
      }
      const d = Math.hypot(p.x - prev.p.x, p.y - prev.p.y, p.z - prev.p.z);
      if (d - shipMove > 0.7 && Math.abs(p.vy) < 20) this.flag(slot, 'teleport', `한 틱에 ${r3(d)}m 이동`);
    }
    // 발밑 구조물이 자주 바뀜 (서 있기/공중 깜빡임)
    if (p.groundShip !== this.prevGround) {
      this.flips.push(slot.tick);
      this.prevGround = p.groundShip;
    }
    while (this.flips.length && this.flips[0] < slot.tick - 30) this.flips.shift();
    if (this.flips.length >= 6) this.flag(slot, 'ground-flicker', `0.5초 안에 발판이 ${this.flips.length}번 바뀜`);
    // 서 있어야 하는데 가파른 면에서 계속 밀려남
    if (g(slot).touching && !g(slot).walkable && !p.inWater && Math.hypot(p.vx, p.vz) > 6) this.flag(slot, 'steep-slide', `급경사에서 ${r3(Math.hypot(p.vx, p.vz))}m/s`);
  }

  private flag(slot: Slot, kind: string, detail: string): void {
    const last = this.cooldown.get(kind) ?? -1e9;
    if (slot.tick - last < 120) return; // 같은 종류는 2초에 한 번만
    this.cooldown.set(kind, slot.tick);
    slot.flags.push(kind);
    this.anomalies.push({ tick: slot.tick, kind, detail });
    if (this.anomalies.length > 50) this.anomalies.shift();
    this.lastAnomalyTick = slot.tick;
  }

  get currentTick(): number {
    return this.tick;
  }

  /** 기록을 시간순 배열로 */
  private ordered(): Slot[] {
    const out: Slot[] = [];
    for (let i = 0; i < this.count; i++) out.push(this.ring[(this.head - this.count + i + CAP) % CAP]);
    return out;
  }

  /** 복사해서 보낼 JSON. 이상 감지가 있으면 그 앞뒤 구간만, 없으면 마지막 전체를 담는다 */
  export(): string {
    const rows = this.ordered();
    const anom = this.anomalies[this.anomalies.length - 1];
    let slice = rows;
    if (anom) {
      const i = rows.findIndex((r) => r.tick === anom.tick);
      if (i >= 0) slice = rows.slice(Math.max(0, i - 180), Math.min(rows.length, i + 120));
    }
    return JSON.stringify({ version: DIAG_VERSION, meta: this.meta, anomalies: this.anomalies, ticks: slice });
  }

  reset(): void {
    this.head = 0;
    this.count = 0;
    this.tick = 0;
    this.anomalies.length = 0;
    this.lastAnomalyTick = -1;
    this.flips.length = 0;
    this.cooldown.clear();
  }
}

const g = (s: Slot): Slot['g'] => s.g;
