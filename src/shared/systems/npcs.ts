/**
 * NpcSystem — NPC 목록 관리: 항구 상인 생성, 재입고, 조준 판정, 저장.
 * 항구는 섬 생성 때 결정되는 자리(WorldGen.harborSites)이고, 플레이어가 가까이 오면 그곳에 상인이 선다 (한 곳에 한 번만).
 */
import { Npc, type NpcSnapshot } from '../npc/npc';
import { Merchant } from '../npc/merchant';
import { NPC_KINDS } from '../npc/kinds';
import { NpcBody } from '../npc/npcBody';
import { NpcBrain } from '../npc/npcBrain';
import type { Sim } from '../sim';

const HARBOR_SCAN = 220; // 플레이어 주변 이 거리 안의 항구에 상인을 세운다
const SCAN_EVERY = 2; // 초
const NAMES = ['마르코', '이사벨', '요한', '카를로스', '엘레나', '톰', '리나', '하산', '프리다', '오스카'];

export class NpcSystem {
  list: Npc[] = [];
  nextId = 1;
  /** 이미 상인을 세운 항구 표식 */
  private readonly founded = new Set<string>();
  private t = 0;
  private bodyCache: NpcBody | null = null;
  private brainCache: NpcBrain | null = null;
  /** 플레이어 가까이의 항구에 상인을 자동으로 세운다 (사용자 지정 월드 생성기를 쓰는 시험에서는 끈다) */
  autoFound = true;

  constructor(private readonly sim: Sim) {}

  // 월드는 Sim 생성자에서 만들어지므로 처음 쓸 때 만든다
  private get body(): NpcBody {
    return (this.bodyCache ??= new NpcBody(this.sim.world));
  }
  private get brain(): NpcBrain {
    return (this.brainCache ??= new NpcBrain(this.sim.seed));
  }

  get(id: number): Npc | undefined {
    return this.list.find((n) => n.id === id);
  }

  add(kind: string, x: number, y: number, z: number, yaw: number, opts: { ship?: number; key?: string; name?: string } = {}): Npc {
    const def = NPC_KINDS[kind];
    if (!def) throw new Error(`없는 NPC 종류 ${kind}`);
    const id = this.nextId++;
    const npc = new Npc(id, kind, opts.name ?? NAMES[(id * 7 + Math.floor(Math.abs(x + z))) % NAMES.length], x, y, z, yaw, opts.ship ?? 0, opts.key ?? '');
    if (def.merchant) npc.merchant = new Merchant(def.merchant, this.sim.clock.day);
    this.list.push(npc);
    if (npc.key) this.founded.add(npc.key);
    return npc;
  }

  /** 월드 좌표 (배 위의 NPC 는 배에서 변환) */
  worldPos(n: Npc): { x: number; y: number; z: number } {
    if (!n.ship) return { x: n.x, y: n.y, z: n.z };
    const s = this.sim.getShip(n.ship);
    return s ? s.localToWorld(n.x, n.y, n.z, { x: 0, y: 0, z: 0 }) : { x: n.x, y: n.y, z: n.z };
  }

  /** 모든 NPC 를 한 틱 움직인다: 마음이 걸을 방향을 정하고, 몸이 그대로 걷는다 */
  private simulate(dt: number): void {
    for (const n of this.list) {
      if (n.ship) continue;
      let near: { x: number; z: number; d: number } | null = null;
      for (const p of this.sim.players) {
        const d = Math.hypot(p.x - n.x, p.z - n.z);
        if (d < 12 && Math.abs(p.y - n.y) < 3 && (!near || d < near.d)) near = { x: p.x, z: p.z, d };
      }
      const w = this.brain.think(n, dt, near);
      this.body.step(n, dt, w.vx, w.vz);
    }
  }

  update(dt: number): void {
    this.simulate(dt);
    this.t += dt;
    if (this.t < SCAN_EVERY) return;
    this.t = 0;
    const day = this.sim.clock.day;
    for (const n of this.list) n.merchant?.restock(day);
    if (this.autoFound) this.foundHarbors();
  }

  /** 플레이어 가까이에 있는 항구에 상인을 세운다 */
  foundHarbors(): void {
    for (const p of this.sim.players) {
      for (const h of this.sim.gen.harborSites(p.x - HARBOR_SCAN, p.z - HARBOR_SCAN, p.x + HARBOR_SCAN, p.z + HARBOR_SCAN)) {
        if (this.founded.has(h.key)) continue;
        this.add('merchant', h.x, h.y, h.z, h.yaw, { key: h.key });
      }
    }
  }

  /** 플레이어 가까이(reach m)의 가장 가까운 NPC */
  nearest(x: number, y: number, z: number, reach: number): Npc | null {
    let best: Npc | null = null;
    let bd = reach;
    for (const n of this.list) {
      const w = this.worldPos(n);
      const d = Math.hypot(w.x - x, w.y + 0.9 - y, w.z - z);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }

  /** 시선 레이가 맞춘 NPC (몸을 세로 원기둥으로 본다). 가장 가까운 것 */
  pick(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number): { npc: Npc; dist: number } | null {
    let best: { npc: Npc; dist: number } | null = null;
    for (const n of this.list) {
      const w = this.worldPos(n);
      const rx = ox - w.x, rz = oz - w.z;
      const a = dx * dx + dz * dz;
      if (a < 1e-9) continue;
      const b = 2 * (rx * dx + rz * dz);
      const c = rx * rx + rz * rz - Npc.RADIUS * Npc.RADIUS;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t < 0 || t > reach) continue;
      const y = oy + dy * t;
      if (y < w.y - 0.05 || y > w.y + Npc.HEIGHT + 0.1) continue;
      if (!best || t < best.dist) best = { npc: n, dist: t };
    }
    return best;
  }

  snapshot(): { npcs: NpcSnapshot[]; nextId: number; founded: string[] } {
    return { npcs: this.list.map((n) => n.snapshot()), nextId: this.nextId, founded: [...this.founded] };
  }

  restore(npcs: NpcSnapshot[] | undefined, nextId: number | undefined, founded: string[] | undefined): void {
    this.list = (npcs ?? []).map((s) => Npc.from(s, this.sim.clock.day));
    this.nextId = nextId ?? Math.max(1, ...this.list.map((n) => n.id + 1));
    this.founded.clear();
    for (const k of founded ?? []) this.founded.add(k);
    for (const n of this.list) if (n.key) this.founded.add(n.key);
  }
}
