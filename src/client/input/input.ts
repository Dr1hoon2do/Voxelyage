/**
 * 입력
 *  Controls           — 키보드·마우스·터치 입력을 한곳에 모은 상태. 게임 로직은 이것만 읽는다.
 *  KeyboardMouseInput — PC 조작 (포인터 잠금 마우스 시점)
 *  TouchInput         — 모바일 조작: 왼쪽 이동 조이스틱(nipplejs) + 오른쪽 화면 드래그 시점 + 버튼
 *
 * 터치 시점은 조이스틱이 아니라 드래그다. 손가락이 움직인 만큼 곧바로 돌아서(속도가 아니라 변위) 정밀하게 조준할 수 있고,
 * 캐기·놓기·점프 버튼을 누른 손가락을 끌어도 시점이 돈다. 버튼을 누른 채 다른 손가락으로 오른쪽 화면을 끌어도 된다.
 */
import nipplejs from 'nipplejs';
import type { JoystickManager, JoystickOutputData } from 'nipplejs/types/index';
import { CONFIG } from '../../shared/core/config';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const $ = (id: string) => document.getElementById(id) as HTMLElement;

export class Controls {
  keys: Record<string, boolean> = {};
  mouseMine = false;
  moveX = 0;
  moveY = 0; // 이동 스틱 (-1~1, 위가 +)
  stickSprint = false;
  jumpButton = false;
  mineButton = false;
  flyToggle = false; // 일회성
  dismount = false; // 일회성
  /** 상호작용(줍기) 버튼을 눌렀다 (일회성) */
  use = false;
  /** 공격 버튼을 막 눌렀다 (일회성): 짧게 눌러도 한 번은 휘두른다 */
  attackEdge = false;

  resetTouch(): void {
    this.moveX = this.moveY = 0;
    this.stickSprint = this.jumpButton = this.mineButton = false;
  }
  clearKeys(): void {
    this.keys = {};
    this.mouseMine = false;
  }
  get forward(): number {
    const k = this.keys;
    return clamp((k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0) + this.moveY, -1, 1);
  }
  get strafe(): number {
    const k = this.keys;
    return clamp((k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) + this.moveX, -1, 1);
  }
  get sprint(): boolean {
    return !!(this.keys.ShiftLeft || this.keys.ShiftRight || this.stickSprint);
  }
  get jump(): boolean {
    return !!(this.keys.Space || this.jumpButton);
  }
  get down(): boolean {
    return !!(this.keys.KeyC || this.keys.ControlLeft);
  }
  get mining(): boolean {
    return this.mouseMine || this.mineButton;
  }
}

/** 입력 계층이 게임에 요구하는 것들 */
export interface InputHost {
  canvas: HTMLCanvasElement;
  controls: Controls;
  readonly isPlaying: boolean;
  readonly touchMode: boolean;
  /** 사용자가 정한 시점 감도 배율 (1 = 기본) */
  readonly lookScale: number;
  /** 시점 회전 (라디안) */
  turn(dYaw: number, dPitch: number): void;
  place(): void;
  eat(): void;
  throwHeld(): void;
  stopDrinking(): void;
  crewCommand(kind: 'sails' | 'anchor' | 'row' | 'goto' | 'halt' | 'fire'): void;
  pause(): void;
  dismount(): void;
  selectSlot(i: number): void;
  cycleSlot(d: number): void;
  setTouchMode(on: boolean): void;
  toast(text: string, kind?: string): void;
}

export class KeyboardMouseInput {
  locked = false;

  constructor(private readonly game: InputHost) {
    const c = game.controls;
    const canvas = game.canvas;
    window.addEventListener('keydown', (e) => {
      if (!game.isPlaying) return;
      c.keys[e.code] = true;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      const m = /^Digit([1-9])$/.exec(e.code);
      if (m) game.selectSlot(Number(m[1]) - 1);
      if (e.code === 'KeyF' && !e.repeat) c.flyToggle = true;
      if (e.code === 'KeyR' && !e.repeat) game.eat();
      if (e.code === 'KeyQ' && !e.repeat) game.throwHeld();
      if (!e.repeat) {
        if (e.code === 'KeyV') game.crewCommand('sails');
        else if (e.code === 'KeyX') game.crewCommand('anchor');
        else if (e.code === 'KeyC') game.crewCommand('row');
        else if (e.code === 'KeyG') game.crewCommand('goto');
        else if (e.code === 'KeyB') game.crewCommand('halt');
        else if (e.code === 'KeyZ') game.crewCommand('fire');
      }
      if (e.code === 'KeyE' && !e.repeat) {
        c.dismount = true;
        c.use = true;
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyR') game.stopDrinking();
      c.keys[e.code] = false;
    });
    window.addEventListener('blur', () => c.clearKeys());
    window.addEventListener('mousemove', (e) => {
      if (!game.isPlaying || !this.locked) return;
      const s = CONFIG.player.mouseSensitivity * game.lookScale;
      game.turn(-e.movementX * s, -e.movementY * s);
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!game.isPlaying || game.touchMode) return;
      if (e.button === 0) {
        c.mouseMine = true;
        c.attackEdge = true;
      } else if (e.button === 2) game.place();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) c.mouseMine = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener(
      'wheel',
      (e) => {
        if (game.isPlaying && !game.touchMode) game.cycleSlot(e.deltaY > 0 ? 1 : -1);
      },
      { passive: true },
    );
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked && game.isPlaying && !game.touchMode) game.pause();
    });
  }

  lock(): void {
    try {
      const r = this.game.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch(() => {});
    } catch {
      /* 무시 */
    }
  }
}

/** 한 손가락의 추적 상태 */
interface Finger {
  id: number | null;
  x: number;
  y: number;
  /** 누른 뒤 손가락이 움직인 총 거리(px): 가볍게 탭했는지 끌었는지 구분한다 */
  moved: number;
}

interface Stick {
  zoneId: string;
  mgr: JoystickManager | null;
  active: boolean;
  fingers: Set<number>;
  rebuilt: number;
}

export class TouchInput {
  static isTouchDevice(): boolean {
    return matchMedia('(pointer: coarse)').matches;
  }

  enabled = false;
  private stick: Stick | null = null;
  /** 시점 드래그를 받는 손가락들(오른쪽 영역과 버튼들). releaseAll 에서 한꺼번에 놓는다 */
  private readonly fingers: { f: Finger; end: () => void }[] = [];

  constructor(private readonly game: InputHost) {}

  /** 터치 조작 켜기 (터치 기기면 시작 시, 아니면 첫 터치 때) */
  enable(): void {
    if (this.enabled) return;
    this.enabled = true;
    const game = this.game;
    const c = game.controls;
    game.setTouchMode(true);
    this.stick = this.makeStick('zoneL');
    this.watchFingers();

    const press = (id: string, on: boolean) => $(id).classList.toggle('on', on);

    // 오른쪽 화면: 누르고 끌면 그만큼 시점이 돈다
    this.finger($('zoneR'), {});
    // 휘두르기: 누를 때마다 한 번 내려치고, 누르고 있으면 이어서 휘두른다. 누른 채 끌면 시점도 돈다
    this.finger($('bMine'), {
      down: () => {
        press('bMine', true);
        c.mineButton = true;
        c.attackEdge = true;
      },
      up: () => {
        press('bMine', false);
        c.mineButton = false;
      },
    });
    // 줍기: 가까운 바닥 아이템이 있을 때만 보인다. 탭하면 줍는다 (끌면 시점)
    this.finger($('bUse'), {
      down: () => press('bUse', true),
      up: (moved) => {
        press('bUse', false);
        if (moved <= CONFIG.touch.tapMaxMove && game.isPlaying) c.use = true;
      },
    });
    // 점프 / 내리기(조타륜을 잡고 있을 때): 누르는 즉시. 누른 채 끌면 시점이 돈다
    this.finger($('bJump'), {
      down: () => {
        press('bJump', true);
        if ($('bJump').dataset.mode === 'dismount') c.dismount = true;
        else c.jumpButton = true;
      },
      up: () => {
        press('bJump', false);
        c.jumpButton = false;
      },
    });
    // 놓기: 가볍게 탭하면 동작하고, 끌면 시점만 돈다 (끌려다가 블록이 놓이는 일이 없게 뗄 때 판정)
    this.finger($('bPlace'), {
      down: () => press('bPlace', true),
      up: (moved) => {
        press('bPlace', false);
        if (moved <= CONFIG.touch.tapMaxMove && game.isPlaying) game.place();
      },
    });

    const tap = (id: string, fn: () => void) =>
      $(id).addEventListener('pointerdown', (e) => {
        e.preventDefault();
        fn();
      });
    tap('btnPause', () => {
      if (game.isPlaying) game.pause();
    });
  }

  /** 시점 회전 (손가락이 움직인 픽셀 → 라디안) */
  private look(dx: number, dy: number): void {
    if (!this.game.isPlaying) return;
    const s = CONFIG.touch.dragSensitivity * this.game.lookScale;
    this.game.turn(-dx * s, -dy * s);
  }

  /**
   * el 을 누른 손가락 하나를 추적한다. 포인터를 붙잡아(pointer capture) 요소 밖으로 끌어도 계속 따라오고,
   * 움직임은 합쳐진(coalesced) 이벤트까지 모두 반영해 빠른 드래그에서도 정밀하다.
   * 한 요소에는 손가락 하나만 붙는다. 서로 다른 요소(버튼+오른쪽 영역)는 각자 손가락을 따로 가진다.
   */
  private finger(el: HTMLElement, hooks: { down?: () => void; up?: (moved: number) => void }): void {
    const f: Finger = { id: null, x: 0, y: 0, moved: 0 };
    const end = () => {
      if (f.id === null) return;
      const moved = f.moved;
      f.id = null;
      hooks.up?.(moved);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (f.id !== null) return;
      f.id = e.pointerId;
      f.x = e.clientX;
      f.y = e.clientY;
      f.moved = 0;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* 무시 */
      }
      hooks.down?.();
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== f.id) return;
      const evs = e.getCoalescedEvents?.() ?? [];
      for (const ev of evs.length ? evs : [e]) {
        const dx = ev.clientX - f.x, dy = ev.clientY - f.y;
        f.x = ev.clientX;
        f.y = ev.clientY;
        f.moved += Math.abs(dx) + Math.abs(dy);
        this.look(dx, dy);
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId === f.id) end();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    this.fingers.push({ f, end });
  }

  /* ---- 이동 조이스틱 ----
     nipplejs 는 손가락을 뗐다는 신호(end)를 받아야 조이스틱을 지운다. 그 신호를 놓치면
     (화면 가장자리로 손가락이 빠짐, 시스템 제스처가 터치를 취소함 등) 조이스틱이 화면에 남아 새 조이스틱도 안 생긴다.
     그래서 손가락을 직접 추적해, 손가락이 없는데 조이스틱이 남아 있으면 강제로 놓고 새로 만든다. */
  private makeStick(zoneId: string): Stick {
    const st: Stick = { zoneId, mgr: null, active: false, fingers: new Set(), rebuilt: 0 };
    this.createManager(st);
    return st;
  }

  private createManager(st: Stick): void {
    const t = CONFIG.touch;
    const c = this.game.controls;
    const half = t.joystickSize / 2;
    const mgr = nipplejs.create({
      zone: $(st.zoneId),
      mode: 'dynamic',
      color: t.joystickColor,
      size: t.joystickSize,
      fadeTime: 120,
      multitouch: true,
      maxNumberOfNipples: 1,
      dynamicPage: true,
    });
    const vec = (d: JoystickOutputData | undefined) => {
      const r = d?.angle ? d.angle.radian : 0;
      const k = clamp((d?.distance || 0) / half, 0, 1);
      return { x: Math.cos(r) * k, y: Math.sin(r) * k, k };
    };
    mgr.on('start', () => {
      st.active = true;
    });
    mgr.on('move', (_e, d) => {
      st.active = true;
      const v = vec(d);
      c.moveX = v.x;
      c.moveY = v.y;
      c.stickSprint = v.k > t.sprintAt;
    });
    mgr.on('end', () => {
      st.active = false;
      this.zero();
    });
    st.mgr = mgr;
  }

  private zero(): void {
    const c = this.game.controls;
    c.moveX = c.moveY = 0;
    c.stickSprint = false;
  }

  /** 조이스틱을 강제로 놓는다: 입력 0, 화면에 남은 조이스틱 제거, 관리자를 새로 만든다 */
  private releaseStick(st: Stick): void {
    this.zero();
    st.active = false;
    st.fingers.clear();
    st.rebuilt++;
    try {
      st.mgr?.destroy();
    } catch {
      /* 무시 */
    }
    this.createManager(st);
  }

  /** 화면 전환·창 전환 때: 잡고 있던 조이스틱과 모든 손가락을 놓는다 */
  releaseAll(): void {
    const st = this.stick;
    if (st && (st.active || st.fingers.size)) this.releaseStick(st);
    for (const h of this.fingers) h.end();
  }

  private watchFingers(): void {
    const st = this.stick!;
    const zone = $(st.zoneId);
    const inZone = (el: EventTarget | null) => el === zone || (el instanceof Node && zone.contains(el));
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'mouse') return;
        if (inZone(e.target)) st.fingers.add(e.pointerId);
      },
      true,
    );
    const lift = (e: PointerEvent) => {
      if (!st.fingers.delete(e.pointerId) || st.fingers.size) return;
      setTimeout(() => {
        if (st.active && !st.fingers.size) this.releaseStick(st);
      }, 80);
    };
    window.addEventListener('pointerup', lift, true);
    window.addEventListener('pointercancel', lift, true);
    const allUp = (e: TouchEvent) => {
      if (e.touches && e.touches.length === 0)
        setTimeout(() => {
          if (st.active) this.releaseStick(st);
          else st.fingers.clear();
        }, 80);
    };
    window.addEventListener('touchend', allUp, true);
    window.addEventListener('touchcancel', allUp, true);
    window.addEventListener('blur', () => this.releaseAll());
    window.addEventListener('orientationchange', () => this.releaseAll());
  }

  /** 전체 화면 + 가로 고정 시도 (지원하는 브라우저에서만) */
  requestImmersive(): void {
    try {
      const de = document.documentElement;
      if (de.requestFullscreen && !document.fullscreenElement) de.requestFullscreen().catch(() => {});
    } catch {
      /* 무시 */
    }
    try {
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      o?.lock?.('landscape').catch(() => {});
    } catch {
      /* 무시 */
    }
  }
}
