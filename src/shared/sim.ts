/**
 * Sim — 게임 시뮬레이션 한 판 (월드 + 선박 + 플레이어 + 바람).
 * DOM/Three.js 에 의존하지 않는다. 클라이언트와 (이후) 서버가 같은 클래스를 쓴다.
 */
import { BLOCK_BASE, BLOCK_SOLID, Block } from './blocks';
import { FACING_VEC, facingFromDir, hasFacing, rotateBlockBy, withFacing, type FacingId } from './blockmodels';
import { CONFIG } from './config';
import { SEA_LEVEL } from './constants';
import { hash2 } from './noise';
import {
  createPlayer,
  emptyInput,
  playerOverlapsBox,
  type PlayerContext,
  type PlayerInput,
  type PlayerState,
} from './player';
import { hintFor, useTarget, type UseResult } from './interactions';
import { craft, type CraftCheck, type Recipe } from './recipes';
import { SAVE_VERSION, migrateSnapshot } from './saveFormat';
import { raycastVoxels, type RayHit } from './raycast';
import { ITEMS, Inventory, starterKit } from './items';
import { MATERIAL, SWING_TIME, damagePerSecond, impactDamage } from './materials';
import { Physics, type Impact } from './physics';
import './content'; // 아이템·레시피·상호작용 정의를 레지스트리에 올린다
import { DiagnosticRecorder } from './diagnostics';
import { DROP_LIFETIME, dropLimit, mergeDrops, type Drop, type DropSnapshot } from './drops';
import { Ship, type ShipSnapshot } from './ship';
import { SLOOP, assembleShip, buildSloop, extractBody } from './shipBuilder';
import { findUnsupported, groupCells, isLeaf, isStruct } from './structure';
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
  /** 저장 형식 버전 (saveFormat.ts). 없으면 1 */
  v?: number;
  inventories?: [number, ReturnType<Inventory['snapshot']>][];
  seed: number;
  time: number;
  nextShipId: number;
  ships: ShipSnapshot[];
  players: PlayerState[];
  drops?: DropSnapshot[];
}

export class Sim implements PlayerContext {
  readonly gen: WorldGen;
  readonly world: World;
  readonly physics: Physics;
  /** 진단 기록 (켜 두면 틱마다 상태를 링 버퍼에 남긴다) */
  recorder: DiagnosticRecorder | null = null;
  readonly water: WaterFill;
  ships: Ship[] = [];
  players: PlayerState[] = [];
  readonly inventories = new Map<number, Inventory>();
  time = 0;
  nextShipId = 1;
  private readonly windBase: number;
  /** 마지막 placeAt 이 실패한 이유 */
  placeReason: '' | 'unsupported' | 'blocked' = '';
  /** 바닥에 떨어진 아이템 더미 */
  drops: Drop[] = [];
  private nextDropId = 1;
  private dropClock = 0;
  /** 굳히는 중의 월드 변경은 잠든 선박을 깨우지 않는다 (자기 자신을 깨워 무한히 다시 시도하는 일을 막는다) */
  private solidifying = false;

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
    this.physics = new Physics(this.world);
    this.world.onBlockChange = (x, y, z, _old, id) => {
      this.physics.blockChanged(x, y, z);
      if (id === Block.Air) this.water.schedule(x, y, z);
      // 주변 지형이 바뀌면 잠든 선박·잔해를 깨운다
      if (this.solidifying) return;
      for (const s of this.ships) {
        if (s.asleep && Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y, z + 0.5 - s.z) < s.radius + 3) {
          s.wake();
          s.noSolidify = false;
        }
      }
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
    // 플레이어 입력으로 정해지는 값 (짐 무게에 따른 속도·점프·질량)
    const entries: { p: PlayerState; input: PlayerInput }[] = [];
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const inv = this.inventories.get(p.id);
      p.swingCd = Math.max(0, p.swingCd - dt);
      p.speedMul = inv ? inv.speedMul() : 1; // 짐이 무거우면 느려진다
      p.jumpMul = inv ? inv.jumpMul() : 1;
      p.mass = CONFIG.player.bodyMass + (inv ? inv.totalMass() : 0);
      entries.push({ p, input: inputs[i] ?? emptyInput() });
    }
    // 구조물(선박·잔해)과 플레이어의 물리: 힘 계산, 엔진 적분(지형·구조물·플레이어 충돌 포함), 충격 피해
    this.applyPhysicsImpacts(this.physics.step(this.ships, dt, env, this, entries, this.drops));
    this.ageDrops(dt);
    this.recorder?.record(this, inputs[0]);
    // 가만히 놓인 잔해는 월드 블록으로 다시 굳는다
    for (const s of [...this.ships]) if (s.debris && s.asleep && !s.noSolidify && !s.floating) this.trySolidify(s);
    if (this.ships.some((s) => s.empty)) this.ships = this.ships.filter((s) => !s.empty);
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
   * 조준한 블록을 한 번 내려친다 (공격 모션의 타격 순간에 호출). 피해 = 초당 피해 × 휘두르는 시간.
   * 쿨다운 중이면 아무 일도 일어나지 않는다. 피해는 블록에 저장되어 중간에 멈춰도 사라지지 않는다.
   * 1 이 되면 부서져 재료가 인벤토리에 들어가고, 재료를 더 들 수 없으면 99.5%에서 멈춘다.
   */
  swingHit(p: PlayerState, t: Target): { ok: boolean; damage: number; perSwing: number; broken: boolean; blocked: boolean } {
    const inv = this.inventoryOf(p);
    const tool = inv.tool();
    const dur = SWING_TIME[tool.cls];
    if (p.swingCd > 0.05) return { ok: false, damage: 0, perSwing: 0, broken: false, blocked: false };
    p.swingCd = dur;
    const r = this.applyWork(p, t, dur);
    return { ok: true, damage: r.damage, perSwing: r.rate * dur, broken: r.broken, blocked: r.blocked };
  }

  /** 연속으로 dt 초 동안 일을 하는 방식 (스윙이 없는 곳에서 쓴다: 테스트, 자동화) */
  workTarget(p: PlayerState, t: Target, dt: number): { damage: number; rate: number; broken: boolean; blocked: boolean } {
    return this.applyWork(p, t, Math.min(dt, 0.1));
  }

  /** 도구와 재질에 따른 일을 seconds 초 분량 가한다 */
  private applyWork(p: PlayerState, t: Target, seconds: number): { damage: number; rate: number; broken: boolean; blocked: boolean } {
    const inv = this.inventoryOf(p);
    const body = t.kind === 'ship' ? t.ship!.body : this.world;
    const id = body.getBlock(t.x, t.y, t.z);
    const m = MATERIAL[id];
    if (!m) return { damage: 0, rate: 0, broken: false, blocked: false };
    const tool = inv.tool();
    const rate = damagePerSecond(id, tool.cls, tool.quality);
    const add = rate * seconds;
    const dmg = body.addDamage(t.x, t.y, t.z, add);
    if (dmg < 1) return { damage: dmg, rate, broken: false, blocked: false };
    this.breakTarget(t, p); // 재료는 부서진 자리에 더미로 떨어진다
    return { damage: 0, rate, broken: true, blocked: false };
  }

  /** 손에 든 재료로 조준한 면 바깥 칸에 블록을 놓는다 */
  placeHeld(p: PlayerState, t: Target): 'ok' | 'noitem' | 'short' | 'blocked' | 'unsupported' {
    const inv = this.inventoryOf(p);
    const d = inv.held ? ITEMS[inv.held] : undefined;
    if (!d || d.kind !== 'material' || d.block === undefined) return 'noitem';
    if (!inv.has(d.id, d.perBlock!)) return 'short';
    if (!this.placeAt(t, d.block, p)) return this.placeReason === 'unsupported' ? 'unsupported' : 'blocked';
    inv.remove(d.id, d.perBlock!);
    return 'ok';
  }

  /**
   * 블록을 캔다. 캔 블록 id 를 돌려준다 (실패하면 0).
   * 월드의 구조 블록이면 지탱을 잃은 부분이 떨어져 나가고(맞은 면이 향한 쪽으로 쓰러진다. 위·아래 면이면 by 반대쪽),
   * 선박 블록이면 몸체가 둘로 갈라질 수 있다.
   */
  breakTarget(t: Target, by?: PlayerState): number {
    const w = t.kind === 'ship' ? t.ship!.body : this.world;
    const id = w.getBlock(t.x, t.y, t.z);
    if (id <= 0) return 0;
    if (!w.setBlock(t.x, t.y, t.z, Block.Air)) return 0;
    this.spawnYield(id, t.kind === 'ship' ? t.ship : undefined, t.x, t.y, t.z);
    if (t.kind === 'ship') this.splitShip(t.ship!);
    else {
      // 도끼로 낸 쪽(맞은 면이 향한 쪽)으로 쓰러진다. 위·아래 면이면 플레이어 반대쪽
      const side = t.nx !== 0 || t.nz !== 0 ? { x: t.nx !== 0 ? Math.sign(t.nx) : 0, z: t.nx !== 0 ? 0 : Math.sign(t.nz) } : null;
      this.afterWorldRemoval(t.x, t.y, t.z, side ?? (by ? this.cardinal(t.x + 0.5 - by.x, t.z + 0.5 - by.z) : this.cardinal(1, 0)));
      if (BLOCK_BASE[id] === Block.Log) this.reactivateLying(t.x, t.y, t.z);
    }
    return id;
  }

  /**
   * 굳어서 땅에 누워 있던 통나무(한 층에 놓인 작은 덩어리)의 한가운데를 자르면, 남은 조각들을 다시 물리 몸체로 깨운다.
   * 서로 멀어지는 쪽으로 살짝 밀려 나가고, 멈추면 다시 월드 블록으로 굳는다.
   */
  private reactivateLying(x: number, y: number, z: number): void {
    const dirs: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
    for (const [dx, , dz] of dirs) {
      const sx = x + dx, sz = z + dz;
      if (BLOCK_BASE[this.world.getBlock(sx, y, sz)] !== Block.Log) continue;
      // 같은 층에서 이어진 구조 블록 모으기 (위·아래로 이어지면 서 있는 구조물이므로 대상이 아니다)
      const seen = new Set<number>();
      const cells: number[] = [];
      const stack: [number, number][] = [[sx, sz]];
      let lying = true;
      while (stack.length && lying) {
        const [cx, cz] = stack.pop()!;
        const k = cx * 100003 + cz;
        if (seen.has(k)) continue;
        seen.add(k);
        cells.push(cx, y, cz);
        if (cells.length > 16 * 3) lying = false;
        if (isStruct(this.world.getBlock(cx, y + 1, cz)) || isStruct(this.world.getBlock(cx, y - 1, cz))) lying = false;
        for (const [ex, , ez] of dirs) if (isStruct(this.world.getBlock(cx + ex, y, cz + ez))) stack.push([cx + ex, cz + ez]);
      }
      if (!lying || !cells.length) continue;
      const ship = extractBody(this.world, cells, this.nextShipId++);
      ship.vx = dx * 0.6;
      ship.vz = dz * 0.6;
      this.ships.push(ship);
    }
  }

  /* ---------------- 바닥 아이템 ---------------- */
  /** 블록이 부서진 자리(월드 칸 또는 선박 로컬 칸)에 그 재료 더미를 떨어뜨린다 */
  private spawnYield(id: number, ship: Ship | undefined, x: number, y: number, z: number): void {
    const m = MATERIAL[id];
    if (!m?.yield) return;
    const c = { x: x + 0.5, y: y + 0.5, z: z + 0.5 };
    if (ship) ship.localToWorld(c.x, c.y, c.z, c);
    const h = (k: number) => hash2(this.nextDropId * 31 + k, Math.floor(this.time * 60), this.seed) - 0.5;
    this.spawnDrop(m.yield[0], m.yield[1], c.x, c.y, c.z, h(1) * 1.6, 1.5 + h(2), h(3) * 1.6);
  }

  spawnDrop(item: number, n: number, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): Drop {
    const d: Drop = { id: this.nextDropId++, item, n, x, y, z, vx, vy, vz, age: 0, ship: 0 };
    this.drops.push(d);
    if (this.drops.length > dropLimit()) {
      // 너무 많으면 가장 오래된 더미부터 지운다
      let oi = 0;
      for (let i = 1; i < this.drops.length; i++) if (this.drops[i].age > this.drops[oi].age) oi = i;
      this.drops.splice(oi, 1);
    }
    return d;
  }

  /** 가방에서 꺼낸 것을 플레이어 앞(dx,dz 방향)에 던진다 */
  dropItem(p: PlayerState, item: number, n: number, dx: number, dz: number): void {
    const l = Math.hypot(dx, dz) || 1;
    this.spawnDrop(item, n, p.x + (dx / l) * 0.7, p.y + 1.2, p.z + (dz / l) * 0.7, (dx / l) * 2.2, 1.2, (dz / l) * 2.2);
  }

  /** 더미의 나이를 먹이고, 수명이 다했거나 합쳐진 것을 정리한다 (움직임은 물리 엔진이 한다) */
  private ageDrops(dt: number): void {
    if (!this.drops.length) return;
    let removed = false;
    for (const d of this.drops) {
      d.age += dt;
      if (d.age > DROP_LIFETIME) {
        d.n = 0;
        removed = true;
      }
    }
    if (++this.dropClock % 30 === 0) {
      mergeDrops(this.drops);
      removed = true;
    }
    if (removed) this.drops = this.drops.filter((d) => d.n > 0);
  }

  /** 플레이어 주변(reach m)의 더미 중 가장 가까운 것 */
  nearestDrop(p: PlayerState, reach = CONFIG.player.pickupReach): Drop | null {
    let best: Drop | null = null;
    let bd = reach;
    for (const d of this.drops) {
      const dist = Math.hypot(d.x - p.x, d.y - (p.y + 0.9), d.z - p.z);
      if (dist < bd) {
        bd = dist;
        best = d;
      }
    }
    return best;
  }

  /**
   * 주변 더미를 줍는다. 담을 자리가 모자라면 들어가는 만큼만 줍고 나머지는 바닥에 남는다.
   * 주운 것과 못 담은 것을 돌려준다.
   */
  collectDrops(p: PlayerState, reach = CONFIG.player.pickupReach): { picked: [number, number][]; left: number } {
    const inv = this.inventoryOf(p);
    const picked: [number, number][] = [];
    let left = 0;
    for (const d of this.drops) {
      if (Math.hypot(d.x - p.x, d.y - (p.y + 0.9), d.z - p.z) > reach) continue;
      const got = inv.add(d.item, d.n);
      if (got > 0) {
        d.n -= got;
        picked.push([d.item, got]);
      }
      left += d.n;
    }
    this.drops = this.drops.filter((d) => d.n > 0);
    return { picked, left };
  }

  /** 방향을 가장 가까운 동서남북 축으로 맞춘다 (쓰러진 줄기가 축에 정렬되어 월드 블록으로 다시 굳을 수 있게) */
  private cardinal(dx: number, dz: number): { x: number; z: number } {
    if (Math.abs(dx) >= Math.abs(dz)) return { x: dx >= 0 ? 1 : -1, z: 0 };
    return { x: 0, z: dz >= 0 ? 1 : -1 };
  }

  /* ---------------- 구조 붕괴 ---------------- */
  /** 월드에서 칸 하나가 사라진 뒤, 주변 구조 블록의 지탱을 다시 확인해 무너뜨린다 */
  afterWorldRemoval(x: number, y: number, z: number, push: { x: number; z: number }): void {
    const seeds: [number, number, number][] = [
      [x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1],
    ];
    const bad = findUnsupported(this.world, seeds);
    if (bad.length) this.collapse(bad, push);
  }

  /** 지탱을 잃은 칸들을 덩어리별로 잔해 선박으로 떼어 낸다. 잎뿐인 덩어리는 시든다 */
  private collapse(flat: number[], push: { x: number; z: number }): void {
    for (const g of groupCells(flat)) {
      let allLeaves = true;
      for (let i = 0; i < g.length; i += 3) if (!isLeaf(this.world.getBlock(g[i], g[i + 1], g[i + 2]))) allLeaves = false;
      if (allLeaves) {
        for (let i = 0; i < g.length; i += 3) this.world.setBlock(g[i], g[i + 1], g[i + 2], Block.Air);
        continue;
      }
      const ship = extractBody(this.world, g, this.nextShipId++);
      // 꼭대기가 push 쪽으로 넘어가도록 살짝 밀고 돌린다 (ω = 위 × push)
      ship.vx = push.x * 0.4;
      ship.vz = push.z * 0.4;
      ship.wx = push.z * 0.5;
      ship.wz = -push.x * 0.5;
      this.ships.push(ship);
    }
  }

  /** 선박 몸체가 이어지지 않은 둘 이상으로 갈라졌으면, 작은 쪽을 잔해로 떼어 낸다 */
  splitShip(ship: Ship): void {
    ship.refresh();
    const sol = ship.solid;
    const n = sol.length / 3;
    if (n < 2) return;
    const key = (x: number, y: number, z: number) => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);
    const at = new Map<number, number>();
    for (let i = 0; i < n; i++) at.set(key(sol[i * 3], sol[i * 3 + 1], sol[i * 3 + 2]), i);
    const seen = new Uint8Array(n);
    const comps: number[][] = [];
    for (let i0 = 0; i0 < n; i0++) {
      if (seen[i0]) continue;
      const comp: number[] = [];
      const stack = [i0];
      seen[i0] = 1;
      while (stack.length) {
        const i = stack.pop()!;
        comp.push(i);
        const x = sol[i * 3], y = sol[i * 3 + 1], z = sol[i * 3 + 2];
        for (let dz = -1; dz <= 1; dz++)
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const j = at.get(key(x + dx, y + dy, z + dz));
              if (j !== undefined && !seen[j]) {
                seen[j] = 1;
                stack.push(j);
              }
            }
      }
      comps.push(comp);
    }
    if (comps.length < 2) return;
    // 조타륜이 있는 쪽(없으면 가장 큰 쪽)이 원래 선박으로 남는다
    const helmKey = ship.helm ? key(ship.helm[0], ship.helm[1], ship.helm[2]) : -1;
    let mainIdx = 0;
    comps.forEach((c, k) => {
      if (helmKey >= 0 && c.some((i) => key(sol[i * 3], sol[i * 3 + 1], sol[i * 3 + 2]) === helmKey)) mainIdx = k;
      else if (helmKey < 0 && c.length > comps[mainIdx].length) mainIdx = k;
    });
    const origin = { ...ship.localToWorld(0, 0, 0, { x: 0, y: 0, z: 0 }) };
    comps.forEach((comp, k) => {
      if (k === mainIdx) return;
      const child = new Ship(this.nextShipId++);
      child.debris = true;
      const cells = comp.map((i) => [sol[i * 3], sol[i * 3 + 1], sol[i * 3 + 2]]);
      for (const [x, y, z] of cells) {
        child.body.setBlock(x, y, z, ship.body.getBlock(x, y, z));
        const dmg = ship.body.getDamage(x, y, z);
        if (dmg > 0) child.body.addDamage(x, y, z, dmg);
      }
      for (const [x, y, z] of cells) ship.body.setBlock(x, y, z, Block.Air);
      child.refresh();
      child.q.copy(ship.q);
      child.updateR();
      // 로컬 원점이 부모와 같은 월드 점에 오도록 질량중심 위치를 정한다
      const R = child.R;
      child.x = origin.x + R[0] * child.comX + R[1] * child.comY + R[2] * child.comZ;
      child.y = origin.y + R[3] * child.comX + R[4] * child.comY + R[5] * child.comZ;
      child.z = origin.z + R[6] * child.comX + R[7] * child.comY + R[8] * child.comZ;
      const v = ship.velocityAt(child.x, child.y, child.z, { x: 0, y: 0, z: 0 });
      child.vx = v.x;
      child.vy = v.y;
      child.vz = v.z;
      child.wx = ship.wx;
      child.wy = ship.wy;
      child.wz = ship.wz;
      child.px = child.x;
      child.py = child.y;
      child.pz = child.z;
      child.pq.copy(child.q);
      this.ships.push(child);
    });
  }

  /** 지형과 세게 부딪힌 충격을 양쪽 블록의 누적 피해로 나눈다. 약한 재료가 더 많이 상한다 */
  /**
   * 엔진이 알려 준 충돌 충격을 칸 피해로 바꾼다.
   * 같은 칸 쌍에 쌓인 에너지는 합치고, 약한 재료가 더 많이 받는다. 부서진 몸체는 갈라졌는지 확인한다.
   */
  private applyPhysicsImpacts(list: Impact[]): void {
    if (!list.length) return;
    const merged = new Map<string, Impact>();
    for (const im of list) {
      const k = `${im.a.id},${im.ax},${im.ay},${im.az}|${im.b ? im.b.id : 'w'},${im.bx},${im.by},${im.bz}`;
      const m = merged.get(k);
      if (m) m.energy += im.energy;
      else merged.set(k, { ...im });
    }
    const hurt = new Set<Ship>();
    const worldBroken: { x: number; y: number; z: number; dir: { x: number; z: number } }[] = [];
    for (const im of merged.values()) {
      const { a, b } = im;
      const ida = a.body.getBlock(im.ax, im.ay, im.az);
      if (ida <= 0) continue;
      const idb = b ? b.body.getBlock(im.bx, im.by, im.bz) : this.world.getBlock(im.bx, im.by, im.bz);
      if (idb <= 0) continue;
      const ba = MATERIAL[ida]?.brittle ?? 1;
      const bb = MATERIAL[idb]?.brittle ?? 1;
      const share = ba / (ba + bb); // 약한 쪽이 에너지를 더 받는다
      if (a.body.addDamage(im.ax, im.ay, im.az, impactDamage(ida, im.energy * share)) >= 1 && a.body.setBlock(im.ax, im.ay, im.az, Block.Air)) {
        hurt.add(a);
        this.spawnYield(ida, a, im.ax, im.ay, im.az);
      }
      if (b) {
        if (b.body.addDamage(im.bx, im.by, im.bz, impactDamage(idb, im.energy * (1 - share))) >= 1 && b.body.setBlock(im.bx, im.by, im.bz, Block.Air)) {
          hurt.add(b);
          this.spawnYield(idb, b, im.bx, im.by, im.bz);
        }
      } else if (this.world.addDamage(im.bx, im.by, im.bz, impactDamage(idb, im.energy * (1 - share))) >= 1 && this.world.setBlock(im.bx, im.by, im.bz, Block.Air)) {
        worldBroken.push({ x: im.bx, y: im.by, z: im.bz, dir: this.cardinal(a.vx, a.vz) });
        this.spawnYield(idb, undefined, im.bx, im.by, im.bz);
      }
    }
    for (const s of hurt) this.splitShip(s);
    for (const w of worldBroken) this.afterWorldRemoval(w.x, w.y, w.z, w.dir);
  }

  /**
   * 잠든 잔해가 땅 위에 축 방향으로 놓여 있으면 월드 블록으로 굳힌다.
   * 축에 맞지 않거나, 놓일 자리가 막혔거나, 굳은 뒤 지탱이 안 되면 잔해로 그대로 둔다.
   */
  private trySolidify(ship: Ship): boolean {
    this.solidifying = true;
    try {
      return this.solidify(ship);
    } finally {
      this.solidifying = false;
    }
  }

  private solidify(ship: Ship): boolean {
    const R = ship.R;
    const S: number[] = [];
    const usedCol = new Set<number>();
    for (let r = 0; r < 3; r++) {
      let best = 0;
      for (let c = 1; c < 3; c++) if (Math.abs(R[r * 3 + c]) > Math.abs(R[r * 3 + best])) best = c;
      if (Math.abs(R[r * 3 + best]) < 0.985 || usedCol.has(best)) {
        ship.noSolidify = true;
        return false;
      }
      usedCol.add(best);
      for (let c = 0; c < 3; c++) S[r * 3 + c] = c === best ? Math.sign(R[r * 3 + best]) : 0;
    }
    const sol = ship.solid;
    const cells: { x: number; y: number; z: number; id: number; dmg: number }[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < sol.length; i += 3) {
      const lx = sol[i] + 0.5 - ship.comX, ly = sol[i + 1] + 0.5 - ship.comY, lz = sol[i + 2] + 0.5 - ship.comZ;
      const wx = Math.floor(ship.x + S[0] * lx + S[1] * ly + S[2] * lz);
      const wy = Math.floor(ship.y + S[3] * lx + S[4] * ly + S[5] * lz);
      const wz = Math.floor(ship.z + S[6] * lx + S[7] * ly + S[8] * lz);
      const cur = this.world.getBlock(wx, wy, wz);
      const k = (wx * 7919 + wy) * 104729 + wz;
      if ((cur !== Block.Air && cur !== Block.Water) || seen.has(k)) {
        ship.noSolidify = true;
        return false;
      }
      seen.add(k);
      cells.push({ x: wx, y: wy, z: wz, id: rotateBlockBy(ship.body.getBlock(sol[i], sol[i + 1], sol[i + 2]), S), dmg: ship.body.getDamage(sol[i], sol[i + 1], sol[i + 2]) });
    }
    for (const c of cells) {
      this.world.setBlock(c.x, c.y, c.z, c.id);
      if (c.dmg > 0) this.world.addDamage(c.x, c.y, c.z, c.dmg);
    }
    if (findUnsupported(this.world, cells.map((c) => [c.x, c.y, c.z] as [number, number, number])).length) {
      for (const c of cells) this.world.setBlock(c.x, c.y, c.z, Block.Air); // 되돌린다: 땅에 닿지 않는다
      ship.noSolidify = true;
      return false;
    }
    this.ships = this.ships.filter((s) => s !== ship);
    return true;
  }

  /** 놓는 사람이 보는 방향을 동서남북(선박 위에서는 선수·우현·선미·좌현)으로 */
  facingFor(player: PlayerState, ship?: Ship): FacingId {
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    if (ship) {
      const d = ship.dirToLocal(fx, 0, fz, { x: 0, y: 0, z: 0 });
      return facingFromDir(d.x, d.z);
    }
    return facingFromDir(fx, fz);
  }

  /** 조준한 면 바깥 칸에 블록을 놓는다 */
  placeAt(t: Target, baseId: number, player: PlayerState): boolean {
    this.placeReason = '';
    if (!t.nx && !t.ny && !t.nz) return false;
    const x = t.x + t.nx, y = t.y + t.ny, z = t.z + t.nz;
    // 방향이 있는 블록은 놓는 사람이 보는 방향을 향한다 (선박 위에서는 선박 기준 방향)
    const id = hasFacing(baseId) ? withFacing(baseId, this.facingFor(player, t.kind === 'ship' ? t.ship : undefined)) : baseId;
    if (t.kind === 'world') {
      const b = this.world.getBlock(x, y, z);
      if (b !== Block.Air && b !== Block.Water) return false;
      if (BLOCK_SOLID[id] && playerOverlapsBox(player, x, y, z, x + 1, y + 1, z + 1)) return false;
      const ok = this.world.setBlock(x, y, z, id);
      // 구조 블록은 땅이나 다른 지탱된 구조에 이어져 있어야 놓을 수 있다 (배 위에서는 해당 없음)
      if (ok && isStruct(id) && findUnsupported(this.world, [[x, y, z]]).length) {
        this.world.setBlock(x, y, z, b);
        this.placeReason = 'unsupported';
        return false;
      }
      return ok;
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

  /** 조준한 대상을 '사용'한다 (등록된 상호작용 중 첫 번째로 맞는 것). 반응하는 것이 없으면 null → 기본 동작은 블록 놓기 */
  use(player: PlayerState, target: Target): UseResult | null {
    return useTarget({ sim: this, player, target, held: this.inventoryOf(player).held });
  }

  /** 조준한 대상에 대한 '사용' 안내 문구 (없으면 null) */
  useHint(player: PlayerState, target: Target): string | null {
    return hintFor({ sim: this, player, target, held: this.inventoryOf(player).held });
  }

  /** 레시피대로 만든다 (재료가 모자라거나 결과물이 들어갈 자리가 없으면 아무것도 바꾸지 않는다) */
  craft(player: PlayerState, recipe: Recipe): CraftCheck {
    return craft(this.inventoryOf(player), recipe);
  }

  /** 조타륜을 눌렀을 때: 선박 위 조타륜이면 탑승, 월드의 조타륜이면 연결된 블록을 선박으로 조립 */
  interactHelm(player: PlayerState, t: Target): InteractResult {
    if (t.kind === 'ship') {
      const ship = t.ship!;
      player.mounted = ship.id;
      // 조타륜이 보는 방향(선수 쪽)으로 시선을 돌린다
      const [fx, fz] = FACING_VEC[ship.helmFacing];
      const v = ship.dirToWorld(fx, 0, fz, { x: 0, y: 0, z: 0 });
      player.yaw = Math.atan2(-v.x, -v.z);
      player.pitch = -0.1;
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
      v: SAVE_VERSION,
      seed: this.seed,
      time: this.time,
      nextShipId: this.nextShipId,
      ships: this.ships.map((s) => s.serialize()),
      players: this.players.map((p) => ({ ...p })),
      inventories: [...this.inventories].map(([id, inv]) => [id, inv.snapshot()]),
      drops: this.drops.filter((d) => !d.ship).map((d) => ({ id: d.id, item: d.item, n: d.n, x: d.x, y: d.y, z: d.z, age: d.age })),
    };
  }

  static restore(raw: SimSnapshot, opts: { autoGenerate?: boolean } = {}): Sim {
    const s = migrateSnapshot<SimSnapshot>(raw); // 오래된 저장은 최신 형식으로 올린다 (더 새 저장이면 오류)
    const sim = new Sim(s.seed, opts);
    sim.time = s.time;
    sim.nextShipId = s.nextShipId;
    sim.ships = s.ships.map((x) => Ship.deserialize(x));
    sim.players = s.players.map((p) => ({ ...p }));
    for (const [id, snap] of s.inventories ?? []) sim.inventories.set(id, Inventory.from(snap));
    for (const d of s.drops ?? []) sim.drops.push({ ...d, vx: 0, vy: 0, vz: 0, ship: 0 });
    sim.nextDropId = Math.max(1, ...sim.drops.map((d) => d.id + 1));
    return sim;
  }
}

