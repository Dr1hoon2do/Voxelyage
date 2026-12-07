/**
 * Sim — 게임 시뮬레이션 한 판 (월드 + 선박 + 플레이어 + 바람).
 * DOM/Three.js 에 의존하지 않는다. 클라이언트와 (이후) 서버가 같은 클래스를 쓴다.
 */
import { BLOCK_PICKABLE, BLOCK_SOLID, Block } from './world/blocks';
import type { FacingId } from './world/blockmodels';
import { CONFIG } from './core/config';
import { SEA_LEVEL } from './core/constants';
import { hash2 } from './core/noise';
import { DEFAULT_ROOM, type RoomRules } from './room';
import type { Account } from './net/host';
import {
  createPlayer,
  emptyInput,
  type PlayerContext,
  type PlayerInput,
  type PlayerState,
} from './player';
import { useTarget, type UseResult } from './gameplay/interactions';
import { canCraft, craft, type CraftCheck, type Recipe } from './gameplay/recipes';
import { SAVE_VERSION, migrateSnapshot } from './saveFormat';
import { raycastVoxels, type RayHit } from './world/raycast';
import { ITEMS, Inventory, emptyKit, provisions, starterKit } from './gameplay/items';
import type { BlockStateSnapshot } from './world/blockStates';
import { BlockStateSystem } from './systems/blockStates';
import { ItemStore, isInstanceKey, type ItemInstanceSnapshot } from './gameplay/itemInstances';
import { TOOL_KINDS, checkToolParts, type ToolParts } from './gameplay/toolParts';
import { Physics } from './physics';
import './gameplay/content'; // 아이템·레시피·상호작용 정의를 레지스트리에 올린다
import { DiagnosticRecorder } from './diagnostics';
import type { Anchor, AnchorSnapshot } from './ships/anchors';
import type { Drop, DropSnapshot } from './gameplay/drops';
import { baseOf } from './gameplay/batch';
import { Ship, type ShipSnapshot } from './ships/ship';
import type { RopeKind } from './ships/sailRig';
import { SLOOP, buildSloop } from './ships/shipBuilder';
import { BuildingSystem } from './systems/building';
import { CollapseSystem } from './systems/collapse';
import { AnchorSystem } from './systems/anchoring';
import { DropSystem } from './systems/dropSystem';
import { ImpactSystem } from './systems/impacts';
import { MiningSystem } from './systems/mining';
import { WorldClock } from './systems/worldClock';
import { SimEvents } from './systems/events';
import { SpoilageSystem } from './systems/spoilage';
import { HungerSystem, type EatResult } from './systems/hunger';
import { CartSystem } from './systems/cart';
import { RegrowthSystem } from './systems/regrowth';
import { ThirstSystem, type DrinkResult } from './systems/thirst';
import { FishingSystem } from './systems/fishing';
import { StationSystem } from './systems/stations';
import { VitalsSystem } from './systems/vitals';
import { WeatherSystem } from './systems/weather';
import { CrewSystem, type CrewCommand } from './systems/crew';
import { CombatSystem, type HitClaim } from './systems/combat';
import { SeaTraffic, type TrafficSnapshot } from './systems/seaTraffic';
import { FaunaSystem } from './systems/fauna';
import { applyCommand, type ClientCommand, type CommandResult } from './protocol';
import { ProgressSystem } from './systems/progress';
import { ReputationSystem } from './systems/reputation';
import { SkillSystem } from './systems/skills';
import { ExplorationSystem } from './systems/exploration';
import { QuestSystem } from './systems/quests';
import { TreasureSystem } from './systems/treasure';
import type { ProgressSnapshot } from './progress/playerProgress';
import { SimEffects } from './systems/effects';
import type { OrdersSnapshot } from './ships/shipOrders';
import './entity/crewMember';
import { Item } from './gameplay/content/itemIds';
import { EntitySystem } from './systems/entities';
import { HarborSystem } from './systems/harbors';
import { MonsterSystem } from './systems/monsters';
import { TownSystem } from './systems/towns';
import { Npc } from './npc/npc';
import { Merchant } from './npc/merchant';
import { NPC_KINDS } from './npc/kinds';
import type { EntitySnapshot } from './entity/entity';
import { TradeSystem } from './systems/trade';
import type { Station } from './gameplay/recipes';
import { WaterFill } from './world/water';
import { World } from './world/world';
import { createWorldGen } from './world/generators';
import type { WorldGenerator } from './world/worldgen';

const NPC_NAMES = ['마르코', '이사벨', '요한', '카를로스', '엘레나', '톰', '리나', '하산', '프리다', '오스카'];

export interface Target extends RayHit {
  kind: 'world' | 'ship' | 'entity';
  /** 엔티티를 조준했을 때 그 엔티티의 id (블록이 아니므로 x,y,z 는 발 위치 칸이다) */
  entity?: number;
  ship?: Ship;
  id: number;
  /** 돛 줄을 조준했을 때: 어느 줄인가와 그 돛 뭉치 id (x,y,z 는 뭉치의 칸 하나) */
  rope?: RopeKind;
  group?: number;
}

export interface InteractResult {
  type: 'mounted' | 'assembled' | 'failed' | 'carted' | 'cartOff';
  text: string;
}

export interface SimSnapshot {
  /** 저장 형식 버전 (saveFormat.ts). 없으면 1 */
  v?: number;
  inventories?: [number, ReturnType<Inventory['snapshot']>][];
  /** 개별 아이템(도구, 물통): 인벤토리와 바닥에 있는 것의 부품·내구도·담긴 양 */
  /** 월드 생성 규칙 버전 (없으면 1) */
  genVersion?: number;
  /** 크리에이티브 모드 세계인가 */
  creative?: boolean;
  /** 방 설정 (최대 인원, PvP) */
  room?: RoomRules;
  /** 멀티플레이: 계정(닉네임, 소금, 검증값, 플레이어 id), 방장의 플레이어 id, 다음 플레이어 id */
  accounts?: Account[];
  hostPlayer?: number;
  nextPlayerId?: number;
  items?: ItemInstanceSnapshot[];
  /** 월드의 내용물 있는 블록 상태 (배 위의 것은 배 저장에 들어 있다) */
  blockStates?: BlockStateSnapshot[];
  /** 플레이어가 놓은 자연물 블록 위치 (송진 같은 드랍 판정) */
  placed?: string[];
  seed: number;
  time: number;
  nextShipId: number;
  ships: ShipSnapshot[];
  players: PlayerState[];
  drops?: DropSnapshot[];
  anchors?: AnchorSnapshot[];
  entities?: EntitySnapshot[];
  nextEntityId?: number;
  crewOrders?: OrdersSnapshot[];
  traffic?: TrafficSnapshot[];
  progress?: ProgressSnapshot[];
  /** 상인을 이미 세운 항구 표식 */
  harbors?: string[];
  towns?: string[];
  monsters?: { slain: Record<string, number>; filled: Record<string, number> };
}

/** 접속한 플레이어가 시작하는 곳: 시작 자리에서 이 거리(m) 안 */
export const SPAWN_RADIUS = 30;

export class Sim implements PlayerContext {
  /** 월드 생성기 (규칙 버전은 gen.version, 저장에 기록된다) */
  readonly gen: WorldGenerator;
  readonly world: World;
  readonly physics: Physics;
  /** 진단 기록 (켜 두면 틱마다 상태를 링 버퍼에 남긴다) */
  recorder: DiagnosticRecorder | null = null;
  readonly water: WaterFill;
  ships: Ship[] = [];
  players: PlayerState[] = [];
  /** 저장에서 불러온 계정 목록 (멀티플레이 호스트가 이어받는다) */
  savedAccounts: Account[] = [];
  /** 다음에 만들 플레이어의 id (나간 사람의 id 를 다시 쓰지 않는다) */
  nextPlayerId = 1;
  readonly inventories = new Map<number, Inventory>();
  /** 개별 아이템(도구, 물통)의 데이터. 인벤토리는 이 저장소를 함께 쓴다 */
  readonly items = new ItemStore();
  /** 월드 시계 (유통기한·허기·재입고의 기준). time 은 그 초 단위 값이다 */
  readonly clock = new WorldClock();
  get time(): number {
    return this.clock.seconds;
  }
  set time(v: number) {
    this.clock.seconds = v;
  }
  nextShipId = 1;
  private readonly windBase: number;
  /** 바람 방향을 고정한다 (테스트·연출용, rad: +X 에서 +Z 쪽으로 잰 값). null 이면 시간에 따라 서서히 돈다 */
  windAngleOverride: number | null = null;
  /** 크리에이티브 모드: 체력·기력·허기·갈증·무게 제한이 없고, 블록은 한 번에 캐지고, 놓아도 아이템이 줄지 않는다 (저장된다) */
  creative = false;
  /** 방 설정: 세계를 만들 때 정한다 (최대 인원, 플레이어끼리 공격 가능 여부) */
  room: RoomRules = { ...DEFAULT_ROOM };
  /** 크리에이티브에서 고른 날씨 (null = 자연 그대로). 저장하지 않는다 */
  weatherOverride: 'clear' | 'cloudy' | 'rain' | 'storm' | null = null;
  /** 시스템들: 구현은 systems/ 아래에 있고, 여기서는 연결만 한다 */
  readonly mining = new MiningSystem(this);
  readonly blockStates = new BlockStateSystem(this);
  readonly cart = new CartSystem(this);
  readonly building = new BuildingSystem(this);
  readonly collapse = new CollapseSystem(this);
  readonly dropSystem = new DropSystem(this);
  readonly anchorSystem = new AnchorSystem(this);
  readonly spoilage = new SpoilageSystem(this);
  readonly hunger = new HungerSystem(this);
  readonly thirst = new ThirstSystem(this);
  readonly regrowth = new RegrowthSystem(this);
  readonly fishing = new FishingSystem(this);
  readonly stations = new StationSystem(this);
  readonly vitals = new VitalsSystem(this);
  readonly weather = new WeatherSystem(this);
  readonly crew = new CrewSystem(this);
  readonly combat = new CombatSystem(this);
  /** 바다의 NPC 배 (상선·해적선) */
  readonly traffic = new SeaTraffic(this);
  /** 야생 동물 (물고기 떼, 갈매기) */
  readonly fauna = new FaunaSystem(this);
  /** 플레이어별 진행 기록과 그 규칙 (평판, 의뢰, 탐험, 보물) */
  readonly progress = new ProgressSystem(this);
  readonly reputation = new ReputationSystem(this);
  readonly skills = new SkillSystem(this);
  readonly exploration = new ExplorationSystem(this);
  readonly quests = new QuestSystem(this);
  readonly treasure = new TreasureSystem(this);
  /** 화면에 알릴 순간 효과 (총구 불꽃, 폭발 …) */
  readonly effects = new SimEffects();
  /** 화폐 아이템 id (사망 시 일부를 잃는다) */
  readonly coinItem = Item.Coin;
  /** 월드를 돌아다니는 모든 엔티티 (NPC, 이후 동물·물고기 …) */
  readonly entities = new EntitySystem(this);
  readonly harbors = new HarborSystem(this);
  readonly monsters = new MonsterSystem(this);
  readonly towns = new TownSystem(this);
  readonly trade = new TradeSystem(this);
  /** 플레이어에게 알릴 소식 (클라이언트가 꺼내 토스트로 보여 준다) */
  readonly events = new SimEvents();
  readonly impacts = new ImpactSystem(this);

  constructor(
    readonly seed: number,
    opts: { autoGenerate?: boolean; generate?: (cx: number, cy: number, cz: number) => Uint8Array; genVersion?: number; creative?: boolean; room?: RoomRules } = {},
  ) {
    this.creative = !!opts.creative;
    if (opts.room) this.room = { ...opts.room };
    this.gen = createWorldGen(seed, opts.genVersion ?? 1);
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
      if (this.collapse.solidifying) return; // 굳히는 중의 월드 변경은 잠든 선박을 깨우지 않는다 (자기 자신을 깨워 무한히 다시 시도하는 일을 막는다)
      for (const s of this.ships) {
        if (s.asleep && Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y, z + 0.5 - s.z) < s.radius + 3) {
          s.wake();
          s.noSolidify = false;
        }
      }
    };
    this.windBase = hash2(seed, 77, 5) * Math.PI * 2;
    this.harbors.auto = !opts.generate;
    this.traffic.auto = !opts.generate;
    this.fauna.auto = !opts.generate;
  }

  /** 엔티티의 충돌 몸을 맞추기 위한 현재 월드 위치들 (찌처럼 몸이 없는 것은 뺀다) */
  entityPoses(): { id: number; x: number; y: number; z: number; width: number; height: number }[] {
    const out = [];
    for (const e of this.entities.list) {
      if (!e.solid) continue;
      const w = e.worldPos(this);
      out.push({ id: e.id, x: w.x, y: w.y, z: w.z, width: e.width, height: e.height });
    }
    return out;
  }

  getShip(id: number): Ship | undefined {
    for (const s of this.ships) if (s.id === id) return s;
    return undefined;
  }

  /** 지금 바람 세기 (m/s): 기본 세기에 날씨(폭풍일수록 세다)를 곱한다 */
  windSpeed(): number {
    return CONFIG.ship.windSpeed * this.weather.at().wind;
  }

  /** 바람이 불어가는 방향. angle 은 +X 에서 +Z 쪽으로 잰 값 */
  wind(): { x: number; z: number; angle: number } {
    if (this.windAngleOverride !== null) return { x: Math.cos(this.windAngleOverride), z: Math.sin(this.windAngleOverride), angle: this.windAngleOverride };
    const c = CONFIG.ship.wind;
    const a = this.windBase + c.turnA * Math.sin(this.time * 0.021) + c.turnB * Math.sin(this.time * 0.053 + 1.7);
    return { x: Math.cos(a), z: Math.sin(a), angle: a };
  }

  addPlayer(x = 0, y = 0, z = 0): PlayerState {
    const p = createPlayer(this.nextPlayerId++, x, y, z);
    this.players.push(p);
    return p;
  }

  /** 플레이어를 세계에서 뺀다 (접속 종료). 인벤토리는 그대로 남는다 */
  removePlayer(p: PlayerState): void {
    this.players = this.players.filter((q) => q !== p);
    this.physics.players.release(p);
  }

  /** 플레이어의 인벤토리 (없으면 빈 것을 만든다) */
  inventoryOf(p: PlayerState): Inventory {
    let inv = this.inventories.get(p.id);
    if (!inv) {
      inv = new Inventory();
      inv.clock = this.clock;
      this.inventories.set(p.id, inv);
    }
    inv.creative = this.creative;
    if (inv.store !== this.items) inv.attach(this.items); // 밖에서 만들어 넣은 인벤토리도 같은 저장소를 쓰게 한다
    return inv;
  }

  /** 인벤토리와 바닥 어디에도 없는 개별 아이템 데이터는 저장하지 않는다 */
  private referencedItemKeys(): Set<number> {
    const keep = new Set<number>();
    for (const inv of this.inventories.values()) for (const k of inv.allKeys()) if (isInstanceKey(k)) keep.add(k);
    for (const d of this.drops) if (isInstanceKey(d.item)) keep.add(d.item);
    for (const k of this.blockStates.referencedKeys()) if (isInstanceKey(k)) keep.add(k);
    return keep;
  }

  /**
   * 부품으로 도구를 만든다. 부품 재료를 하나씩 쓰고 새 도구를 가방에 넣는다. 부품이 모자라거나 자리가 없으면 아무것도 바꾸지 않는다.
   * 접착제는 선택이다.
   */
  craftTool(p: PlayerState, tool: number, parts: Partial<ToolParts>): { ok: boolean; text: string; key?: number } {
    const kind = TOOL_KINDS[tool];
    if (!kind) return { ok: false, text: '만들 수 없는 도구다' };
    const bad = checkToolParts(kind, parts);
    if (bad) return { ok: false, text: bad };
    const inv = this.inventoryOf(p);
    const used = [parts.head, parts.handle, parts.lashing, parts.glue].filter((x): x is number => x !== undefined);
    const amount = (item: number) => (item === parts.glue && ITEMS[item]?.unit === 'g' ? 20 : 1); // 접착제(g)는 20g 쓴다
    // 부품 재료는 가방과 가까운 바닥의 것을 합쳐서 쓴다
    const needs = [...new Set(used)].map((item): [number, number] => [item, used.filter((x) => x === item).reduce((a, x) => a + amount(x), 0)]);
    for (const [item, need] of needs) {
      if (this.poolCount(p, item) < need) return { ok: false, text: `${ITEMS[item].name}이(가) 모자란다` };
    }
    const pull = this.pullFromGround(p, needs);
    const snap = inv.snapshot();
    for (const item of used) inv.remove(item, amount(item));
    const inst = this.items.createTool(tool, parts as ToolParts);
    if (inv.add(inst.key, 1) < 1) {
      inv.restore(snap);
      this.items.delete(inst.key);
      pull.revert();
      return { ok: false, text: '가방에 자리가 없다' };
    }
    this.dropSystem.prune();
    return { ok: true, text: `${ITEMS[tool].name}을(를) 만들었다`, key: inst.key };
  }

  /** 개별 도구의 내구도를 amount 만큼 고친다. 고친 양 (0 이면 고칠 수 없거나 이미 멀쩡하다) */
  repairTool(p: PlayerState, key: number, amount: number): number {
    const inv = this.inventoryOf(p);
    if (!isInstanceKey(key) || inv.count(key) < 1) return 0;
    return this.items.repair(key, amount);
  }

  tick(dt: number, inputs: PlayerInput[]): void {
    this.time += dt;
    for (const p of this.players) {
      p.px = p.x;
      p.py = p.y;
      p.pz = p.z;
    }
    const w = this.wind();
    const env = { world: this.world, windX: w.x, windZ: w.z, windSpeed: this.windSpeed() };
    // 플레이어 입력으로 정해지는 값 (짐 무게에 따른 속도·점프·질량)
    const entries: { p: PlayerState; input: PlayerInput }[] = [];
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const inv = this.inventories.get(p.id);
      p.swingCd = Math.max(0, p.swingCd - dt);
      p.speedMul = (inv ? inv.speedMul() : 1) * this.thirst.debuffMul(p) * this.cart.speedScale(p); // 짐이 무겁거나 굶주리고 목마르거나 수레가 처지면 느려진다
      p.jumpMul = inv ? inv.jumpMul() : 1;
      p.mass = CONFIG.player.bodyMass + (inv ? inv.totalMass() : 0);
      if (p.cart && inputs[i]?.dismount) this.cart.release(p, this.getShip(p.cart)); // 내리기 키로 손잡이를 놓는다
      entries.push({ p, input: this.vitals.filterInput(p, inputs[i] ?? emptyInput()) });
    }
    // 구조물(선박·잔해)과 플레이어의 물리: 힘 계산, 엔진 적분(지형·구조물·플레이어 충돌 포함), 충격 피해
    this.cart.update(); // 수레 손잡이가 플레이어를 따라가게 끄는 힘을 정한다
    this.impacts.applyBodies();
    this.impacts.apply(this.physics.step(this.ships, dt, env, this, entries, this.drops, this.anchorSystem.list, this.entityPoses()));
    this.dropSystem.age(dt);
    this.regrowth.update(dt);
    this.vitals.update(dt, entries);
    this.hunger.update(dt);
    this.thirst.update(dt);
    this.blockStates.update(dt);
    this.spoilage.update(dt);
    this.traffic.update(dt);
    this.fauna.update(dt);
    this.exploration.update(dt);
    this.crew.update(dt);
    this.entities.update(dt);
    this.harbors.update(dt);
    this.monsters.update(dt);
    this.towns.update(dt);
    this.recorder?.record(this, inputs[0]);
    // 가만히 놓인 잔해는 월드 블록으로 다시 굳는다
    for (const s of [...this.ships]) if (s.debris && s.asleep && !s.noSolidify && !s.floating) this.collapse.trySolidify(s);
    if (this.ships.some((s) => s.empty)) this.ships = this.ships.filter((s) => !s.empty);
    this.anchorSystem.prune();
    this.anchorSystem.update(dt);
    this.water.step(CONFIG.world.waterFillPerTick);
    if (this.creative) this.creativeNeeds();
  }

  /** 크리에이티브: 필요(허기, 갈증, 기력, 숨, 체력)가 늘 가득하다 */
  private creativeNeeds(): void {
    for (const p of this.players) {
      if (p.dead) continue;
      p.hunger = 1;
      p.thirst = 1;
      p.breath = 1;
      p.exhausted = false;
      p.stamina = CONFIG.vitals.maxStamina;
      p.health = CONFIG.vitals.maxHealth;
    }
  }

  /* ---------------- 시작 ---------------- */
  /** 시작 섬 북쪽 바다에 시작 선박을 띄우고 플레이어를 갑판에 세운다 */
  setupNewGame(): { player: PlayerState; ship: Ship } {
    this.clock.setHour(CONFIG.time.startHour);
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
    const kit = starterKit(this.clock);
    provisions(kit);
    this.inventories.set(player.id, kit);
    return { player, ship };
  }

  /** 새 게임을 시작한다: 월드 생성 v2는 대륙 해안에 서서 (배 없이), v1은 시작 섬 북쪽 바다의 배 위에서 시작한다 */
  startNewGame(): PlayerState {
    const site = this.gen.startSite();
    if (!site) return this.setupNewGame().player;
    this.clock.setHour(CONFIG.time.startHour);
    return this.setupCoastStart(site);
  }

  /** 이미 있는 세계에 새 플레이어를 들인다 (멀티플레이 접속): 시작 자리에서 반경 30 m 안의 뭍에서 맨손으로 시작한다 */
  spawnPlayer(): PlayerState {
    const site = this.gen.startSite();
    if (!site) return this.setupNewGame().player;
    const n = this.players.length;
    let at = site;
    for (let i = 0; i < 24; i++) {
      // 결정적 난수: 접속 순서마다 다른 자리
      const a = hash2(n, i, this.seed + 91) * Math.PI * 2;
      const r = Math.sqrt(hash2(n, i, this.seed + 92)) * SPAWN_RADIUS;
      const x = Math.floor(site.x + Math.cos(a) * r), z = Math.floor(site.z + Math.sin(a) * r);
      if (this.gen.surfaceAt(x, z) >= SEA_LEVEL + 1) {
        at = { x, z };
        break;
      }
    }
    return this.setupCoastStart(at);
  }

  /** 월드 생성 v2: 대륙 해안의 시작 자리에 서서 시작한다 (배 없이) */
  private setupCoastStart(site: { x: number; z: number }): PlayerState {
    const h = this.gen.surfaceAt(site.x, site.z);
    this.world.ensureChunk(Math.floor(site.x / 16), Math.floor((h + 1) / 16), Math.floor(site.z / 16));
    const player = this.addPlayer(site.x + 0.5, h + 1, site.z + 0.5);
    if (this.creative) player.fly = true; // 크리에이티브는 날아서 시작한다
    player.px = player.x;
    player.py = player.y;
    player.pz = player.z;
    player.yaw = Math.PI; // 남쪽(대륙 안쪽)을 본다
    player.pitch = -0.05;
    this.inventories.set(player.id, emptyKit(this.clock)); // 맨손으로 시작한다
    return player;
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
        return b > 0 && (BLOCK_SOLID[b] === 1 || BLOCK_PICKABLE[b] === 1);
      },
      ox, oy, oz, dx, dy, dz, reach,
    );
    if (wh) best = { ...wh, kind: 'world', id: this.world.getBlock(wh.x, wh.y, wh.z) };
    const eh = this.entities.pick(ox, oy, oz, dx, dy, dz, reach);
    if (eh && (!best || eh.dist < best.dist)) {
      const w = eh.entity.worldPos(this);
      best = { x: Math.floor(w.x), y: Math.floor(w.y), z: Math.floor(w.z), nx: 0, ny: 0, nz: 0, dist: eh.dist, kind: 'entity', id: 0, entity: eh.entity.id };
    }
    for (const s of this.ships) {
      if (Math.hypot(ox - s.x, oy - s.y, oz - s.z) > s.radius + reach + 1) continue;
      const h = s.raycast(ox, oy, oz, dx, dy, dz, reach);
      if (h && (!best || h.dist < best.dist)) best = { ...h, kind: 'ship', ship: s, id: s.body.getBlock(h.x, h.y, h.z) };
      // 돛 줄: 천 앞에 늘어져 있어서 조금 뒤에 있어도 줄을 먼저 잡는다
      const r = s.pickRope(ox, oy, oz, dx, dy, dz, reach);
      if (r && (!best || r.dist < best.dist + 0.5)) {
        const c = r.group.cells;
        best = { x: c[0], y: c[1], z: c[2], nx: 0, ny: 0, nz: 0, dist: r.dist, kind: 'ship', ship: s, id: Block.Sail, rope: r.kind, group: r.group.id };
      }
    }
    return best;
  }

  /* ---------------- 위임 (구현은 systems/ 아래 시스템에 있다) ---------------- */
  /** 조준한 블록을 한 번 내려친다 (공격 모션의 타격 순간에 호출) */
  swingHit(p: PlayerState, t: Target): { ok: boolean; damage: number; perSwing: number; broken: boolean; blocked: boolean } {
    if (p.dead) return { ok: false, damage: 0, perSwing: 0, broken: false, blocked: false };
    const strong = this.vitals.canWork(p);
    this.vitals.spend(p, CONFIG.vitals.swingCost);
    const r = this.mining.swingHit(p, t, strong ? 1 : 0.4); // 지치면 힘이 덜 실린다
    return r;
  }
  /** 연속으로 dt 초 동안 일을 하는 방식 (스윙이 없는 곳에서 쓴다: 테스트, 자동화) */
  workTarget(p: PlayerState, t: Target, dt: number): { damage: number; rate: number; broken: boolean; blocked: boolean } {
    return this.mining.workTarget(p, t, dt);
  }
  /** 블록을 캔다. 캔 블록 id 를 돌려준다 (실패하면 0) */
  breakTarget(t: Target, by?: PlayerState): number {
    return this.mining.breakTarget(t, by);
  }
  /** 손에 든 재료로 조준한 면 바깥 칸에 블록을 놓는다 */
  placeHeld(p: PlayerState, t: Target): 'ok' | 'noitem' | 'short' | 'blocked' | 'unsupported' | 'cartlimit' {
    return this.building.placeHeld(p, t);
  }
  /** 조준한 면 바깥 칸에 블록을 놓는다 */
  placeAt(t: Target, baseId: number, player: PlayerState): boolean {
    return this.building.placeAt(t, baseId, player);
  }
  /** 놓는 사람이 보는 방향을 동서남북(선박 위에서는 선수·우현·선미·좌현)으로 */
  facingFor(player: PlayerState, ship?: Ship): FacingId {
    return this.building.facingFor(player, ship);
  }
  /** 조타륜을 눌렀을 때: 선박 위 조타륜이면 탑승, 월드의 조타륜이면 연결된 블록을 선박으로 조립 */
  interactHelm(player: PlayerState, t: Target): InteractResult {
    return this.building.interactHelm(player, t);
  }
  /** 닻을 내린다 (구조물 로컬 칸 좌표에서). 올리기는 raiseAnchor */
  dropAnchor(ship: Ship, lx: number, ly: number, lz: number, length?: number): Anchor {
    return this.anchorSystem.drop(ship, lx, ly, lz, length);
  }
  raiseAnchor(shipId: number): boolean {
    return this.anchorSystem.raiseOf(shipId);
  }
  get anchors(): Anchor[] {
    return this.anchorSystem.list;
  }
  /** 바닥 아이템 목록 */
  get drops(): Drop[] {
    return this.dropSystem.list;
  }
  set drops(v: Drop[]) {
    this.dropSystem.list = v;
  }
  spawnDrop(item: number, n: number, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): Drop {
    return this.dropSystem.spawnDrop(item, n, x, y, z, vx, vy, vz);
  }
  /** 가방에서 꺼낸 것을 플레이어 앞(dx,dz 방향)에 던진다 */
  dropItem(p: PlayerState, item: number, n: number, dx: number, dz: number): void {
    this.dropSystem.dropItem(p, item, n, dx, dz);
  }
  /** 플레이어 주변(reach m)의 더미 중 가장 가까운 것 */
  nearestDrop(p: PlayerState, reach = CONFIG.player.pickupReach): Drop | null {
    return this.dropSystem.nearestDrop(p, reach);
  }
  /** 주변 더미를 줍는다. 담을 자리가 모자라면 들어가는 만큼만 줍는다 */
  collectDrops(p: PlayerState, reach = CONFIG.player.pickupReach): { picked: [number, number][]; left: number } {
    return this.dropSystem.collectDrops(p, reach);
  }
  /** 월드에서 칸 하나가 사라진 뒤, 주변 구조 블록의 지탱을 다시 확인해 무너뜨린다 */
  afterWorldRemoval(x: number, y: number, z: number, push: { x: number; z: number }): void {
    this.collapse.afterWorldRemoval(x, y, z, push);
  }
  /** 선박 몸체가 이어지지 않은 둘 이상으로 갈라졌으면, 작은 쪽을 잔해로 떼어 낸다 */
  splitShip(ship: Ship): void {
    this.collapse.splitShip(ship);
  }
  /** 조준한 대상을 '사용'한다 (등록된 상호작용 중 첫 번째로 맞는 것). 반응하는 것이 없으면 null → 기본 동작은 블록 놓기 */
  use(player: PlayerState, target: Target): UseResult | null {
    return useTarget({ sim: this, player, target, held: this.inventoryOf(player).held });
  }

  /** 죽었을 때 다시 일어나는 곳: 가장 가까운 항구(이미 세운 곳), 없으면 시작 지점의 바다 */
  respawnPoint(p: PlayerState): { x: number; y: number; z: number; ship: number } {
    let best: { x: number; y: number; z: number } | null = null;
    let bd = Infinity;
    for (const e of this.entities.ofType(Npc)) {
      if (!e.merchant || e.ship) continue;
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d < bd) {
        bd = d;
        best = { x: e.x, y: e.y, z: e.z + 2.5 };
      }
    }
    if (best) return { ...best, ship: 0 };
    const home = this.gen.version >= 4 ? (this.towns.nearest(p.x, p.z) ?? this.gen.startSite()) : null;
    if (home) return { x: home.x, y: this.gen.surfaceAt(Math.floor(home.x), Math.floor(home.z)) + 2, z: home.z, ship: 0 };
    const s = this.findStart();
    return { x: s.x + 3.5, y: SEA_LEVEL + 3, z: s.z + 8, ship: 0 };
  }

  /** 플레이어에게 피해를 준다 (원인은 화면에 표시된다). 죽으면 true */
  damagePlayer(p: PlayerState, amount: number, cause: string): boolean {
    return this.vitals.damage(p, amount, cause);
  }

  /** 공격한다 (시선 방향): 무기·도구로 앞의 생명체를 치거나 총을 쏜다 */
  attack(p: PlayerState, dx: number, dy: number, dz: number, claim?: HitClaim) {
    return this.combat.attack(p, dx, dy, dz, claim);
  }

  /** 선원에게 지시한다 (돛, 닻, 노, 목적지, 정지) */
  commandCrew(p: PlayerState, cmd: CrewCommand) {
    return this.crew.command(p, cmd);
  }

  /** 선원을 고용한다 (플레이어가 서 있는 배에 태운다) */
  hireCrew(p: PlayerState, cost?: number) {
    return this.crew.hire(p, cost);
  }

  /** 죽은 플레이어를 부활시킨다 */
  respawn(p: PlayerState): void {
    this.vitals.respawn(p);
  }

  /** 레시피대로 만든다 (재료가 모자라거나, 제작대가 멀거나, 결과물이 들어갈 자리가 없으면 아무것도 바꾸지 않는다) */
  craft(player: PlayerState, recipe: Recipe): CraftCheck {
    if (!this.stations.near(player, recipe.station)) return { ok: false, reason: 'station' };
    const inv = this.inventoryOf(player);
    const pull = this.pullFromGround(player, recipe.inputs);
    const res = craft(inv, recipe);
    if (res.ok) {
      this.dropSystem.prune();
      this.craftSkill(player, recipe);
    }
    else pull.revert();
    return res;
  }

  /** 조리(화덕)와 금속 제작(대장간)은 그 분야 경험치를 주고, 숙련이 높으면 결과가 하나 더 나온다 */
  private craftSkill(p: PlayerState, recipe: Recipe): void {
    const id = recipe.station === 'stove' ? 'cooking' : recipe.station === 'forge' ? 'smithing' : null;
    if (!id) return;
    this.skills.gain(p, id, 2);
    if (this.skills.roll(p, id, 0.04)) this.inventoryOf(p).add(recipe.output[0], recipe.output[1]);
  }

  /** 가방, 가까운 바닥(약 4m), 가까운 보관함(약 3칸)을 합친 개수: 제작은 바닥과 보관함의 재료도 쓴다 */
  poolCount(player: PlayerState, item: number): number {
    return this.inventoryOf(player).count(item) + this.dropSystem.groundCount(player, item) + this.blockStates.containerCount(player, item);
  }

  /**
   * 가방에 모자란 재료를 가까운 바닥과 보관함에서 가방으로 끌어온다 (제작 직전). 제작이 실패하면 revert 로 모두 되돌린다.
   * 무게 한도 때문에 다 못 담은 몫은 바닥에 그대로 남는다.
   */
  private pullFromGround(player: PlayerState, needs: readonly (readonly [number, number])[]): { revert(): void } {
    const inv = this.inventoryOf(player);
    const log: { taken: { drop: Drop; n: number }[]; key: number; added: number }[] = [];
    const clog: { cell: Record<number, number>; key: number; n: number; added: number }[] = [];
    for (const [item, n] of needs) {
      let missing = n - inv.count(item);
      if (missing <= 0) continue;
      const taken = this.dropSystem.takeGround(player, item, missing);
      for (const t of taken) {
        const added = inv.add(t.drop.item, t.n);
        if (added < t.n) this.dropSystem.giveBack([{ drop: t.drop, n: t.n - added }]); // 못 담은 몫은 바닥에
        log.push({ taken: [{ drop: t.drop, n: added }], key: t.drop.item, added });
        missing -= added;
      }
      // 그래도 모자라면 가까운 보관함에서 (상자, 화덕 …)
      if (missing > 0) {
        for (const t of this.blockStates.takeFromContainers(player, item, missing)) {
          const added = inv.add(t.key, t.n);
          if (added < t.n) this.blockStates.giveBackToContainers([{ cell: t.cell, key: t.key, n: t.n - added }]); // 못 담은 몫은 보관함에
          clog.push({ cell: t.cell, key: t.key, n: t.n, added });
        }
      }
    }
    return {
      revert: () => {
        for (const l of log) {
          inv.remove(l.key, l.added);
          this.dropSystem.giveBack(l.taken);
        }
        for (const l of clog) {
          inv.remove(l.key, l.added);
          this.blockStates.giveBackToContainers([{ cell: l.cell, key: l.key, n: l.added }]);
        }
      },
    };
  }

  /** 지금 만들 수 있나 (제작을 시작하기 전 확인). 가방과 가까운 바닥의 재료를 합쳐서 본다. 못 하면 이유 글 */
  canCraftNow(player: PlayerState, recipe: Recipe): { ok: boolean; text: string } {
    if (!this.stations.near(player, recipe.station)) return { ok: false, text: '제작대 가까이에서만 만들 수 있다' };
    const inv = this.inventoryOf(player);
    if (recipe.needTool && !inv.holdable().some((k) => ITEMS[baseOf(k)]?.tool === recipe.needTool)) return { ok: false, text: '도구가 필요하다' };
    if (recipe.inputs.some(([item, n]) => this.poolCount(player, item) < n)) return { ok: false, text: '재료가 모자라다' };
    const pull = this.pullFromGround(player, recipe.inputs);
    const c = canCraft(inv, recipe);
    pull.revert();
    if (c.ok) return { ok: true, text: '' };
    return { ok: false, text: c.reason === 'full' ? '더는 들 수 없다 (최대 무게)' : c.reason === 'tool' ? '도구가 필요하다' : '재료가 모자라다' };
  }

  /** 지금 쓸 수 있는 제작대 (손 제외) */
  stationsNear(player: PlayerState): Station[] {
    return this.stations.available(player);
  }

  /** NPC 를 월드에 세운다 (kind: content/npcKinds.ts 의 종류) */
  spawnNpc(kind: string, x: number, y: number, z: number, yaw: number, opts: { ship?: number; key?: string; name?: string } = {}): Npc {
    const def = NPC_KINDS[kind];
    if (!def) throw new Error(`없는 NPC 종류 ${kind}`);
    const id = this.entities.newId();
    const npc = new Npc(id, kind, opts.name ?? NPC_NAMES[(id * 7 + Math.floor(Math.abs(x + z))) % NPC_NAMES.length], x, y, z, yaw, opts.ship ?? 0, opts.key ?? '');
    if (def.merchant) npc.merchant = new Merchant(def.merchant, this.clock.day);
    return this.entities.spawn(npc);
  }

  /** 상인 시세 */
  tradeQuote(player: PlayerState, npcId: number) {
    return this.trade.quote(player, npcId);
  }
  buyFrom(player: PlayerState, npcId: number, item: number, n = 1) {
    return this.trade.buy(player, npcId, item, n);
  }
  sellTo(player: PlayerState, npcId: number, key: number, n = 1) {
    return this.trade.sell(player, npcId, key, n);
  }

  /** 클라이언트가 보낸 명령 하나를 실행한다 (protocol.ts). 멀티에서는 서버가 이 한 곳으로 받는다 */
  apply(player: PlayerState, command: ClientCommand): CommandResult {
    return applyCommand(this, player, command);
  }

  /** 의뢰: 수락·포기·배달 완료 */
  acceptQuest(p: PlayerState, npcId: number, offerId: string) {
    return this.quests.accept(p, npcId, offerId);
  }
  abandonQuest(p: PlayerState, questId: string) {
    return this.quests.abandon(p, questId);
  }
  turnInQuests(p: PlayerState, npcId: number) {
    return this.quests.turnIn(p, npcId);
  }
  /** 손에 든 보물 지도를 읽는다 */
  readTreasureMap(p: PlayerState) {
    return this.treasure.readMap(p);
  }

  /** 항구 상인에게서 선원을 고용한다 */
  hireFromMerchant(player: PlayerState, npcId: number) {
    return this.trade.hireCrew(player, npcId);
  }

  /** 손에 든 음식을 먹는다 */
  eat(player: PlayerState): EatResult {
    return this.hunger.eat(player);
  }

  /** 낚싯대를 쓴다 (던지기·건지기·거두기). 낚싯대를 들고 있지 않으면 false */
  drink(player: PlayerState, dir: [number, number, number], seconds: number): DrinkResult {
    return this.thirst.drink(player, dir, seconds);
  }

  fillHeld(player: PlayerState, dir: [number, number, number]): DrinkResult {
    return this.thirst.fill(player, dir);
  }

  useRod(player: PlayerState, dx: number, dy: number, dz: number): boolean {
    return this.fishing.use(player, dx, dy, dz);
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
      genVersion: this.gen.version,
      creative: this.creative || undefined,
      room: { ...this.room },
      nextPlayerId: this.nextPlayerId,
      items: this.items.snapshot(this.referencedItemKeys()),
      blockStates: this.blockStates.snapshotWorld(),
      placed: [...this.world.placed],
      anchors: this.anchorSystem.snapshot(),
      entities: this.entities.snapshot().entities,
      nextEntityId: this.entities.nextId,
      crewOrders: this.crew.snapshot(),
      traffic: this.traffic.snapshot(),
      progress: this.progress.snapshot(),
      harbors: this.harbors.snapshot(),
      monsters: this.monsters.snapshot(),
      towns: this.towns.snapshot(),
      drops: this.drops.filter((d) => !d.ship).map((d) => ({ id: d.id, item: d.item, n: d.n, x: d.x, y: d.y, z: d.z, age: d.age })),
    };
  }

  static restore(raw: SimSnapshot, opts: { autoGenerate?: boolean; generate?: (cx: number, cy: number, cz: number) => Uint8Array } = {}): Sim {
    const s = migrateSnapshot<SimSnapshot>(raw); // 오래된 저장은 최신 형식으로 올린다 (더 새 저장이면 오류)
    const sim = new Sim(s.seed, { ...opts, genVersion: s.genVersion ?? 1, creative: !!s.creative, room: s.room });
    sim.time = s.time;
    sim.nextShipId = s.nextShipId;
    sim.ships = s.ships.map((x) => Ship.deserialize(x));
    sim.players = s.players.map((p) => ({ ...p }));
    sim.savedAccounts = s.accounts ?? [];
    sim.nextPlayerId = Math.max(s.nextPlayerId ?? 1, ...sim.players.map((p) => p.id + 1));
    sim.items.restore(s.items ?? []);
    sim.blockStates.restoreWorld(s.blockStates);
    for (const k of s.placed ?? []) sim.world.placed.add(k);
    for (const [id, snap] of s.inventories ?? []) {
      const inv = Inventory.from(snap, sim.items);
      inv.clock = sim.clock;
      sim.inventories.set(id, inv);
    }
    for (const d of s.drops ?? []) sim.drops.push({ ...d, vx: 0, vy: 0, vz: 0, ship: 0 });
    sim.dropSystem.nextId = Math.max(1, ...sim.drops.map((d) => d.id + 1));
    sim.anchorSystem.restore(s.anchors);
    sim.entities.restore(s.entities, s.nextEntityId);
    sim.harbors.restore(s.harbors);
    sim.monsters.restore(s.monsters);
    sim.towns.restore(s.towns);
    sim.crew.restore(s.crewOrders);
    sim.traffic.restore(s.traffic);
    sim.progress.restore(s.progress);
    return sim;
  }
}

