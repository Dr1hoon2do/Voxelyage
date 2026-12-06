/**
 * Game — 클라이언트 본체. 시뮬레이션(Sim)을 고정 틱으로 돌리고, 렌더링·입력·HUD·세이브·메뉴를 엮는다.
 * 상태: menu → loading → ready → playing ⇄ paused
 */
import * as THREE from 'three';
import { useKind } from '../shared/world/blockmodels';
import { CONFIG } from '../shared/core/config';
import { SEA_LEVEL, TICK_DT } from '../shared/core/constants';
import type { CrewCommand } from '../shared/systems/crew';
import type { SimFx } from '../shared/systems/effects';
import { HOTBAR_SIZE, ITEMS, Item } from '../shared/gameplay/items';
import { baseOf } from '../shared/gameplay/batch';
import { initPhysics } from '../shared/physics';
import { emptyInput, inWater, type PlayerInput, type PlayerState } from '../shared/player';
import { DiagnosticRecorder } from '../shared/diagnostics';
import { Sim, type Target } from '../shared/sim';
import { LATEST_GEN_VERSION } from '../shared/world/generators';
import { BLOCK_BASE, Block } from '../shared/world/blocks';
import { BlockStateSystem } from '../shared/systems/blockStates';
import { AnchorViews } from './render/anchorView';
import { BalanceView } from './render/balanceView';
import { FishingView } from './render/fishingView';
import { EntityViews } from './render/entities/entityViews';
import { Atmosphere } from './render/atmosphere';
import { GotoMarker } from './render/gotoMarker';
import { TradePanel } from './ui/tradePanel';
import { PhysicsDebugView } from './render/physicsDebug';
import { ChunkManager } from './render/chunkManager';
import { LodTerrain } from './render/lodTerrain';
import { GameRenderer } from './render/renderer';
import { toolIconOpts } from './ui/itemIconUi';
import { DropsView, Particles, ViewModel } from './render/effects';
import { ExplosionEffects } from './render/explosionFx';
import { Hud } from './ui/hud';
import { HudPresenter } from './ui/hudPresenter';
import { GameHost } from '../shared/net/host';
import { GameGuest, JoinFailed, type JoinOptions, type RoomInfo } from '../shared/net/guest';
import { logins } from './storage/servers';
import { PlayerViews } from './render/playerViews';
import type { RoomRules } from '../shared/room';
import { CODE_LENGTH, JoinRoomFailed, joinRoom, normalizeCode, openRoom, type Room } from './net/room';
import { targetToRef, type ClientCommand } from '../shared/protocol';
import { InventoryScreen } from './ui/inventoryScreen';
import { enableDragScroll } from './ui/dragScroll';
import type { InvContext } from './ui/invContext';
import { stationId } from './ui/stationPanel';
import { Screens } from './ui/screens';
import { buildSettingsUi } from './ui/settingsScreen';
import { Controls, KeyboardMouseInput, TouchInput, type InputHost } from './input/input';
import { Settings, type SettingValue } from './settings/settings';
import { SaveStore, newWorldId, type WorldInfo } from './storage/save';
import { ShipViews } from './render/shipView';
import { SwingController } from './swing';
import { seedFromText } from './util';

export { seedFromText };

type State = 'menu' | 'loading' | 'ready' | 'playing' | 'paused' | 'inv' | 'dead';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

const JOIN_ERROR: Record<string, string> = {
  version: '방장과 게임 버전이 다르다. 페이지를 새로 고침하세요',
  nick: '닉네임은 1~16자의 글자, 숫자, 밑줄만 된다',
  full: '방이 가득 찼다',
  online: '이미 접속 중인 닉네임이다',
  password: '비밀번호가 맞지 않다',
  protocol: '접속하지 못했다',
  closed: '연결이 끊겼다',
};

export class Game implements InputHost {
  readonly canvas = $('c') as HTMLCanvasElement;
  readonly controls = new Controls();
  readonly settings = new Settings();
  touchMode = false;
  state: State = 'menu';

  private readonly gl: GameRenderer;
  private readonly hud: Hud;
  private readonly presenter: HudPresenter;
  private readonly screens = new Screens();
  private readonly kb: KeyboardMouseInput;
  private readonly touch: TouchInput;
  private readonly store = new SaveStore();
  private readonly invScreen: InventoryScreen;
  private readonly viewModel: ViewModel;
  private readonly fx: Particles;
  private readonly explosions: ExplosionEffects;
  /** 폭발로 화면이 흔들리는 세기 (빠르게 줄어든다) */
  private shake = 0;
  private readonly dropsView: DropsView;
  private readonly swing: SwingController;

  sim: Sim | null = null;
  player: PlayerState | null = null;
  private chunks: ChunkManager | null = null;
  private lod: LodTerrain | null = null;
  /** 정밀 청크가 그려지는 수평 청크 반경 */
  private detailRadius = 8;
  private ships: ShipViews | null = null;
  private anchorViews: AnchorViews | null = null;
  private physView: PhysicsDebugView | null = null;
  private balanceView: BalanceView | null = null;
  private fishingView: FishingView | null = null;
  private entityViews: EntityViews | null = null;
  private playerViews: PlayerViews | null = null;
  /** 멀티플레이: 방장(내 세계에 친구를 받는다) 또는 접속자(남의 세계에 들어간다) */
  private host: GameHost | null = null;
  private guest: GameGuest | null = null;
    /** 방장이 열어 둔 방 (친구가 5글자 코드로 붙는다) */
  private room: Room | null = null;
  private atmosphere: Atmosphere | null = null;
  private gotoMarker: GotoMarker | null = null;
  /** 시작 안내문의 원래(배 위에서 시작) 문구 */
  private shipIntro: string | null = null;
  private anomalySeen = 0;

  private acc = 0;
  private last = performance.now();
  private target: Target | null = null;
  private drinkAcc = 0;
  /** 접속자 카메라의 부드러운 위치 */
  /** 지금 하는 세계의 저장 칸 (접속자는 없다) */
  private worldId: string | null = null;
  private worlds: WorldInfo[] = [];
  private readonly dir = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private aimNdc: { x: number; y: number } | null = null;
  private aimUntil = 0;

  constructor() {
    this.touchMode = TouchInput.isTouchDevice();
    this.gl = new GameRenderer(this.canvas, this.touchMode);
    this.hud = new Hud((slot) => this.pressSlot(slot), (id) => this.pickDrop(id), (k) => this.crewCommand(k));
    this.hud.crewWheel.onClose = () => {
      if (this.state === 'playing' && !this.touchMode) this.kb.lock(); // 도넛을 닫으면 마우스 시점으로 돌아간다
    };
    this.presenter = new HudPresenter(this.hud);
    this.invScreen = new InventoryScreen(() => this.closeInventory());
    this.viewModel = new ViewModel(this.gl.camera);
    this.fx = new Particles(this.gl.scene);
    this.explosions = new ExplosionEffects(this.gl.scene);
    this.dropsView = new DropsView(this.gl.scene, this.gl.camera);
    this.swing = new SwingController(this.controls, this.fx);
    this.kb = new KeyboardMouseInput(this);
    this.touch = new TouchInput(this);
    if (this.touchMode) document.body.classList.add('touch');
    // 터치 기기가 아니어도 첫 터치가 오면 터치 조작으로 전환
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch' && !this.touchMode && this.state === 'playing') {
          this.touch.enable();
        }
      },
      true,
    );
    this.initSettings();
    this.wireMenu();
    $('btnInv').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.toggleInventory();
    });
    $('btnPause').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.state === 'playing') this.pause();
    });
    $('btnRespawn').addEventListener('click', () => this.respawn());
    $('btnCrew').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.toggleCrewWheel();
    });
    this.wireChat();
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyI' && !e.repeat && (e.target as HTMLElement | null)?.tagName !== 'INPUT') this.toggleInventory();
    });
    setInterval(() => {
      if (this.state === 'playing') void this.flush();
    }, CONFIG.save.autosaveSec * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.state === 'playing') this.pause();
        else void this.flush();
      }
    });
    addEventListener('beforeunload', () => void this.flush());
    this.gl.renderer.setAnimationLoop((t) => this.frame(t));
    void this.boot();
  }

  /** 시점 감도 배율 (마우스·터치 공통) */
  get lookScale(): number {
    return this.settings.get<number>('lookScale');
  }

  /* ---------------- 설정 ---------------- */
  private initSettings(): void {
    enableDragScroll($('setBody'), 'y');
    enableDragScroll($('screen'), 'y'); // 불러오기, 거래, 설명 같은 긴 카드 화면도 마우스로 끌어 넘긴다
    buildSettingsUi($('setBody'), this.settings, this.touchMode);
    for (const key of ['autoSwing', 'renderScale', 'showCoords', 'joystickMode']) this.applySetting(key, this.settings.get(key));
    this.settings.onChange((k, v) => this.applySetting(k, v));
  }

  private syncScheme(): void {
    document.body.classList.toggle('scheme-touch', this.touchScheme === 'touch');
  }

  /** 설정 값이 정해지거나 바뀌었을 때 그 값을 쓰는 곳에 반영한다 */
  private applySetting(key: string, value: SettingValue): void {
    switch (key) {
      case 'controlScheme':
        this.syncScheme();
        break;
      case 'autoSwing':
        this.swing.auto = !!value;
        break;
      case 'joystickMode':
        this.touch.setStickMode(value === 'follow' ? 'follow' : 'fixed');
        break;
      case 'renderScale':
        this.gl.setRenderScale(Number(value));
        break;
      case 'showCoords':
        this.hud.setCoordsVisible(!!value);
        break;
      case 'physicsView':
        this.physView?.setEnabled(!!value);
        break;
      case 'balanceView':
        this.balanceView?.setEnabled(!!value);
        break;
      case 'diagnostics':
        if (this.sim) this.sim.recorder = value ? this.newRecorder() : null;
        break;
      case 'viewDistance':
        this.applyViewDistance();
        break;
    }
  }

  /** 보이는 거리 설정(청크)을 먼 지형·안개·카메라에 반영한다 */
  private applyViewDistance(): void {
    const far = Math.max(this.detailRadius, Number(this.settings.get<string>('viewDistance')) || 32);
    this.lod?.setFarChunks(far);
    this.gl.setViewDistance(this.detailRadius * 16, far * 16);
  }

  private newRecorder(): DiagnosticRecorder {
    const r = new DiagnosticRecorder();
    r.meta = this.diagMeta();
    return r;
  }

  /* ---------------- InputHost ---------------- */
  get isPlaying(): boolean {
    return this.state === 'playing';
  }
  get touchScheme(): 'cross' | 'touch' {
    return this.touchMode && this.settings.get<string>('controlScheme') === 'touch' ? 'touch' : 'cross';
  }
  /** 터치 방식의 조준: 화면 좌표(-1~1)를 가리키는 시선을 쓴다. 가리킨 것이 생명체인지 알려 준다 */
  aimAt(nx: number, ny: number): { foe: boolean; ranged: boolean } {
    const sim = this.sim, p = this.player;
    this.aimNdc = { x: nx, y: ny };
    this.aimUntil = Infinity;
    if (!sim || !p) return { foe: false, ranged: false };
    this.rayDir();
    this.target = sim.pick(this.eye.x, this.eye.y, this.eye.z, this.dir.x, this.dir.y, this.dir.z, CONFIG.player.reach);
    const pvpFoe = sim.room.pvp && sim.combat.meleeTarget(this.eye.x, this.eye.y, this.eye.z, this.dir.x, this.dir.y, this.dir.z, sim.combat.reachOf(p), p.id)?.kind === 'player';
    return { foe: this.target?.kind === 'entity' || !!pvpFoe, ranged: sim.combat.weaponOf(p)?.def.kind === 'ranged' };
  }
  releaseAim(): void {
    this.aimUntil = performance.now() + 400; // 손을 뗀 뒤에 나가는 휘두름이 같은 방향을 향하게
  }
  /** 조준 방향 (this.dir): 터치 방식에서 누르고 있는 동안은 누른 곳, 아니면 화면 가운데 */
  private rayDir(): THREE.Vector3 {
    this.gl.lookDirection(this.dir);
    const a = this.aimNdc;
    if (a && this.touchScheme === 'touch' && performance.now() < this.aimUntil) {
      this.dir.set(a.x, a.y, 0.5).unproject(this.gl.camera).sub(this.gl.camera.position).normalize();
    } else this.aimNdc = null;
    return this.dir;
  }
  setTouchMode(on: boolean): void {
    this.touchMode = on;
    document.body.classList.toggle('touch', on);
    this.syncScheme();
    buildSettingsUi($('setBody'), this.settings, on);
  }
  turn(dYaw: number, dPitch: number): void {
    const p = this.player;
    if (!p) return;
    const L = CONFIG.player.pitchLimit;
    p.yaw += dYaw;
    p.pitch = Math.max(-L, Math.min(L, p.pitch + dPitch));
  }
  /** 액션바 칸(0~7)을 눌렀다: 그 칸의 아이템을 오른손에 든다. 왼손 칸('off')을 누르면 왼손과 오른손을 번갈아 쓴다 */
  pressSlot(slot: number | 'off'): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'playing') return;
    if (slot === 'off') this.toggleHand();
    else sim.apply(p, { type: 'select', index: slot });
    this.presenter.invalidateHotbar();
  }
  /** 숫자 키 1~8 */
  selectSlot(i: number): void {
    if (i >= 0 && i < HOTBAR_SIZE) this.pressSlot(i);
  }
  /** 마우스 휠: 액션바 칸을 차례로 고른다 */
  cycleSlot(d: number): void {
    if (!this.sim || !this.player) return;
    const inv = this.sim.inventoryOf(this.player);
    this.pressSlot((inv.sel + d + HOTBAR_SIZE) % HOTBAR_SIZE);
  }
  /** 왼손과 오른손 중 쓰는 손을 바꾼다 */
  toggleHand(): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'playing') return;
    sim.apply(p, { type: 'hand', hand: sim.inventoryOf(p).active === 'right' ? 'left' : 'right' });
    this.presenter.invalidateHotbar();
  }
  /** 가까운 바닥 아이템 목록에서 하나를 눌러 줍는다 */
  pickDrop(id: number): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'playing') return;
    if (this.guest) {
      void this.guest.command({ type: 'pickup', drop: id });
      return;
    }
    const r = sim.apply(p, { type: 'pickup', drop: id });
    if (!r.ok && r.text) this.hud.toast(r.text, 'warn');
    this.presenter.invalidateHotbar();
  }
  /** 명령 하나를 실행하고 결과를 알린다: 접속자는 호스트에 보내고, 방장은 바로 실행한다 */
  private act(cmd: ClientCommand, local: () => { ok: boolean; text?: string }): void {
    const show = (r: { ok: boolean; text?: string }) => {
      if (r.text) this.hud.toast(r.text, r.ok ? 'good' : 'warn');
      this.presenter.invalidateHotbar();
    };
    if (this.guest) void this.guest.command(cmd).then(show);
    else show(local());
  }
  toast(text: string, kind = ''): void {
    this.hud.toast(text, kind);
  }
  dismount(): void {
    this.controls.dismount = true;
  }

  /** 접속자의 놓기·사용: 호스트가 정하고 결과가 돌아오면 화면 반응을 낸다 */
  private async placeGuest(): Promise<void> {
    const g = this.guest, sim = this.sim, p = this.player, t = this.target;
    if (!g || !sim || !p) return;
    const inv = sim.inventoryOf(p);
    const dir: [number, number, number] = [this.dir.x, this.dir.y, this.dir.z];
    const key = inv.heldKey();
    if (key && ITEMS[baseOf(key)]?.tool === 'rod') {
      void g.command({ type: 'rod', dir });
      return;
    }
    const onHandle = !!t && useKind(t.id) === 'cart';
    if (t && (!this.controls.sneak || (!!p.cart && onHandle))) {
      const r = await g.command({ type: 'use', target: targetToRef(t) });
      if (r.type) {
        this.handleUse({ type: r.type, text: r.text, ok: r.ok, data: r.data }, t);
        return;
      }
    }
    if (inv.held && ITEMS[inv.held].food) {
      this.eat();
      return;
    }
    const drinkSpot = !key && !!sim.thirst.waterAhead(p, ...dir);
    if (drinkSpot || (key && ITEMS[baseOf(key)]?.fluidCap)) {
      this.eat();
      if (this.drinking) setTimeout(() => this.stopDrinking(), 1500);
      return;
    }
    if (inv.held === Item.TreasureMap) {
      this.act({ type: 'readMap' }, () => ({ ok: false }));
      return;
    }
    if (!t) return;
    const undo = this.previewPlace(t);
    const r = await g.command({ type: 'place', target: targetToRef(t) });
    if (!r.ok) {
      undo?.(); // 호스트가 거절했으면 미리 놓은 블록을 되돌린다
      if (r.text) this.hud.toast(r.text, 'warn');
    }
  }

  /** 접속자: 호스트의 답을 기다리지 않고 블록을 먼저 놓아 보인다. 되돌리는 함수를 돌려준다 (놓을 수 없는 경우는 null) */
  private previewPlace(t: Target): (() => void) | null {
    const sim = this.sim, p = this.player;
    if (!sim || !p || t.kind !== 'world') return null;
    const inv = sim.inventoryOf(p);
    const d = inv.held ? ITEMS[inv.held] : undefined;
    if (!d || d.kind !== 'material' || d.block === undefined) return null;
    if (!sim.creative && !inv.has(d.id, d.perBlock!)) return null;
    const base = BLOCK_BASE[d.block];
    if (base === Block.CartWheel || base === Block.CartHandle) return null; // 구조물로 조립되는 블록은 호스트가 정한다
    const cells: [number, number, number][] = [[t.x, t.y, t.z], [t.x + t.nx, t.y + t.ny, t.z + t.nz]];
    const before = cells.map(([x, y, z]) => sim.world.getBlock(x, y, z));
    if (!sim.building.placeAt(t, d.block, p)) return null;
    return () => cells.forEach(([x, y, z], i) => sim.world.setBlock(x, y, z, before[i]));
  }

  /** 사용(상호작용) 결과에 맞는 화면 반응: 조타륜, 거래, 상자 열기, 안내 */
  private handleUse(use: { type?: string; text?: string; ok: boolean; data?: number }, t: Target | null): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p) return;
    if (use.type === 'dismount') this.controls.dismount = true;
    else if (use.type === 'trade') this.openTrade(use.data!);
    else if (use.type === 'talk') this.hud.toast(use.text ?? '', 'chat');
    else if (use.type === 'container') this.openInventory(stationId(sim.blockStates.groupOf(BlockStateSystem.place(t!))[0]));
    else {
      this.hud.toast(use.text ?? '', use.ok ? 'good' : 'warn');
    }
  }

  /** 조준한 곳에 블록을 놓는다. 조타륜·돛이면 잡거나(배 위) 배로 조립(땅 위) */
  place(): void {
    const sim = this.sim, p = this.player, t = this.target;
    if (!sim || !p || this.state !== 'playing') return;
    if (this.guest) return void this.placeGuest();
    // 낚싯대를 들고 있으면 던지기·건지기
    if (sim.useRod(p, this.dir.x, this.dir.y, this.dir.z)) return;
    // 등록된 상호작용(조타륜 등)이 먼저 반응한다. 없으면 (음식을 들었으면 먹기) 블록 놓기
    // 웅크리고 있으면 상호작용 대신 블록 놓기 (상자·화덕 같은 것 옆에 붙여 짓기). 손잡이를 잡고 손잡이를 다시 가리킬 때만 예외로 쓴다(놓기)
    const onHandle = !!t && useKind(t.id) === 'cart'; // 수레 손잡이를 가리키고 있나
    const use = t && (!this.controls.sneak || (!!p.cart && onHandle)) ? sim.use(p, t) : null;
    if (use) {
      this.handleUse(use, t);
      return;
    }
    const inv = sim.inventoryOf(p);
    if (inv.held && ITEMS[inv.held].food) {
      this.eat();
      return;
    }
    const drinkSpot = !inv.heldKey() && !!sim.thirst.waterAhead(p, this.dir.x, this.dir.y, this.dir.z); // 맨손으로 물을 보고 있으면 떠 마신다
    if (drinkSpot || (inv.heldKey() && ITEMS[baseOf(inv.heldKey())]?.fluidCap)) {
      this.eat();
      if (this.drinking) setTimeout(() => this.stopDrinking(), 1500); // 터치: 한 번 누르면 잠깐 마신다
      return;
    }
    if (inv.held === Item.TreasureMap) {
      const r = sim.readTreasureMap(p);
      this.hud.toast(r.text, r.ok ? 'good' : 'warn');
      this.presenter.invalidateHotbar();
      return;
    }
    if (!t) return;
    const r = sim.placeHeld(p, t);
    if (r === 'ok' && sim.building.assembledNote) {
      this.hud.toast(sim.building.assembledNote, 'good'); // 바퀴나 손잡이를 이어 붙여 저절로 구조물이 됐다
      sim.building.assembledNote = '';
    }
    if (r === 'cartlimit') this.hud.toast('수레 상자는 가로 3 x 세로 3 x 높이 1 까지만 이어 붙일 수 있다', 'warn');
    else if (r === 'unsupported') this.hud.toast('지탱할 곳이 없다. 땅에 닿게 이어 짓거나 배 위에 지으세요', 'warn');
    else if (r === 'short') {
      const d = ITEMS[inv.held];
      this.hud.toast(`재료가 부족하다 (${d.name} ${d.perBlock}개 필요, 지금 ${inv.count(d.id)}개)`, 'warn');
    }
  }

  /* ---------------- 가방 ---------------- */
  toggleInventory(): void {
    if (this.state === 'playing') this.openInventory();
    else if (this.state === 'inv') this.closeInventory();
  }
  private invContext(): InvContext | null {
    const sim = this.sim, p = this.player;
    if (!sim || !p) return null;
    return {
      sim,
      player: p,
      cmd: (c) => {
        if (this.guest) {
          void this.guest.command(c); // 결과는 호스트가 정하고, 바뀐 가방은 곧 상태로 돌아온다
          return { ok: true };
        }
        const r = sim.apply(p, c);
        this.presenter.invalidateHotbar();
        return r;
      },
      dropDir: () => [-Math.sin(p.yaw), -Math.cos(p.yaw)],
      toast: (text, kind) => this.hud.toast(text, kind),
    };
  }
  /** 가방 화면을 연다. 게임은 계속 흐르고, 움직이지 않고 서 있는다. 작업대를 조작하면 그 분류가 바로 열린다 */
  private openInventory(station?: string): void {
    const ctx = this.invContext();
    if (!ctx) return;
    this.state = 'inv';
    this.swing.cancel();
    this.releaseControls();
    this.screens.show('scrInv');
    this.invScreen.show(ctx, station);
  }
  /* ---------------- 사망 ---------------- */
  private enterDead(sim: Sim, p: PlayerState): void {
    this.state = 'dead';
    this.swing.cancel();
    this.releaseControls();
    $('deadCause').textContent = p.hurtCause ? `${p.hurtCause}(으)로 쓰러졌다. 가까운 항구에서 다시 일어난다.` : '다시 일어날 수 있다.';
    this.screens.show('scrDead');
    void sim;
  }
  private respawn(): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'dead') return;
    if (this.guest) void this.guest.command({ type: 'respawn' });
    else sim.respawn(p);
    if (!this.touchMode) this.kb.lock();
    this.state = 'playing';
    this.last = performance.now();
    this.screens.show(null);
    this.presenter.invalidateHotbar();
  }

  /* ---------------- 거래 ---------------- */
  /** 상인과의 거래: 인벤토리 화면의 왼쪽이 상인 화면(의뢰, 선원 고용, 구매, 판매)이 된다 */
  private openTrade(npcId: number): void {
    const ctx = this.invContext();
    if (!ctx || !this.sim || !this.player) return;
    this.state = 'inv';
    this.swing.cancel();
    this.releaseControls();
    this.screens.show('scrInv');
    const panel: TradePanel = new TradePanel(npcId, { act: (cmd) => this.tradeAct(cmd, panel) });
    this.invScreen.show(ctx, undefined, panel);
  }
  private tradeAct(cmd: ClientCommand, panel: TradePanel): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p) return;
    const done = (r: { ok: boolean; text?: string }) => {
      panel.setNote(r.text ?? '');
      if (!r.ok && r.text) this.hud.toast(r.text, 'warn');
      this.invScreen.render();
    };
    if (this.guest) void this.guest.command(cmd).then((r) => setTimeout(() => done(r), 150)); // 바뀐 가방과 재고가 상태로 돌아올 시간을 준다
    else {
      const r = sim.apply(p, cmd);
      this.presenter.invalidateHotbar();
      done(r);
    }
  }

  private closeInventory(): void {
    if (this.state !== 'inv') return;
    this.invScreen.hide();
    if (!this.touchMode) this.kb.lock();
    this.state = 'playing';
    this.last = performance.now();
    this.screens.show(null);
  }

  /* ---------------- 채팅 ---------------- */
  private showChat(from: string, text: string): void {
    this.hud.toast(`${from}: ${text}`, 'chat');
  }

  private openChat(): void {
    if (this.state !== 'playing') return;
    const box = $('chatBox') as HTMLInputElement;
    this.releaseControls();
    box.hidden = false;
    box.value = '';
    box.focus();
  }

  private closeChat(): void {
    const box = $('chatBox') as HTMLInputElement;
    box.hidden = true;
    box.blur();
  }

  private sendChat(): void {
    const text = ($('chatBox') as HTMLInputElement).value.trim();
    this.closeChat();
    if (!text) return;
    if (this.guest) this.guest.say(text);
    else if (this.host) this.host.say(null, text);
    else this.showChat(this.nickname(), text);
  }

  private wireChat(): void {
    const box = $('chatBox') as HTMLInputElement;
    $('btnChat').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (box.hidden) this.openChat();
      else this.closeChat();
    });
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.sendChat();
      else if (e.key === 'Escape') this.closeChat();
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && !e.repeat && box.hidden && (e.target as HTMLElement | null)?.tagName !== 'INPUT') this.openChat();
    });
  }

  /** 눌린 키·스틱을 놓고 포인터 잠금을 푼다 (메뉴·가방을 열 때) */
  private releaseControls(): void {
    this.controls.clearKeys();
    this.controls.resetTouch();
    this.controls.sprintToggle = false;
    this.controls.sneakToggle = false;
    $('bSprint').classList.remove('on');
    this.touch.releaseAll();
    this.hud.crewWheel.close();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /* ---------------- 메뉴 ---------------- */
  private wireMenu(): void {
    const on = (id: string, f: () => void) => $(id).addEventListener('click', f);
    on('btnPlay', () => this.showWorlds());
    on('btnWorldsBack', () => this.screens.show('scrTitle'));
    on('btnWorldNew', () => this.openNew());
    on('btnHow', () => this.screens.show('scrHow'));
    on('btnHowBack', () => this.screens.show('scrTitle'));
    on('btnNewBack', () => this.screens.show('scrWorlds'));
    on('btnNewGo', () => void this.newGame(($('inName') as HTMLInputElement).value.trim(), seedFromText(($('inSeed') as HTMLInputElement).value), this.newMode === 'creative', { maxPlayers: this.newMax, pvp: this.newPvp }));
    const pick = (row: string, key: string, set: (v: number) => void) =>
      $(row).addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest(`[data-${key}]`) as HTMLElement | null;
        if (!b) return;
        set(Number(b.dataset[key]));
        for (const c of $(row).querySelectorAll('.chip')) c.classList.toggle('on', c === b);
      });
    pick('pvpRow', 'pvp', (v) => (this.newPvp = v === 1));
    pick('maxRow', 'max', (v) => (this.newMax = v));
    $('modeRow').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-mode]') as HTMLElement | null;
      if (!b) return;
      this.newMode = b.dataset.mode as 'survival' | 'creative';
      for (const c of $('modeRow').querySelectorAll('.chip')) c.classList.toggle('on', c === b);
      $('modeNote').textContent = this.newMode === 'creative' ? '다치지 않고 날아다니며, 모든 아이템을 받아 마음껏 짓는다. 블록은 한 번에 캐지고 놓아도 줄지 않는다.' : '허기, 갈증, 체력, 무게 제한이 있고 재료를 모아 만든다.';
    });
    on('btnStart', () => this.start());
    on('btnResume', () => this.resume());
    on('btnSaveQuit', () => void this.saveQuit());
    on('btnSettings', () => this.screens.openSettings());
    on('btnSettingsPause', () => this.screens.openSettings());
    on('btnSettingsBack', () => this.screens.closeSettings());
    on('btnDiag', () => this.showDiagnostics());
    on('btnDiagClose', () => this.screens.show('scrPause'));
    this.wireNet(on);
  }

  /* ---------------- 멀티플레이 화면 ---------------- */
  /** 친구 방 접속 칸을 처음 상태로 되돌린다 (wireNet 이 채운다) */
  private resetJoin: () => void = () => undefined;

  private nickname(): string {
    try {
      return localStorage.getItem('vox.nick') || '방장';
    } catch {
      return '방장';
    }
  }

  private wireNet(on: (id: string, f: () => void) => void): void {
    const val = (id: string) => ($(id) as HTMLInputElement).value;
    const set = (id: string, v: string) => (($(id) as HTMLInputElement).value = v);
    const msg = (t: string) => ($('joinMsg').textContent = t);
    const hostMsg = (t: string) => ($('netMsg').textContent = t);
    this.resetJoin = () => {
      msg('');
      $('btnNetEnter').hidden = true;
      set('netNick', this.nickname() === '방장' ? '' : this.nickname());
    };
    on('btnHostMenu', () => {
      $('netTitle').textContent = '친구 초대';
      hostMsg('');
      this.screens.show('scrNet');
      void this.ensureRoom(hostMsg);
      this.refreshOnline();
      this.refreshPvp();
    });
    for (const b of document.querySelectorAll<HTMLElement>('#netPvp .chip'))
      b.addEventListener('click', () => {
        this.host?.setPvp(b.dataset.pvp === '1');
        this.refreshPvp();
      });
    on('btnNetBack', () => this.screens.show('scrPause'));
    on('btnNetCopyCode', () => void navigator.clipboard?.writeText($('netCode').textContent ?? '').then(() => hostMsg('복사했다'), () => hostMsg('복사하지 못했다')));

    // 접속자: 방 코드로 붙어 방 소개를 보고 입장한다 (이 서버에 저장된 계정이 있으면 그걸로)
    let room: { info: RoomInfo; join(o: JoinOptions): Promise<GameGuest> } | null = null;
    const enter = async (opts: { nick: string; password?: string; verifier?: string }, fromSaved: boolean) => {
      if (!room) return;
      const r = room;
      msg(`${r.info.name || '친구의 세계'}에 접속하는 중…`);
      try {
        const guest = await r.join({ ...opts, build: __BUILD__ });
        logins.save({ world: r.info.world, name: r.info.name, nick: opts.nick, verifier: guest.verifier });
        guest.onClose = () => {
          if (this.guest !== guest) return;
          this.hud.toast('방장과 연결이 끊겼다', 'bad');
          void this.saveQuit();
        };
        room = null;
        this.state = 'menu';
        this.begin(guest.sim, guest.me, guest);
      } catch (e) {
        const reason = e instanceof JoinFailed ? e.reason : 'protocol';
        // 저장된 비밀번호가 안 맞으면 기록을 지우고 직접 입력하게 한다 (연결은 끊겼으므로 다시 접속을 누른다)
        msg(fromSaved && reason === 'password' ? '저장된 비밀번호가 맞지 않다. 닉네임과 비밀번호를 입력하고 다시 접속하세요' : e instanceof JoinFailed ? JOIN_ERROR[e.reason] : '연결하지 못했다');
        if (fromSaved && reason === 'password') logins.remove(r.info.world, opts.nick);
        $('btnNetEnter').hidden = true;
        room = null;
      }
    };
    on('btnNetJoin', () => {
      const code = normalizeCode(val('netRoom'));
      if (code.length !== CODE_LENGTH) return msg(`방 코드는 ${CODE_LENGTH}글자다`);
      const nick = val('netNick').trim(), pass = val('netPass');
      msg('방을 찾는 중…');
      $('btnNetEnter').hidden = true;
      void joinRoom(code).then(
        async (link) => {
          try {
            room = await GameGuest.open(link);
          } catch {
            msg('연결하지 못했다');
            return;
          }
          const saved = logins.find(room.info.world);
          if (nick && pass) void enter({ nick, password: pass }, false);
          else if (saved && !nick) {
            set('netNick', saved.nick);
            void enter({ nick: saved.nick, verifier: saved.verifier }, true);
          } else {
            msg(`${room.info.name || '친구의 세계'}: 처음 접속하는 서버다. 닉네임과 비밀번호를 입력하고 입장을 누르세요`);
            $('btnNetEnter').hidden = false;
          }
        },
        (e) => msg(e instanceof JoinRoomFailed && e.reason === 'notfound' ? '그 코드의 방이 없다' : '방 서버에 연결하지 못했다'),
      );
    });
    on('btnNetEnter', () => {
      const nick = val('netNick').trim(), pass = val('netPass');
      if (!nick || !pass) return msg('닉네임과 비밀번호를 입력하세요');
      $('btnNetEnter').hidden = true;
      void enter({ nick, password: pass }, false);
    });
    setInterval(() => this.refreshOnline(), 1000);
  }

  /** 방장: 방이 아직 없으면 열고 코드를 보여 준다. 방은 이 세계를 하는 동안 열려 있다 */
  private async ensureRoom(msg: (t: string) => void): Promise<void> {
    if (!this.host) return;
    if (this.room) {
      $('netCode').textContent = this.room.code;
      return;
    }
    $('netCode').textContent = '';
    msg('방을 여는 중…');
    try {
      const room = await openRoom((link) => this.host?.accept(link));
      if (!this.host) {
        room.close();
        return;
      }
      this.room = room;
      $('netCode').textContent = room.code;
      msg('친구에게 이 코드를 알려 주세요');
    } catch {
      msg('방 서버에 연결하지 못했다. 잠시 뒤에 다시 열어 보세요');
    }
  }

  private refreshPvp(): void {
    const on = !!this.sim?.room.pvp;
    for (const b of document.querySelectorAll<HTMLElement>('#netPvp .chip')) b.classList.toggle('on', (b.dataset.pvp === '1') === on);
  }

  private refreshOnline(): void {
    const el = $('netOnline');
    if (!this.host || $('scrNet').hidden) return;
    const names = Object.values(this.host.names());
    el.textContent = names.length ? `접속 중: ${names.join(', ')}` : '';
  }

  private async boot(): Promise<void> {
    await initPhysics(); // 물리 엔진(WASM) 준비
    this.worlds = await this.store.list();
    this.screens.show('scrTitle');
  }

  /** 새 세계 화면: 이름은 "세계 N" 이 미리 들어 있다 */
  private openNew(): void {
    ($('inName') as HTMLInputElement).value = `세계 ${this.worlds.length + 1}`;
    this.screens.show('scrNew');
  }

  /* ---------------- 세계 목록 ---------------- */
  private showWorlds(): void {
    this.resetJoin();
    this.renderWorlds();
    this.screens.show('scrWorlds');
  }

  private renderWorlds(): void {
    const box = $('worldList');
    box.textContent = '';
    for (const w of this.worlds) {
      const row = document.createElement('div');
      row.className = 'wrow';
      const main = document.createElement('div');
      main.className = 'wmain';
      const d = new Date(w.savedAt);
      main.innerHTML = '<b></b><small></small>';
      (main.firstChild as HTMLElement).textContent = w.name;
      (main.lastChild as HTMLElement).textContent = `${w.creative ? '크리에이티브' : '서바이벌'}${w.pvp ? ' · PvP' : ''} · ${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      main.addEventListener('click', () => void this.continueGame(w.id));
      const ren = document.createElement('button');
      ren.className = 'mini';
      ren.type = 'button';
      ren.textContent = '이름';
      ren.addEventListener('click', () => {
        const name = (prompt('세계 이름', w.name) ?? '').trim();
        if (!name) return;
        void this.store.rename(w.id, name).then(async () => {
          this.worlds = await this.store.list();
          this.renderWorlds();
        });
      });
      const del = document.createElement('button');
      del.className = 'mini warn';
      del.type = 'button';
      del.textContent = '삭제';
      let armed = 0;
      del.addEventListener('click', () => {
        // 두 번 눌러야 지워진다 (3초 안에)
        if (Date.now() - armed > 3000) {
          armed = Date.now();
          del.textContent = '정말?';
          setTimeout(() => (del.textContent = '삭제'), 3000);
          return;
        }
        void this.store.remove(w.id).then(async () => {
          this.worlds = await this.store.list();
          this.renderWorlds();
        });
      });
      row.append(main, ren, del);
      box.append(row);
    }
  }

  /** 새 세계 화면에서 고른 모드 */
  private newMode: 'survival' | 'creative' = 'survival';
  /** 새 세계 화면에서 고른 방 설정 */
  private newPvp = false;
  private newMax = 4;

  private async newGame(name: string, seed: number, creative = false, room?: RoomRules): Promise<void> {
    const sim = new Sim(seed, { genVersion: LATEST_GEN_VERSION, creative, room });
    const id = newWorldId();
    await this.store.create({ id, name: name || `세계 ${this.worlds.length + 1}`, seed, creative, pvp: !!sim.room.pvp, maxPlayers: sim.room.maxPlayers });
    this.worlds = await this.store.list(); // 서버 이름을 접속자에게 알리려면 목록에 있어야 한다
    const player = sim.startNewGame();
    this.worldId = id;
    this.begin(sim, player);
    await this.store.save(id, sim.snapshot(), [], []); // 만들자마자 한 번 저장해 목록에서 바로 이어 할 수 있게 한다
  }

  private async continueGame(id?: string): Promise<void> {
    if (!id) return;
    const saved = await this.store.load(id);
    if (!saved) {
      this.hud.toast('저장을 불러오지 못했습니다', 'bad');
      return;
    }
    let sim: Sim;
    try {
      sim = Sim.restore(saved.snapshot);
    } catch (e) {
      this.hud.toast(e instanceof Error ? e.message : '저장을 읽을 수 없습니다', 'bad');
      return;
    }
    sim.world.loadSaved(saved.chunks);
    sim.world.loadSavedDamage(saved.damage);
    const player = sim.players.find((p) => p.id === saved.snapshot.hostPlayer) ?? sim.players[0] ?? sim.startNewGame();
    this.worldId = id;
    this.begin(sim, player);
  }

  private begin(sim: Sim, player: PlayerState, guest?: GameGuest): void {
    this.teardown();
    this.guest = guest ?? null;
    if (guest) this.worldId = null;
    this.swing.remote = guest ? (c) => void guest.command(c) : null;
    if (guest) guest.onChat = (from, text) => this.showChat(from, text);
    if (guest) guest.onNotes = (notes) => { for (const n of notes) this.hud.toast(n.text, n.kind === 'bad' ? 'warn' : n.kind); };
    if (!guest) {
      this.host = new GameHost(sim, { build: __BUILD__, sendEvery: 2, rules: sim.room, accounts: sim.savedAccounts, worldId: this.worldId ?? '', worldName: this.worlds.find((w) => w.id === this.worldId)?.name ?? '' });
      this.host.adoptSaved(player.id); // 저장된 친구들은 접속하기 전까지 세계에서 빠져 있다
      this.host.bindLocal(this.nickname(), player.id);
      this.host.onChat = (from, text) => this.showChat(from, text);
    }
    document.body.classList.toggle('creative', sim.creative);
    this.sim = sim;
    this.player = player;
    player.mounted = 0;
    player.rope = 0;
    player.oar = 0;
    this.chunks = new ChunkManager(this.gl.scene, sim.world, this.gl.materials);
    if (!guest) this.chunks.setExtraCenters(() => sim.players.filter((q) => q.id !== player.id));
    this.ships = new ShipViews(this.gl.scene, this.gl.materials);
    this.anchorViews = new AnchorViews(this.gl.scene);
    this.physView = new PhysicsDebugView(this.gl.scene);
    this.physView.setEnabled(this.settings.get<boolean>('physicsView'));
    this.balanceView = new BalanceView(this.gl.scene);
    this.fishingView = new FishingView(this.gl.scene);
    this.entityViews = new EntityViews(this.gl.scene);
    this.playerViews = new PlayerViews(this.gl.scene);
    this.atmosphere = new Atmosphere(this.gl);
    this.gotoMarker = new GotoMarker(this.gl.scene);
    this.balanceView.setEnabled(this.settings.get<boolean>('balanceView'));
    sim.recorder = this.settings.get<boolean>('diagnostics') ? this.newRecorder() : null;
    this.anomalySeen = 0;
    const r = CONFIG.render;
    const h = this.touchMode ? r.viewRadius.touch : r.viewRadius.desktop;
    this.detailRadius = h;
    this.chunks.setViewDistance(h);
    this.lod = new LodTerrain(this.gl.scene, sim.gen, this.gl.materials.solid);
    this.applyViewDistance();
    this.state = 'loading';
    this.acc = 0;
    $('loadBox').hidden = false;
    $('startBox').hidden = true;
    this.screens.show('scrLoad');
  }

  private teardown(): void {
    this.physView?.dispose();
    this.balanceView?.dispose();
    this.fishingView?.dispose();
    this.fishingView = null;
    this.entityViews?.dispose();
    this.entityViews = null;
    this.playerViews?.dispose();
    this.playerViews = null;
    this.guest?.leave();
    this.guest = null;
    this.room?.close();
    this.room = null;
    this.host = null;
    this.atmosphere?.dispose();
    this.atmosphere = null;
    this.gotoMarker?.dispose();
    this.gotoMarker = null;
    this.physView = null;
    this.balanceView = null;
    this.chunks?.disposeAll();
    this.lod?.dispose();
    this.lod = null;
    this.ships?.disposeAll();
    this.anchorViews?.disposeAll();
    this.chunks = null;
    this.ships = null;
    this.anchorViews = null;
    this.sim = null;
    this.player = null;
    this.target = null;
    this.gl.hitBox.visible = false;
    this.controls.clearKeys();
    this.controls.resetTouch();
  }

  private start(): void {
    if (this.state !== 'ready') return;
    $('hud').hidden = false;
    if (TouchInput.isTouchDevice() || this.touchMode) {
      this.touch.enable();
      this.touch.requestImmersive();
    } else this.kb.lock();
    this.state = 'playing';
    this.last = performance.now();
    this.screens.show(null);
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.swing.cancel();
    this.releaseControls();
    this.screens.show('scrPause');
    void this.flush();
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    if (!this.touchMode) this.kb.lock();
    this.state = 'playing';
    this.last = performance.now();
    this.screens.show(null);
  }

  /** 진단 기록에 붙는 기기 정보 */
  private diagMeta(): Record<string, unknown> {
    return {
      ua: navigator.userAgent,
      touch: this.touchMode,
      screen: `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`,
      seed: this.sim?.seed,
    };
  }

  /** 이상 동작이 감지되면 알려 준다 (일시정지 메뉴에서 기록을 복사할 수 있다) */
  private checkAnomaly(sim: Sim): void {
    const rec = sim.recorder;
    if (!rec || rec.anomalies.length === this.anomalySeen) return;
    this.anomalySeen = rec.anomalies.length;
    const a = rec.anomalies[rec.anomalies.length - 1];
    this.hud.toast(`이상 동작 감지: ${a.detail} — 일시정지 메뉴에서 진단 복사`, 'bad');
  }

  /** 진단 기록 JSON 을 보여 주고 복사한다 (클립보드가 막힌 곳을 위해 선택 가능한 상자도 둔다) */
  private showDiagnostics(): void {
    const rec = this.sim?.recorder;
    if (!rec) {
      this.hud.toast('진단 기록이 꺼져 있다 (설정 → 개발)', 'warn');
      return;
    }
    rec.meta = this.diagMeta();
    const text = rec.export();
    const ta = $('diagText') as HTMLTextAreaElement;
    ta.value = text;
    $('diagInfo').textContent = `틱 ${rec.currentTick} · 이상 ${rec.anomalies.length}건 · ${(text.length / 1024).toFixed(0)} KB`;
    this.screens.show('scrDiag');
    ta.focus();
    ta.select();
    void navigator.clipboard?.writeText(text).then(
      () => this.hud.toast('진단 기록을 복사했습니다', 'good'),
      () => this.hud.toast('상자의 글을 길게 눌러 복사하세요'),
    );
  }

  private async saveQuit(): Promise<void> {
    await this.flush();
    this.teardown();
    this.state = 'menu';
    $('hud').hidden = true;
    await this.boot();
  }

  /** 현재 세계를 IndexedDB 에 저장 */
  async flush(): Promise<void> {
    const sim = this.sim;
    if (this.guest) return; // 접속자는 저장하지 않는다 (세계는 방장이 저장한다)
    if (!sim || (this.state !== 'playing' && this.state !== 'paused' && this.state !== 'inv' && this.state !== 'dead')) return;
    if (!this.worldId) return;
    await this.store.save(this.worldId, this.host ? this.host.saveSnapshot() : sim.snapshot(), sim.world.takeDirty(), sim.world.takeDamageDirty());
  }

  /* ---------------- 루프 ---------------- */
  private jumpWas = false;
  private jumpAt = -1e9;

  /** 점프를 빠르게 두 번 누르면 날기를 켜고 끈다 (켜는 것은 크리에이티브에서만) */
  private jumpDoubleTap(jump: boolean): boolean {
    const edge = jump && !this.jumpWas;
    this.jumpWas = jump;
    if (!edge) return false;
    const now = performance.now();
    const twice = now - this.jumpAt < 350;
    this.jumpAt = twice ? -1e9 : now;
    return twice && (!!this.player?.fly || !!this.sim?.creative);
  }

  private sampleInput(): PlayerInput {
    const c = this.controls;
    const i = emptyInput();
    if (this.state !== 'playing') return i; // 가방·상자·거래 창이 열려 있으면 제자리 (게임은 계속 흐른다)
    i.moveZ = c.forward;
    i.moveX = c.strafe;
    i.jump = c.jump;
    i.down = c.down;
    i.sneak = c.sneak;
    i.sprint = c.sprint && !i.sneak;
    i.toggleFly = c.flyToggle || this.jumpDoubleTap(c.jump);
    i.dismount = c.dismount;
    c.flyToggle = c.dismount = false;
    if (c.use) {
      c.use = false;
      if (!this.player?.mounted) this.collect();
    }
    return i;
  }

  private frame(now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const sim = this.sim, p = this.player;
    if (!sim || !p || !this.chunks || !this.ships) {
      this.gl.render();
      return;
    }
    const playing = this.state === 'playing';
    if (playing && p.dead) this.enterDead(sim, p);

    // 가방·상자·거래 창을 열어도 게임은 멈추지 않는다 (멈추는 것은 일시정지 메뉴뿐)
    // 친구가 접속해 있으면 일시정지 메뉴에서도 세계는 흐른다 (방장이 멈추면 모두가 멈춘다)
    const shared = this.state === 'paused' && (!!this.guest || (!!this.host && this.host.online().length > 0));
    if (playing || shared || this.state === 'dead' || this.state === 'inv') this.stepSim(sim, dt);
    if (this.touchMode) this.touch.setStickVisible(playing);
    if (playing && this.touchMode) {
      this.touch.poll();
      if (p.exhausted && this.controls.sprintToggle) {
        this.controls.sprintToggle = false; // 기력이 바닥나면 달리기가 꺼진다
        $('bSprint').classList.remove('on');
      }
    }
    const alpha = playing ? this.acc / TICK_DT : 1;
    this.physView?.update(sim);
    this.balanceView?.update(sim);
    this.checkAnomaly(sim);

    // 카메라 (보간)
    let ex: number, ey: number, ez: number;
    if (this.guest) {
      // 접속자: 복제 세계는 틱을 돌리지 않으므로, 받은 상태를 시간에 맞춰 보간한 모습으로 그린다
      this.guest.present(performance.now());
      const a = this.guest.predicting && playing ? alpha : 1; // 내 이동을 직접 계산하는 중이면 호스트처럼 틱 사이를 보간한다
      ex = p.px + (p.x - p.px) * a;
      ey = p.py + (p.y - p.py) * a + CONFIG.player.eye;
      ez = p.pz + (p.z - p.pz) * a;
    } else {
      ex = p.px + (p.x - p.px) * alpha;
      ey = p.py + (p.y - p.py) * alpha + CONFIG.player.eye;
      ez = p.pz + (p.z - p.pz) * alpha;
    }
    this.shake *= Math.exp(-dt * 5);
    const sh = this.shake > 0.003 ? this.shake : 0;
    this.gl.placeCamera(ex, ey, ez, p.yaw + (Math.random() - 0.5) * sh, p.pitch + this.swing.kick + (Math.random() - 0.5) * sh, this.controls.sprint && playing);
    this.eye.set(ex, ey, ez);

    // 물속/선체 안 판정 → 시야 효과
    const wet = inWater(sim, ex, ey, ez);
    const dry = sim.ships.some((s) => s.isDryWorld(ex, ey, ez));
    this.gl.setUnderwater(wet);
    this.chunks.setWaterVisible(!dry);
    this.hud.setUnderwater(wet);

    // 월드·선박 메시
    const b = CONFIG.render.streamBudgetMs;
    this.chunks.stream(p.x, p.z, this.state === 'loading' ? b.loading : playing ? b.play : b.menu);
    this.lod?.update(p.x, p.z, Math.floor(p.x) >> 4, Math.floor(p.z) >> 4, this.detailRadius, this.state === 'loading' ? 6 : playing ? 3 : 5);
    this.ships.update(sim, alpha, p.rope ? { ship: p.rope, group: p.ropeGroup, kind: p.ropeKind } : undefined);
    this.anchorViews?.update(sim.anchors, this.ships, (id) => sim.getShip(id));

    if (this.state === 'loading') this.updateLoading(p);

    if (playing) {
      this.aim(dt, sim);
      this.swing.update(dt, sim, p, this.target, this.eye, this.dir);
    } else this.swing.cancel();
    if (playing) this.tickDrinking(dt);
    this.updateViewModel(now, p, playing);
    this.fx.update(dt);
    this.explosions.update(dt);
    this.dropsView.update(sim.drops, now / 1000);
    for (const f of sim.effects.drain()) this.playFx(f);
    for (const n of sim.events.drain()) if (!n.player || n.player === p.id) this.hud.toast(n.text, n.kind === 'bad' ? 'warn' : n.kind);
    this.fishingView?.update(sim, p, this.viewModel, this.fx);
    this.entityViews?.update(sim, now / 1000);
    this.playerViews?.update(sim.players, this.guest ? this.guest.names : new Map(Object.entries(this.host?.names() ?? {}).map(([k, v]) => [Number(k), v])), p.id, sim, now / 1000);
    this.atmosphere?.update(sim, now / 1000, wet);
    this.gotoMarker?.update(sim, p, now / 1000);
    // 맞은 뒤 잠시 화면이 붉게 번쩍인다
    this.hud.setHurt(this.state === 'dead' ? 0.9 : Math.max(0, 1 - (sim.time - p.hurtAt) / 0.7) * 0.8);
    this.presenter.updatePickHint(sim, p, playing, this.touchMode);
    this.presenter.update(now, sim, p, this.settings.get<boolean>('waterlineView'));
    this.gl.render();
  }

  /** 고정 틱으로 시뮬레이션을 돌린다 (한 프레임에 최대 5틱) */
  private stepSim(sim: Sim, dt: number): void {
    const c = this.controls;
    if (this.touchMode) {
      // 시점 스틱(터치)은 프레임마다 적용
      const arrowY = (c.keys.ArrowLeft ? 1 : 0) - (c.keys.ArrowRight ? 1 : 0);
      if (arrowY) this.turn(arrowY * 1.8 * dt, 0);
    }
    this.acc += dt;
    let steps = 0;
    while (this.acc >= TICK_DT && steps < 5) {
      const input = this.sampleInput();
      if (this.guest) this.guest.sendInput(input, this.player!.yaw, this.player!.pitch); // 접속자는 입력만 보낸다
      else if (this.host) this.host.step(new Map([[this.player!.id, input]]));
      else sim.tick(TICK_DT, [input]);
      this.acc -= TICK_DT;
      steps++;
    }
    if (steps === 5) this.acc = 0;
  }

  private updateLoading(p: PlayerState): void {
    const ratio = this.chunks!.loadedRatio(p.x, p.y, p.z);
    ($('loadBar') as HTMLElement).style.transform = `scaleX(${ratio})`;
    if (ratio >= 0.9) {
      this.state = 'ready';
      $('loadBox').hidden = true;
      // 대륙 해안에서 시작하면 배 이야기 대신 시작 안내를 보여 준다
      const intro = $('startIntro');
      if (this.shipIntro === null) this.shipIntro = intro.innerHTML;
      intro.innerHTML = this.sim?.gen.startSite()
        ? '당신은 대륙 북쪽 해안에 맨몸으로 닿았습니다. 둘러보면 <b>부싯돌</b>(작고 검은 돌), 나무, 풀이 가까이 있고 안쪽에는 연못이 있습니다. 모아서 도구를 만들고, 나무를 베어 배를 지어 바다로 나가세요.'
        : this.shipIntro;
      $('startBox').hidden = false;
    }
  }

  /** 조준 대상 찾기와 하이라이트 */
  private aim(dt: number, sim: Sim): void {
    const d = this.rayDir();
    const t = sim.pick(this.eye.x, this.eye.y, this.eye.z, d.x, d.y, d.z, CONFIG.player.reach);
    this.target = t;
    const box = this.gl.hitBox;
    if (!t) {
      box.visible = false;
      this.hud.setMine(0);
      return;
    }
    // 엔티티는 블록이 아니라서 블록 윤곽 상자를 그리지 않는다
    if (t.kind === 'entity') {
      box.visible = false;
      this.hud.setMine(0);
      return;
    }
    box.visible = true;
    if (t.kind === 'ship') {
      const g = this.ships!.groupOf(t.ship!);
      if (g) {
        this.tmp.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
        g.localToWorld(this.tmp);
        box.position.copy(this.tmp);
        box.quaternion.copy(g.quaternion);
      }
    } else {
      box.position.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
      box.quaternion.identity();
    }
    // 타격 순간 조준 상자가 노랗게 번쩍이며 살짝 커진다
    const sw = this.swing;
    sw.hitFlash = Math.max(0, sw.hitFlash - dt * 5);
    const mat = box.material as THREE.LineBasicMaterial;
    mat.color.setRGB(1, 1 - 0.25 * sw.hitFlash, 1 - 0.75 * sw.hitFlash);
    box.scale.setScalar(1 + 0.06 * sw.hitFlash);
    const body = t.kind === 'ship' ? t.ship!.body : sim.world;
    const dmg = body.getDamage(t.x, t.y, t.z);
    this.hud.setMine(Math.min(1, dmg));
  }

  /** 시뮬레이션이 알린 순간 효과를 입자로 보여 준다 */
  private playFx(f: SimFx): void {
    const b = (hex: number, n: number, up = 1) => this.fx.burst(f.x, f.y, f.z, hex, 0, up, 0, n);
    switch (f.kind) {
      case 'muzzle': b(0xffb040, 6, 0.3); b(0xb0b0b0, 5, 0.6); break;
      case 'explosion': {
        b(0xff8a2a, Math.min(14, 8 + Math.round(f.size * 2)));
        b(0x3a3a3a, 10, 1.4);
        this.shake = Math.max(this.shake, this.explosions.explode(f.x, f.y, f.z, f.size, this.eye.x, this.eye.y, this.eye.z) * 0.06);
        break;
      }
      case 'splash': b(0xcfe8ff, Math.min(16, 8 + Math.round(f.size * 3)), 1.8); break;
      case 'hit': b(0xffe9c0, 6); b(0xb02020, 4); break;
      case 'break': b(0x9a7a50, 4); break;
      case 'smoke': b(0xb8b8b8, 6, 0.5); break;
    }
  }

  /** 선원에게 지시한다 (키 V·X·C·G·B 또는 화면 단추) */
  /** 선원 지시 도넛 열기·닫기 (V). 배 위가 아니면 조용히 넘기고, 선원이 없으면 알려 준다 */
  toggleCrewWheel(): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'playing') return;
    if (this.hud.toggleCrewWheel()) {
      if (this.hud.crewWheel.isOpen && !this.touchMode && document.pointerLockElement) document.exitPointerLock(); // 마우스로 조각을 고른다
      return;
    }
    const ship = sim.crew.shipOf(p);
    if (ship) this.hud.toast('이 배에는 선원이 없다. 항구 상인에게서 고용하세요', 'warn');
  }
  get wheelOpen(): boolean {
    return this.hud.crewWheel.isOpen;
  }

  crewCommand(kind: 'sails' | 'anchor' | 'row' | 'goto' | 'halt' | 'fire'): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'playing') return;
    const ship = sim.crew.shipOf(p);
    if (!ship || !sim.crew.crewOf(ship.id).length) return;
    const o = sim.crew.ordersOf(ship.id);
    let cmd: CrewCommand;
    switch (kind) {
      case 'sails': cmd = { type: ship.sailGroups.some((g) => g.set > 0.3) || o.sails === 'full' ? 'sails_furl' : 'sails_full' }; break;
      case 'anchor': cmd = { type: sim.anchorSystem.anchorOf(ship.id) ? 'anchor_raise' : 'anchor_drop' }; break;
      case 'row': cmd = { type: o.rowing === 'off' ? 'row_fwd' : 'row_stop' }; break;
      case 'halt': cmd = { type: 'halt' }; break;
      case 'fire': cmd = { type: o.fire ? 'fire_off' : 'fire_on' }; break;
      case 'goto': {
        const g = this.aimPoint(sim);
        if (!g) {
          this.hud.toast('가리킬 곳이 없다', 'warn');
          return;
        }
        cmd = { type: 'goto', x: g.x, z: g.z };
        break;
      }
    }
    if (this.guest) {
      void this.guest.command({ type: 'crew', command: cmd }).then((r) => {
        if (!r.ok && r.text) this.hud.toast(r.text, 'warn');
      });
      return;
    }
    const r = sim.commandCrew(p, cmd);
    if (!r.ok) this.hud.toast(r.text, 'warn');
  }

  /** 시선이 가리키는 월드 좌표 (x,z): 가까운 블록, 아니면 바다 수면과 만나는 점, 아니면 수평선 쪽 먼 점 */
  private aimPoint(sim: Sim): { x: number; z: number } | null {
    const t = this.target;
    if (t && t.kind === 'world') return { x: t.x + 0.5, z: t.z + 0.5 };
    const d = this.dir, e = this.eye;
    if (d.y < -0.002) {
      const k = (SEA_LEVEL - e.y) / d.y;
      if (k > 0 && k < 3000) return { x: e.x + d.x * k, z: e.z + d.z * k };
    }
    const h = Math.hypot(d.x, d.z);
    void sim;
    return h > 1e-3 ? { x: e.x + (d.x / h) * 400, z: e.z + (d.z / h) * 400 } : null;
  }

  /** 마시는 중 (R 을 누르고 있는 동안, 또는 터치 길게 누르기) */
  private drinking = false;

  /** 손에 든 음식을 먹고, 그릇이면 물을 채우거나 마신다. 아무것도 아니어도 보는 곳이 물이면 마신다 */
  eat(): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'playing') return;
    const inv = sim.inventoryOf(p);
    const held = inv.held;
    if (held && ITEMS[held]?.food) {
      this.act({ type: 'eat' }, () => sim.eat(p));
      return;
    }
    const d: [number, number, number] = [this.dir.x, this.dir.y, this.dir.z];
    const key = inv.heldKey();
    if (key && ITEMS[baseOf(key)]?.fluidCap && !sim.items.get(key)?.fluid && sim.thirst.waterAhead(p, ...d)) {
      this.act({ type: 'fill', dir: d }, () => sim.fillHeld(p, d));
      return;
    }
    this.drinking = true;
  }

  /** 손에 든 작살을 던진다 (Q) */
  throwHeld(): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'playing') return;
    const cmd: ClientCommand = { type: 'throw', dir: [this.dir.x, this.dir.y, this.dir.z] };
    this.act(cmd, () => sim.apply(p, cmd));
  }

  /** 마시기 멈춤 (R 키를 뗐다) */
  stopDrinking(): void {
    this.drinking = false;
  }

  private tickDrinking(dt: number): void {
    const sim = this.sim, p = this.player;
    if (!this.drinking || !sim || !p) return;
    if (this.guest) {
      // 접속자: 0.25초마다 모아서 호스트에 보낸다
      this.drinkAcc += dt;
      if (this.drinkAcc < 0.25) return;
      const seconds = this.drinkAcc;
      this.drinkAcc = 0;
      void this.guest.command({ type: 'drink', dir: [this.dir.x, this.dir.y, this.dir.z], seconds }).then((r) => {
        if (!r.ok) this.drinking = false;
        else if (r.text) this.drinking = false;
        if (r.text) this.hud.toast(r.text, 'warn');
      });
      return;
    }
    const r = sim.drink(p, [this.dir.x, this.dir.y, this.dir.z], dt);
    if (!r.ok) {
      this.drinking = false;
      if (r.text) this.hud.toast(r.text, 'warn');
    } else if (r.text) {
      this.hud.toast(r.text, 'warn');
      this.drinking = false;
    }
    this.presenter.invalidateHotbar();
  }

  /** 상호작용 키(E): 가장 가까운 바닥 아이템 하나를 줍는다 */
  private collect(): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'playing') return;
    const d = sim.nearestDrop(p);
    if (d) this.pickDrop(d.id);
  }

  private updateViewModel(now: number, p: PlayerState, playing: boolean): void {
    const vm = this.viewModel;
    vm.setVisible(playing && !p.mounted && !p.rope && !p.oar);
    if (!playing || !this.sim) return;
    const held = this.sim.inventoryOf(p).held;
    vm.setHeld(held, toolIconOpts(this.sim, held));
    vm.update(this.swing.progress(), Math.min(1, Math.hypot(p.vx, p.vz) / 5), now / 1000);
  }
}
