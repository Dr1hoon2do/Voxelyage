/**
 * Sim — 게임 시뮬레이션 한 판 (월드 + 선박 + 플레이어 + 바람).
 * DOM/Three.js 에 의존하지 않는다. 클라이언트와 (이후) 서버가 같은 클래스를 쓴다.
 */
import { BLOCK_SOLID, Block } from './blocks';
import { CONFIG } from './config';
import { SEA_LEVEL } from './constants';
import { hash2 } from './noise';
import {
  carryPlayer,
  createPlayer,
  emptyInput,
  playerOverlapsBox,
  stepPlayer,
  type PlayerContext,
  type PlayerInput,
  type PlayerState,
} from './player';
import { raycastVoxels, type RayHit } from './raycast';
import { ITEMS, Inventory, starterKit } from './items';
import { MATERIAL, damagePerSecond } from './materials';
import { Ship, type ShipSnapshot } from './ship';
import { SLOOP, assembleShip, buildSloop } from './shipBuilder';
import { WaterFill } from './water';
import { World } from './world';
import { WorldGen } from './worldgen';

export interface Target extends RayHit {
  kind: 'world' | 'ship';
  ship?: Ship;
  id: number;
}

export interface InteractResult {
  type: 'mounted' | 'assembled' | 'failed';
  text: string;
}

export interface SimSnapshot {
  inventories?: [number, ReturnType<Inventory['snapshot']>][];
  seed: number;
  time: number;
  nextShipId: number;
  ships: ShipSnapshot[];
  players: PlayerState[];
}

export class Sim implements PlayerContext {
  readonly gen: WorldGen;
  readonly world: World;
  readonly water: WaterFill;
  ships: Ship[] = [];
  players: PlayerState[] = [];
  readonly inventories = new Map<number, Inventory>();
  time = 0;
  nextShipId = 1;
  private readonly windBase: number;

  constructor(
    readonly seed: number,
    opts: { autoGenerate?: boolean; generate?: (cx: number, cy: number, cz: number) => Uint8Array } = {},
  ) {
    this.gen = new WorldGen(seed);
    this.world = new World({
      generate: opts.generate ?? ((cx, cy, cz) => this.gen.generate(cx, cy, cz)),
      autoGenerate: opts.autoGenerate,
    });
    this.water = new WaterFill(this.world);
    this.world.onBlockChange = (x, y, z, _old, id) => {
      if (id === Block.Air) this.water.schedule(x, y, z);
    };
    this.windBase = hash2(seed, 77, 5) * Math.PI * 2;
  }

  getShip(id: number): Ship | undefined {
    for (const s of this.ships) if (s.id === id) return s;
    return undefined;
  }

  /** 바람이 불어가는 방향. angle 은 +X 에서 +Z 쪽으로 잰 값 */
  wind(): { x: number; z: number; angle: number } {
    const c = CONFIG.ship.wind;
    const a = this.windBase + c.turnA * Math.sin(this.time * 0.021) + c.turnB * Math.sin(this.time * 0.053 + 1.7);
    return { x: Math.cos(a), z: Math.sin(a), angle: a };
  }

  addPlayer(x = 0, y = 0, z = 0): PlayerState {
    const p = createPlayer(this.players.length + 1, x, y, z);
    this.players.push(p);
    return p;
  }

  /** 플레이어의 인벤토리 (없으면 빈 것을 만든다) */
  inventoryOf(p: PlayerState): Inventory {
    let inv = this.inventories.get(p.id);
    if (!inv) {
      inv = new Inventory();
      this.inventories.set(p.id, inv);
    }
    return inv;
  }

  tick(dt: number, inputs: PlayerInput[]): void {
    this.time += dt;
    for (const p of this.players) {
      p.px = p.x;
      p.py = p.y;
      p.pz = p.z;
    }
    const w = this.wind();
    const env = { world: this.world, windX: w.x, windZ: w.z };
    for (const s of this.ships) s.step(dt, env);
    if (this.ships.some((s) => s.empty)) this.ships = this.ships.filter((s) => !s.empty);
    for (const p of this.players) carryPlayer(this, p);
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const inv = this.inventories.get(p.id);
      p.speedMul = inv ? inv.speedMul() : 1; // 짐이 무거우면 느려진다
      p.jumpMul = inv ? inv.jumpMul() : 1;
      stepPlayer(this, p, inputs[i] ?? emptyInput(), dt);
    }
    this.water.step(CONFIG.world.waterFillPerTick);
  }

  /* ---------------- 시작 ---------------- */
  /** 시작 섬 북쪽 바다에 시작 선박을 띄우고 플레이어를 갑판에 세운다 */
  setupNewGame(): { player: PlayerState; ship: Ship } {
    const start = this.findStart();
    const ship = new Ship(this.nextShipId++);
    buildSloop(ship);
    ship.placeAt(start.x, SEA_LEVEL - 2.1, start.z);
    this.ships.push(ship);
    const player = this.addPlayer();
    const p = ship.localToWorld(SLOOP.stand[0], SLOOP.stand[1], SLOOP.stand[2], { x: 0, y: 0, z: 0 });
    player.x = player.px = p.x;
    player.y = player.py = p.y;
    player.z = player.pz = p.z;
    player.yaw = 0;
    player.pitch = -0.08;
    player.groundShip = ship.id;
    this.inventories.set(player.id, starterKit());
    return { player, ship };
  }

  /** 시작 섬에서 북쪽(-z)으로 나가 첫 해안을 지나 충분히 깊은 바다를 찾는다. 반환값은 선박 로컬 원점의 월드 좌표 */
  findStart(): { x: number; z: number } {
    let coast = -60;
    for (let z = 0; z > -700; z--) {
      if (this.gen.surfaceAt(0, z) < SEA_LEVEL) {
        coast = z;
        break;
      }
    }
    for (let zs = coast - 6; zs > coast - 200; zs--) {
      let ok = true;
      for (let x = -6; x <= 6 && ok; x += 2)
        for (let z = zs - 7; z <= zs + 7; z += 3) if (this.gen.surfaceAt(x, z) > SEA_LEVEL - 6) ok = false;
      if (ok) return { x: -3, z: zs - 5 };
    }
    return { x: -3, z: coast - 20 };
  }

  /* ---------------- 상호작용 ---------------- */
  /** 시선 레이가 맞춘 블록 (월드 또는 선박). 물은 대상이 되지 않는다 */
  pick(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number): Target | null {
    let best: Target | null = null;
    const wh = raycastVoxels(
      (x, y, z) => {
        const b = this.world.getBlock(x, y, z);
        return b > 0 && BLOCK_SOLID[b] === 1;
      },
      ox, oy, oz, dx, dy, dz, reach,
    );
    if (wh) best = { ...wh, kind: 'world', id: this.world.getBlock(wh.x, wh.y, wh.z) };
    for (const s of this.ships) {
      if (Math.hypot(ox - s.x, oy - s.y, oz - s.z) > s.radius + reach + 1) continue;
      const h = s.raycast(ox, oy, oz, dx, dy, dz, reach);
      if (h && (!best || h.dist < best.dist)) best = { ...h, kind: 'ship', ship: s, id: s.body.getBlock(h.x, h.y, h.z) };
    }
    return best;
  }

  /**
   * 조준한 블록에 dt 초 동안 일을 한다. 손에 든 도구와 블록 재질에 따라 피해가 쌓이고, 피해는 블록마다 저장되어
   * 중간에 멈춰도 사라지지 않는다. 1 이 되면 부서져 재료가 인벤토리에 들어간다.
   * 부서진 재료를 더 들 수 없으면 99.5%에서 멈춘다.
   */
  workTarget(p: PlayerState, t: Target, dt: number): { damage: number; rate: number; broken: boolean; blocked: boolean } {
    const inv = this.inventoryOf(p);
    const body = t.kind === 'ship' ? t.ship!.body : this.world;
    const id = body.getBlock(t.x, t.y, t.z);
    const m = MATERIAL[id];
    if (!m) return { damage: 0, rate: 0, broken: false, blocked: false };
    const tool = inv.tool();
    const rate = damagePerSecond(id, tool.cls, tool.quality);
    const add = rate * Math.min(dt, 0.1);
    const before = body.getDamage(t.x, t.y, t.z);
    if (before + add >= 1 && m.yield && !inv.fitsAll([m.yield])) {
      const room = Math.max(0, 0.995 - before);
      if (room > 0) body.addDamage(t.x, t.y, t.z, Math.min(add, room));
      return { damage: body.getDamage(t.x, t.y, t.z), rate, broken: false, blocked: true };
    }
    const dmg = body.addDamage(t.x, t.y, t.z, add);
    if (dmg < 1) return { damage: dmg, rate, broken: false, blocked: false };
    if (m.yield) inv.addAll([m.yield]);
    this.breakTarget(t);
    return { damage: 0, rate, broken: true, blocked: false };
  }

  /** 손에 든 재료로 조준한 면 바깥 칸에 블록을 놓는다 */
  placeHeld(p: PlayerState, t: Target): 'ok' | 'noitem' | 'short' | 'blocked' {
    const inv = this.inventoryOf(p);
    const d = inv.held ? ITEMS[inv.held] : undefined;
    if (!d || d.kind !== 'material' || d.block === undefined) return 'noitem';
    if (!inv.has(d.id, d.perBlock!)) return 'short';
    if (!this.placeAt(t, d.block, p)) return 'blocked';
    inv.remove(d.id, d.perBlock!);
    return 'ok';
  }

  /** 블록을 캔다. 캔 블록 id 를 돌려준다 (실패하면 0) */
  breakTarget(t: Target): number {
    const w = t.kind === 'ship' ? t.ship!.body : this.world;
    const id = w.getBlock(t.x, t.y, t.z);
    if (id <= 0) return 0;
    return w.setBlock(t.x, t.y, t.z, Block.Air) ? id : 0;
  }

  /** 조준한 면 바깥 칸에 블록을 놓는다 */
  placeAt(t: Target, id: number, player: PlayerState): boolean {
    if (!t.nx && !t.ny && !t.nz) return false;
    const x = t.x + t.nx, y = t.y + t.ny, z = t.z + t.nz;
    if (t.kind === 'world') {
      const b = this.world.getBlock(x, y, z);
      if (b !== Block.Air && b !== Block.Water) return false;
      if (BLOCK_SOLID[id] && playerOverlapsBox(player, x, y, z, x + 1, y + 1, z + 1)) return false;
      return this.world.setBlock(x, y, z, id);
    }
    const ship = t.ship!;
    if (ship.body.getBlock(x, y, z) !== 0) return false;
    // 칸의 월드 상 AABB 와 플레이어 몸이 겹치면 놓지 못한다
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const tmp = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 8; i++) {
      const w = ship.localToWorld(x + (i & 1), y + ((i >> 1) & 1), z + ((i >> 2) & 1), tmp);
      x0 = Math.min(x0, w.x); x1 = Math.max(x1, w.x);
      y0 = Math.min(y0, w.y); y1 = Math.max(y1, w.y);
      z0 = Math.min(z0, w.z); z1 = Math.max(z1, w.z);
    }
    if (BLOCK_SOLID[id] && playerOverlapsBox(player, x0 + 0.05, y0 + 0.05, z0 + 0.05, x1 - 0.05, y1 - 0.05, z1 - 0.05)) return false;
    return ship.body.setBlock(x, y, z, id);
  }

  /** 조타륜을 눌렀을 때: 선박 위 조타륜이면 탑승, 월드의 조타륜이면 연결된 블록을 선박으로 조립 */
  interactHelm(player: PlayerState, t: Target): InteractResult {
    if (t.kind === 'ship') {
      player.mounted = t.ship!.id;
      return { type: 'mounted', text: '조타륜을 잡았다' };
    }
    const ship = assembleShip(this.world, this.nextShipId, t.x, t.y, t.z);
    if (!ship) return { type: 'failed', text: '너무 커서 조립할 수 없다' };
    this.nextShipId++;
    this.ships.push(ship);
    const n = ship.solid.length / 3;
    return { type: 'assembled', text: `배로 조립했다 (블록 ${n}개)` };
  }

  /* ---------------- 저장 ---------------- */
  snapshot(): SimSnapshot {
    return {
      seed: this.seed,
      time: this.time,
      nextShipId: this.nextShipId,
      ships: this.ships.map((s) => s.serialize()),
      players: this.players.map((p) => ({ ...p })),
      inventories: [...this.inventories].map(([id, inv]) => [id, inv.snapshot()]),
    };
  }

  static restore(s: SimSnapshot, opts: { autoGenerate?: boolean } = {}): Sim {
    const sim = new Sim(s.seed, opts);
    sim.time = s.time;
    sim.nextShipId = s.nextShipId;
    sim.ships = s.ships.map((x) => Ship.deserialize(x));
    sim.players = s.players.map((p) => ({ ...p, speedMul: p.speedMul ?? 1, jumpMul: p.jumpMul ?? 1 }));
    for (const [id, snap] of s.inventories ?? []) sim.inventories.set(id, Inventory.from(snap));
    return sim;
  }
}

