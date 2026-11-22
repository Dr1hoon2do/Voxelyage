/**
 * Game — 클라이언트 본체. 시뮬레이션(Sim)을 고정 틱으로 돌리고, 렌더링·입력·HUD·세이브·메뉴를 엮는다.
 * 상태: menu → loading → ready → playing ⇄ paused
 */
import * as THREE from 'three';
import { BLOCK_INFO } from '../shared/world/blocks';
import { FACING_NAME_SHIP, FACING_NAME_WORLD, facingOf, useKind } from '../shared/world/blockmodels';
import { sailForce } from '../shared/ships/sail';
import { CONFIG } from '../shared/core/config';
import { TICK_DT } from '../shared/core/constants';
import { ITEMS, type Inventory } from '../shared/gameplay/items';
import { RECIPES } from '../shared/gameplay/recipes';
import { MATERIAL, SWING_TIME, damagePerSwing, type ToolNeed } from '../shared/world/materials';
import { headingOf } from '../shared/core/math3d';
import { initPhysics } from '../shared/physics';
import { emptyInput, inWater, type PlayerInput, type PlayerState } from '../shared/player';
import { DiagnosticRecorder } from '../shared/diagnostics';
import { Sim, type Target } from '../shared/sim';
import { PhysicsDebugView } from './render/physicsDebug';
import { ChunkManager } from './render/chunkManager';
import { GameRenderer } from './render/renderer';
import { DropsView, IMPACT, Particles, ViewModel } from './render/effects';
import { Hud } from './ui/hud';
import { InventoryUi } from './ui/inventoryUi';
import { Controls, KeyboardMouseInput, TouchInput, type InputHost } from './input/input';
import { SaveStore } from './storage/save';
import { ShipViews } from './render/shipView';

type State = 'menu' | 'loading' | 'ready' | 'playing' | 'paused' | 'inv';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const SCREENS = ['scrTitle', 'scrNew', 'scrLoad', 'scrPause', 'scrHow', 'scrInv', 'scrDiag'];
const NEED_NAME: Record<ToolNeed, string> = { shovel: '삽', axe: '도끼', pick: '곡괭이', any: '맨손 가능' };

/** 남은 시간(초)을 사람이 읽는 말로 */
function fmtTime(s: number): string {
  if (!Number.isFinite(s) || s > 36000) return '사실상 불가능';
  if (s < 90) return `${Math.ceil(s)}초`;
  if (s < 5400) return `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초`;
  return `${Math.floor(s / 3600)}시간 ${Math.round((s % 3600) / 60)}분`;
}
const KNOTS = 1.944;

/** 입력 문자열 → 시드 정수. 비우면 무작위, 숫자면 그 숫자, 글자면 해시 */
export function seedFromText(text: string): number {
  const t = text.trim();
  if (!t) return (Math.random() * 4294967296) | 0;
  if (/^-?\d{1,10}$/.test(t)) return Number(t) | 0;
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(31, h) + t.charCodeAt(i)) | 0;
  return h;
}

const SAIL_TMP = new Float64Array(2);

export class Game implements InputHost {
  readonly canvas = $('c') as HTMLCanvasElement;
  readonly controls = new Controls();
  touchMode = false;
  state: State = 'menu';

  private readonly gl: GameRenderer;
  private readonly hud: Hud;
  private readonly kb: KeyboardMouseInput;
  private readonly touch: TouchInput;
  private readonly store = new SaveStore();

  sim: Sim | null = null;
  player: PlayerState | null = null;
  private chunks: ChunkManager | null = null;
  private ships: ShipViews | null = null;
  /** 시점 감도 배율 (마우스·터치 공통). 설정에서 바꾸고 기기에 기억한다 */
  lookScale = 1;
  private readonly invUi: InventoryUi;
  private hotSig = '';
  private fullToastAt = 0;
  private readonly viewModel: ViewModel;
  private readonly fx: Particles;
  private readonly dropsView: DropsView;
  /** 휘두르는 중이면 진행 상태 (t: 경과 시간, hit: 타격이 이미 일어났는가) */
  private swing: { t: number; dur: number; hit: boolean } | null = null;
  /** 누르고 있으면 이어서 휘두른다 (설정에서 끌 수 있다) */
  private autoSwing = true;
  private physView: PhysicsDebugView | null = null;
  private anomalySeen = 0;
  /** 타격 순간의 반응: 조준 상자 번쩍임(0~1)과 화면이 살짝 숙는 정도(rad) */
  private hitFlash = 0;
  private kick = 0;

  private acc = 0;
  private last = performance.now();
  private hudT = 0;
  private frames = 0;
  private target: Target | null = null;
  private hasSave = false;
  private readonly dir = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  constructor() {
    this.touchMode = TouchInput.isTouchDevice();
    this.loadSensitivity();
    this.gl = new GameRenderer(this.canvas, this.touchMode);
    this.hud = new Hud((i) => this.selectSlot(i));
    this.invUi = new InventoryUi(
      () => (this.hotSig = ''),
      (item, n) => this.throwItem(item, n),
      (id) => this.craftRecipe(id),
    );
    this.viewModel = new ViewModel(this.gl.camera);
    this.fx = new Particles(this.gl.scene);
    this.dropsView = new DropsView(this.gl.scene);
    this.loadSwingSetting();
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
    this.wireMenu();
    $('btnInv').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.toggleInventory();
    });
    $('btnInvClose').addEventListener('click', () => this.closeInventory());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyI' && !e.repeat) this.toggleInventory();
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

  /* ---------------- InputHost ---------------- */
  get isPlaying(): boolean {
    return this.state === 'playing';
  }
  setTouchMode(on: boolean): void {
    this.touchMode = on;
    document.body.classList.toggle('touch', on);
  }
  turn(dYaw: number, dPitch: number): void {
    const p = this.player;
    if (!p) return;
    const L = CONFIG.player.pitchLimit;
    p.yaw += dYaw;
    p.pitch = Math.max(-L, Math.min(L, p.pitch + dPitch));
  }
  /** 손에 들 수 있는 것: [맨손(0), ...도구와 재료] */
  private holdList(inv: Inventory): number[] {
    return [0, ...inv.holdable()];
  }
  selectSlot(i: number): void {
    if (!this.sim || !this.player) return;
    const inv = this.sim.inventoryOf(this.player);
    const list = this.holdList(inv);
    if (i < 0 || i >= list.length) return;
    inv.held = list[i];
    this.hotSig = '';
  }
  cycleSlot(d: number): void {
    if (!this.sim || !this.player) return;
    const inv = this.sim.inventoryOf(this.player);
    const list = this.holdList(inv);
    const cur = Math.max(0, list.indexOf(inv.held));
    this.selectSlot((cur + d + list.length) % list.length);
  }
  toast(text: string, kind = ''): void {
    this.hud.toast(text, kind);
  }
  dismount(): void {
    this.controls.dismount = true;
  }

  /** 조준한 곳에 블록을 놓는다. 조타륜이면 잡거나(배 위) 배로 조립(땅 위) */
  place(): void {
    const sim = this.sim, p = this.player, t = this.target;
    if (!sim || !p || !t || this.state !== 'playing') return;
    // 등록된 상호작용(조타륜 등)이 먼저 반응한다. 없으면 블록 놓기
    const use = sim.use(p, t);
    if (use) {
      if (use.type === 'dismount') this.controls.dismount = true;
      else {
        this.hud.toast(use.text, use.ok ? 'good' : 'warn');
        if (use.type === 'mounted') this.hud.toast(this.touchMode ? '왼쪽 스틱: 좌·우 = 조타륜 (방향타 블록이 있어야 듣는다)' : 'A·D 조타륜 / E 내리기');
        if (use.type === 'roped') this.hud.toast(this.touchMode ? '왼쪽 스틱: 위·아래 = 돛 펴기·접기, 좌·우 = 돛 각도' : 'W·S 돛 펴기·접기 / A·D 돛 각도 / E 줄 놓기');
      }
      return;
    }
    const inv = sim.inventoryOf(p);
    const r = sim.placeHeld(p, t);
    if (r === 'ok') {
      // 방향이 있는 블록은 어느 쪽을 향해 놓였는지 알려 준다
      const body = t.kind === 'ship' ? t.ship!.body : sim.world;
      const id = body.getBlock(t.x + t.nx, t.y + t.ny, t.z + t.nz);
      if (useKind(id) === 'helm') this.hud.toast(`조타륜을 ${this.facingText(id, t.kind === 'ship')}으로 놓았다`);
    } else if (r === 'noitem') this.hud.toast('손에 든 재료가 없다. 1~9로 재료를 고르세요', 'warn');
    else if (r === 'unsupported') this.hud.toast('지탱할 곳이 없다. 땅에 닿게 이어 짓거나 배 위에 지으세요', 'warn');
    else if (r === 'short') {
      const d = ITEMS[inv.held];
      this.hud.toast(`재료가 부족하다 (${d.name} ${d.perBlock}개 필요, 지금 ${inv.count(d.id)}개)`, 'warn');
    }
  }

  /* ---------------- 시점 감도 ---------------- */
  private loadSensitivity(): void {
    try {
      const v = Number(localStorage.getItem('voxelyage.sens'));
      const [lo, hi] = CONFIG.touch.sensRange;
      if (Number.isFinite(v) && v >= lo && v <= hi) this.lookScale = v;
    } catch {
      /* 저장소를 못 쓰면 기본값 */
    }
    const input = $('sens') as HTMLInputElement;
    const label = $('sensVal');
    const [lo, hi] = CONFIG.touch.sensRange;
    input.min = String(lo);
    input.max = String(hi);
    input.value = String(this.lookScale);
    label.textContent = `×${this.lookScale.toFixed(2)}`;
    input.addEventListener('input', () => {
      this.lookScale = Number(input.value);
      label.textContent = `×${this.lookScale.toFixed(2)}`;
      try {
        localStorage.setItem('voxelyage.sens', String(this.lookScale));
      } catch {
        /* 무시 */
      }
    });
  }

  /* ---------------- 가방 ---------------- */
  toggleInventory(): void {
    if (this.state === 'playing') this.openInventory();
    else if (this.state === 'inv') this.closeInventory();
  }
  private openInventory(): void {
    if (!this.sim || !this.player) return;
    this.state = 'inv';
    this.swing = null;
    this.controls.clearKeys();
    this.controls.resetTouch();
    this.touch.releaseAll();
    if (document.pointerLockElement) document.exitPointerLock();
    this.invUi.render(this.sim.inventoryOf(this.player));
    this.show('scrInv');
  }
  private closeInventory(): void {
    if (this.state !== 'inv') return;
    if (!this.touchMode) this.kb.lock();
    this.state = 'playing';
    this.last = performance.now();
    this.show(null);
  }

  /* ---------------- 메뉴 ---------------- */
  private show(id: string | null): void {
    $('screen').hidden = id === null;
    for (const s of SCREENS) $(s).hidden = s !== id;
  }

  private wireMenu(): void {
    $('btnContinue').addEventListener('click', () => void this.continueGame());
    $('btnNew').addEventListener('click', () => {
      $('newWarn').hidden = !this.hasSave;
      this.show('scrNew');
    });
    $('btnHow').addEventListener('click', () => this.show('scrHow'));
    $('btnHowBack').addEventListener('click', () => this.show('scrTitle'));
    $('btnNewBack').addEventListener('click', () => this.show('scrTitle'));
    $('btnNewGo').addEventListener('click', () => void this.newGame(seedFromText(($('inSeed') as HTMLInputElement).value)));
    $('btnStart').addEventListener('click', () => this.start());
    $('btnResume').addEventListener('click', () => this.resume());
    $('btnSaveQuit').addEventListener('click', () => void this.saveQuit());
    $('btnPhysView').addEventListener('click', () => this.togglePhysicsView());
    $('btnDiag').addEventListener('click', () => this.showDiagnostics());
    $('btnDiagClose').addEventListener('click', () => this.show('scrPause'));
  }

  private async boot(): Promise<void> {
    await initPhysics(); // 물리 엔진(WASM) 준비
    const saved = await this.store.load();
    this.hasSave = !!saved;
    ($('btnContinue') as HTMLButtonElement).hidden = !saved;
    this.show('scrTitle');
  }

  private async newGame(seed: number): Promise<void> {
    await this.store.clear();
    this.hasSave = false;
    const sim = new Sim(seed);
    const { player } = sim.setupNewGame();
    this.begin(sim, player);
  }

  private async continueGame(): Promise<void> {
    const saved = await this.store.load();
    if (!saved) return;
    let sim: Sim;
    try {
      sim = Sim.restore(saved.snapshot);
    } catch (e) {
      this.hud.toast(e instanceof Error ? e.message : '저장을 읽을 수 없습니다', 'bad');
      return;
    }
    sim.world.loadSaved(saved.chunks);
    sim.world.loadSavedDamage(saved.damage);
    const player = sim.players[0] ?? sim.setupNewGame().player;
    this.begin(sim, player);
  }

  private begin(sim: Sim, player: PlayerState): void {
    this.teardown();
    this.sim = sim;
    this.player = player;
    player.mounted = 0;
    this.chunks = new ChunkManager(this.gl.scene, sim.world, this.gl.materials);
    this.ships = new ShipViews(this.gl.scene, this.gl.materials);
    this.physView?.dispose();
    this.physView = new PhysicsDebugView(this.gl.scene);
    sim.recorder = new DiagnosticRecorder();
    sim.recorder.meta = this.diagMeta();
    this.anomalySeen = 0;
    const r = CONFIG.render;
    const h = this.touchMode ? r.viewRadius.touch : r.viewRadius.desktop;
    const v = this.touchMode ? r.viewHeight.touch : r.viewHeight.desktop;
    this.chunks.setViewDistance(h, v);
    this.gl.setViewDistance(h * 16);
    this.state = 'loading';
    this.acc = 0;
    $('loadBox').hidden = false;
    $('startBox').hidden = true;
    this.show('scrLoad');
  }

  private teardown(): void {
    this.physView?.dispose();
    this.physView = null;
    this.chunks?.disposeAll();
    this.ships?.disposeAll();
    this.chunks = null;
    this.ships = null;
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
    this.show(null);
    this.hud.toast(this.touchMode ? '조타륜을 바라보고 ‘놓기’로 잡으세요' : '조타륜을 바라보고 우클릭으로 잡으세요', 'good');
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.swing = null;
    this.controls.clearKeys();
    this.controls.resetTouch();
    this.touch.releaseAll();
    if (document.pointerLockElement) document.exitPointerLock();
    this.show('scrPause');
    void this.flush();
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    if (!this.touchMode) this.kb.lock();
    this.state = 'playing';
    this.last = performance.now();
    this.show(null);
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

  private togglePhysicsView(): void {
    const on = this.physView?.toggle() ?? false;
    $('btnPhysView').textContent = on ? '물리 보기 끄기' : '물리 보기 (콜라이더)';
  }

  /** 진단 기록 JSON 을 보여 주고 복사한다 (클립보드가 막힌 곳을 위해 선택 가능한 상자도 둔다) */
  private showDiagnostics(): void {
    const rec = this.sim?.recorder;
    if (!rec) return;
    rec.meta = this.diagMeta();
    const text = rec.export();
    const ta = $('diagText') as HTMLTextAreaElement;
    ta.value = text;
    $('diagInfo').textContent = `틱 ${rec.currentTick} · 이상 ${rec.anomalies.length}건 · ${(text.length / 1024).toFixed(0)} KB`;
    this.show('scrDiag');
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
    if (!sim || (this.state !== 'playing' && this.state !== 'paused' && this.state !== 'inv')) return;
    await this.store.save(sim.snapshot(), sim.world.takeDirty(), sim.world.takeDamageDirty());
  }

  /* ---------------- 루프 ---------------- */
  private sampleInput(): PlayerInput {
    const c = this.controls;
    const i = emptyInput();
    i.moveZ = c.forward;
    i.moveX = c.strafe;
    i.jump = c.jump;
    i.down = c.down;
    i.sprint = c.sprint;
    i.toggleFly = c.flyToggle;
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
    const C = CONFIG.player;
    const playing = this.state === 'playing';

    if (playing) {
      // 시점 스틱(터치)은 프레임마다 적용
      const c = this.controls;
      if (this.touchMode) {
        const arrowY = (c.keys.ArrowLeft ? 1 : 0) - (c.keys.ArrowRight ? 1 : 0);
        if (arrowY) this.turn(arrowY * 1.8 * dt, 0);
      }
      this.acc += dt;
      let steps = 0;
      while (this.acc >= TICK_DT && steps < 5) {
        sim.tick(TICK_DT, [this.sampleInput()]);
        this.acc -= TICK_DT;
        steps++;
      }
      if (steps === 5) this.acc = 0;
    }
    const alpha = playing ? this.acc / TICK_DT : 1;
    this.physView?.update(sim);
    this.checkAnomaly(sim);

    // 카메라 (보간)
    const ex = p.px + (p.x - p.px) * alpha;
    const ey = p.py + (p.y - p.py) * alpha + C.eye;
    const ez = p.pz + (p.z - p.pz) * alpha;
    this.kick *= Math.exp(-dt * 16); // 타격 반응은 빠르게 가라앉는다
    this.gl.placeCamera(ex, ey, ez, p.yaw, p.pitch + this.kick, this.controls.sprint && playing);

    // 물속/선체 안 판정 → 시야 효과
    const wet = inWater(sim, ex, ey, ez);
    const dry = sim.ships.some((s) => s.isDryWorld(ex, ey, ez));
    this.gl.setUnderwater(wet);
    this.chunks.setWaterVisible(!dry);
    this.hud.setUnderwater(wet);

    // 월드·선박 메시
    const b = CONFIG.render.streamBudgetMs;
    this.chunks.stream(p.x, p.y, p.z, this.state === 'loading' ? b.loading : playing ? b.play : b.menu);
    this.ships.update(sim, alpha);

    if (this.state === 'loading') {
      const ratio = this.chunks.loadedRatio(p.x, p.y, p.z);
      ($('loadBar') as HTMLElement).style.transform = `scaleX(${ratio})`;
      if (ratio >= 0.9) {
        this.state = 'ready';
        $('loadBox').hidden = true;
        $('startBox').hidden = false;
      }
    }

    if (playing) {
      this.interact(dt, ex, ey, ez);
      this.updateSwing(dt, ex, ey, ez, p);
    } else this.swing = null;
    this.updateViewModel(now, p, playing);
    this.fx.update(dt);
    this.dropsView.update(sim.drops, now / 1000);
    this.updatePickHint(sim, p, playing);
    this.updateHud(now, sim, p);
    this.gl.render();
  }

  /** 조준 대상 찾기, 하이라이트, 채굴 */
  private interact(dt: number, ex: number, ey: number, ez: number): void {
    const sim = this.sim!;
    const d = this.gl.lookDirection(this.dir);
    const t = sim.pick(ex, ey, ez, d.x, d.y, d.z, CONFIG.player.reach);
    this.target = t;
    const box = this.gl.hitBox;
    if (!t) {
      box.visible = false;
      this.hud.setTarget('');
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
    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
    const mat = box.material as THREE.LineBasicMaterial;
    mat.color.setRGB(1, 1 - 0.25 * this.hitFlash, 1 - 0.75 * this.hitFlash);
    box.scale.setScalar(1 + 0.06 * this.hitFlash);
    const p = this.player!;
    const inv = sim.inventoryOf(p);
    const body = t.kind === 'ship' ? t.ship!.body : sim.world;
    const dmg = body.getDamage(t.x, t.y, t.z);

    this.hud.setMine(Math.min(1, dmg));
    this.hud.setTarget(this.describeTarget(t, inv, dmg));
  }

  /** 방향 블록이 보는 쪽: 배 위에서는 선수·우현·선미·좌현, 땅 위에서는 동서남북 */
  private facingText(id: number, onShip: boolean): string {
    const f = facingOf(id);
    return onShip ? `${FACING_NAME_SHIP[f]} 방향` : `${FACING_NAME_WORLD[f]}쪽`;
  }

  /** 가방 화면에서 레시피를 눌렀다 */
  private craftRecipe(id: string): void {
    const sim = this.sim, p = this.player;
    const r = RECIPES.find((x) => x.id === id);
    if (!sim || !p || !r) return;
    const res = sim.craft(p, r);
    if (res.ok) this.hud.toast(`${r.name}: ${ITEMS[r.output[0]].name} ${r.output[1]}개`, 'good');
    else this.hud.toast(res.reason === 'full' ? '가방에 자리가 없다' : '재료가 모자라다', 'warn');
    this.hotSig = '';
  }

  /** 조준한 블록 설명: 이름, 누적 피해, 필요 도구와 지금 도구로 남은 시간 */
  private describeTarget(t: Target, inv: Inventory, dmg: number): string {
    const hint = this.sim && this.player ? this.sim.useHint(this.player, t) : null;
    if (hint) return hint.replace('{사용}', this.touchMode ? '놓기' : '우클릭');
    const m = MATERIAL[t.id];
    const name = BLOCK_INFO[t.id].name;
    if (!m) return name;
    const tool = inv.tool();
    const per = damagePerSwing(t.id, tool.cls, tool.quality);
    const swings = Math.ceil((1 - Math.min(1, dmg)) / per - 1e-6);
    const left = swings * SWING_TIME[tool.cls];
    const hurt = dmg > 0.005 ? ` · 피해 ${Math.round(dmg * 100)}%` : '';
    return `${name}${hurt}\n${NEED_NAME[m.tool]} · ${Number.isFinite(left) && left < 36000 ? `남은 타격 ${swings}회 (약 ${fmtTime(left)})` : '사실상 불가능'}`;
  }

  /* ---------------- 휘두르기 (공격 모션) ---------------- */
  private loadSwingSetting(): void {
    try {
      this.autoSwing = localStorage.getItem('voxelyage.autoSwing') !== '0';
    } catch {
      /* 기본값 */
    }
    const cb = $('autoSwing') as HTMLInputElement;
    cb.checked = this.autoSwing;
    cb.addEventListener('change', () => {
      this.autoSwing = cb.checked;
      try {
        localStorage.setItem('voxelyage.autoSwing', cb.checked ? '1' : '0');
      } catch {
        /* 무시 */
      }
    });
  }

  /**
   * 휘두르기 상태 머신. 버튼을 누르면(또는 누르고 있으면) 한 번 휘두르는 모션이 시작되고,
   * 모션의 타격 지점(IMPACT)에서 그 순간 조준하고 있는 블록에 한 번 내려친다. 빗나가면 헛스윙이다.
   */
  private updateSwing(dt: number, ex: number, ey: number, ez: number, p: PlayerState): void {
    const sim = this.sim!;
    const c = this.controls;
    const edge = c.attackEdge;
    c.attackEdge = false;
    if (p.mounted || p.rope) {
      this.swing = null; // 조타·줄 당기는 중에는 휘두르지 않는다
      return;
    }
    if (!this.swing && (edge || (c.mining && this.autoSwing))) {
      this.swing = { t: 0, dur: SWING_TIME[sim.inventoryOf(p).tool().cls], hit: false };
    }
    const s = this.swing;
    if (!s) return;
    s.t += dt;
    if (!s.hit && s.t >= s.dur * IMPACT) {
      s.hit = true;
      this.resolveHit(ex, ey, ez, p);
    }
    if (s.t >= s.dur) this.swing = null;
  }

  /** 타격 순간: 조준한 블록에 피해를 주고 반응(파편, 번쩍임, 화면 흔들림)을 낸다 */
  private resolveHit(ex: number, ey: number, ez: number, p: PlayerState): void {
    const sim = this.sim!;
    const t = this.target;
    const m = t ? MATERIAL[t.id] : undefined;
    if (!t || !m) {
      this.kick = -0.006; // 헛스윙: 손맛이 약하다
      return;
    }
    const yieldInfo = m.yield;
    const color = BLOCK_INFO[t.id].hex;
    const r = sim.swingHit(p, t);
    if (!r.ok) return;
    const d = this.dir;
    this.fx.burst(ex + d.x * t.dist, ey + d.y * t.dist, ez + d.z * t.dist, color, -d.x, -d.y, -d.z, r.broken ? 12 : 6);
    this.hitFlash = 1;
    this.kick = r.broken ? -0.03 : -0.014;
    void yieldInfo;
  }

  /** 상호작용 버튼: 가까운 바닥 아이템을 줍는다 */
  private collect(): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p || this.state !== 'playing') return;
    if (!sim.nearestDrop(p)) return;
    const r = sim.collectDrops(p);
    if (r.picked.length) {
      this.hud.toast(r.picked.map(([it, n]) => `+ ${ITEMS[it].name} ×${n}`).join('  '), 'good');
      this.hotSig = '';
    }
    if (r.left > 0 && performance.now() - this.fullToastAt > 1500) {
      this.fullToastAt = performance.now();
      this.hud.toast(r.picked.length ? '짐이 가득 차서 나머지는 바닥에 남겼다 (I)' : '더 담을 수 없다. 가방을 비우거나 무게를 줄이세요 (I)', 'warn');
    }
  }

  /** 가방 화면에서 ‘버림’: 앞쪽 바닥으로 던진다 */
  private throwItem(item: number, n: number): void {
    const sim = this.sim, p = this.player;
    if (!sim || !p) return;
    sim.dropItem(p, item, n, -Math.sin(p.yaw), -Math.cos(p.yaw));
  }

  private updatePickHint(sim: Sim, p: PlayerState, playing: boolean): void {
    const d = playing && !p.mounted ? sim.nearestDrop(p) : null;
    if (!d) {
      this.hud.setPick('', this.touchMode);
      return;
    }
    const name = ITEMS[d.item]?.name ?? '아이템';
    this.hud.setPick(`${name} ×${d.n} 줍기`, this.touchMode);
  }

  private updateViewModel(now: number, p: PlayerState, playing: boolean): void {
    const vm = this.viewModel;
    vm.setVisible(playing && !p.mounted);
    if (!playing || !this.sim) return;
    vm.setHeld(this.sim.inventoryOf(p).held);
    const s = this.swing;
    vm.update(s ? Math.min(1, s.t / s.dur) : -1, Math.min(1, Math.hypot(p.vx, p.vz) / 5), now / 1000);
  }

  private syncHotbar(inv: Inventory): void {
    const list = this.holdList(inv);
    const sig = `${list.join(',')}|${inv.held}|${list.map((id) => (id ? inv.count(id) : 0)).join(',')}`;
    if (sig === this.hotSig) return;
    this.hotSig = sig;
    const entries = list.map((id) => (id === 0 ? { name: '맨손', hex: 0xd9b38c, count: 0 } : { name: ITEMS[id].name, hex: ITEMS[id].hex, count: inv.count(id) }));
    this.hud.setHotbar(entries, Math.max(0, list.indexOf(inv.held)));
  }

  private updateHud(now: number, sim: Sim, p: PlayerState): void {
    this.frames++;
    if (now - this.hudT < 100) return;
    this.hudT = now;
    const onShip = sim.getShip(p.mounted || p.groundShip);
    const mounted = p.mounted ? sim.getShip(p.mounted) : undefined;
    const speed = onShip ? onShip.speed : Math.hypot(p.vx, p.vz);
    this.hud.setStatus(speed * KNOTS, p.yaw, p.x, p.y, p.z);
    this.hud.setJumpMode(!!mounted || !!p.rope);
    const inv = sim.inventoryOf(p);
    const wgt = inv.effectiveWeight();
    this.hud.setWeight(`짐 ${wgt.toFixed(1)} kg · 속도 ${Math.round(inv.speedMul() * 100)}%`, wgt > CONFIG.inventory.comfort);
    this.syncHotbar(inv);
    const rigged = mounted ?? (p.rope ? sim.getShip(p.rope) : undefined);
    if (rigged) {
      const w = sim.wind();
      const h = headingOf(rigged.q);
      // 선수 방향·우현 방향 성분으로 화면 속 화살표 각도를 만든다 (위 = 순풍)
      const fx = -Math.sin(h), fz = -Math.cos(h);
      const rx = Math.cos(h), rz = -Math.sin(h);
      const along = w.x * fx + w.z * fz;
      const across = w.x * rx + w.z * rz;
      // 지금 돛 각도로 받는 앞쪽 힘을, 가장 잘 받는 경우(약 0.8·k·V²)에 견준 효율
      const sp = CONFIG.ship.windSpeed, sf = SAIL_TMP;
      sailForce(CONFIG.ship.sail, 1, 1, rigged.sailTrim, w.x * sp, w.z * sp, rigged.vx, rigged.vz, fx, fz, rx, rz, sf);
      const eff = Math.max(0, Math.min(1, (sf[0] * fx + sf[1] * fz) / (CONFIG.ship.sail.k * sp * sp * 0.8)));
      this.hud.setShip(true, rigged.sailSet, eff, Math.atan2(across, along), rigged.sailTrim, rigged.steer, rigged.rudders.length > 0);
    } else this.hud.setShip(false);
  }
}
