/**
 * Game — 클라이언트 본체. 시뮬레이션(Sim)을 고정 틱으로 돌리고, 렌더링·입력·HUD·세이브·메뉴를 엮는다.
 * 상태: menu → loading → ready → playing ⇄ paused
 */
import * as THREE from 'three';
import { BLOCK_INFO } from '../shared/blocks';
import { FACING_NAME_SHIP, FACING_NAME_WORLD, facingOf, useKind } from '../shared/blockmodels';
import { CONFIG } from '../shared/config';
import { TICK_DT } from '../shared/constants';
import { ITEMS, type Inventory } from '../shared/items';
import { MATERIAL, damagePerSecond, type ToolNeed } from '../shared/materials';
import { headingOf } from '../shared/math3d';
import { emptyInput, inWater, type PlayerInput, type PlayerState } from '../shared/player';
import { Sim, type Target } from '../shared/sim';
import { ChunkManager } from './chunkManager';
import { GameRenderer } from './renderer';
import { Hud } from './hud';
import { InventoryUi } from './inventoryUi';
import { Controls, KeyboardMouseInput, TouchInput, type InputHost } from './input';
import { SaveStore } from './save';
import { ShipViews } from './shipView';

type State = 'menu' | 'loading' | 'ready' | 'playing' | 'paused' | 'inv';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const SCREENS = ['scrTitle', 'scrNew', 'scrLoad', 'scrPause', 'scrHow', 'scrInv'];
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
    this.invUi = new InventoryUi(() => (this.hotSig = ''));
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
    if (useKind(t.id) === 'helm') {
      if (p.mounted) {
        this.controls.dismount = true;
        return;
      }
      p.fly = false;
      const r = sim.interactHelm(p, t);
      this.hud.toast(r.text, r.type === 'failed' ? 'warn' : 'good');
      if (r.type === 'mounted') this.hud.toast(this.touchMode ? '왼쪽 스틱: 위·아래 = 돛 조절, 좌·우 = 방향타' : 'W·S 돛 조절 / A·D 방향타 / E 내리기');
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
  }

  private async boot(): Promise<void> {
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
    const sim = Sim.restore(saved.snapshot);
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

    // 카메라 (보간)
    const ex = p.px + (p.x - p.px) * alpha;
    const ey = p.py + (p.y - p.py) * alpha + C.eye;
    const ez = p.pz + (p.z - p.pz) * alpha;
    this.gl.placeCamera(ex, ey, ez, p.yaw, p.pitch, this.controls.sprint && playing);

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

    if (playing) this.interact(dt, ex, ey, ez);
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
    const p = this.player!;
    const inv = sim.inventoryOf(p);
    const body = t.kind === 'ship' ? t.ship!.body : sim.world;
    let dmg = body.getDamage(t.x, t.y, t.z);
    const m = MATERIAL[t.id];

    // 채굴: 누르고 있는 동안 일을 한다. 피해는 블록에 저장되어 멈춰도 사라지지 않는다
    if (this.controls.mining && m) {
      const yieldInfo = m.yield;
      const r = sim.workTarget(p, t, dt);
      dmg = r.damage;
      if (r.broken && yieldInfo) {
        this.hud.toast(`+ ${ITEMS[yieldInfo[0]].name} ×${yieldInfo[1]}`, 'good');
        this.hotSig = '';
      } else if (r.blocked && performance.now() - this.fullToastAt > 3000) {
        this.fullToastAt = performance.now();
        this.hud.toast('더 담을 수 없다. 가방을 비우거나 무게를 줄이세요 (I)', 'warn');
      }
    }
    this.hud.setMine(Math.min(1, dmg));
    this.hud.setTarget(this.describeTarget(t, inv, dmg));
  }

  /** 방향 블록이 보는 쪽: 배 위에서는 선수·우현·선미·좌현, 땅 위에서는 동서남북 */
  private facingText(id: number, onShip: boolean): string {
    const f = facingOf(id);
    return onShip ? `${FACING_NAME_SHIP[f]} 방향` : `${FACING_NAME_WORLD[f]}쪽`;
  }

  /** 조준한 블록 설명: 이름, 누적 피해, 필요 도구와 지금 도구로 남은 시간 */
  private describeTarget(t: Target, inv: Inventory, dmg: number): string {
    if (useKind(t.id) === 'helm') return `조타륜 (${this.facingText(t.id, t.kind === 'ship')}) — ${this.touchMode ? '놓기' : '우클릭'}으로 잡기`;
    const m = MATERIAL[t.id];
    const name = BLOCK_INFO[t.id].name;
    if (!m) return name;
    const tool = inv.tool();
    const rate = damagePerSecond(t.id, tool.cls, tool.quality);
    const left = (1 - Math.min(1, dmg)) / rate;
    const hurt = dmg > 0.005 ? ` · 피해 ${Math.round(dmg * 100)}%` : '';
    return `${name}${hurt}\n${NEED_NAME[m.tool]} · 남은 시간 ${fmtTime(left)}`;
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
    this.hud.setJumpMode(!!mounted);
    const inv = sim.inventoryOf(p);
    const wgt = inv.effectiveWeight();
    this.hud.setWeight(`짐 ${wgt.toFixed(1)} kg · 속도 ${Math.round(inv.speedMul() * 100)}%`, wgt > CONFIG.inventory.comfort);
    this.syncHotbar(inv);
    if (mounted) {
      const w = sim.wind();
      const h = headingOf(mounted.q);
      // 선수 방향·우현 방향 성분으로 화면 속 화살표 각도를 만든다 (위 = 순풍)
      const fx = -Math.sin(h), fz = -Math.cos(h);
      const rx = Math.cos(h), rz = -Math.sin(h);
      const along = w.x * fx + w.z * fz;
      const across = w.x * rx + w.z * rz;
      this.hud.setShip(true, mounted.throttle, 0.35 + 0.65 * (0.5 + 0.5 * along), Math.atan2(across, along));
    } else this.hud.setShip(false);
  }
}
