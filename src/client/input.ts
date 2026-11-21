/**
 * 입력 (대구멍 강하의 input.js 를 TypeScript 로 옮겼다)
 *  Controls           — 키보드·마우스·터치 입력을 한곳에 모은 상태. 게임 로직은 이것만 읽는다.
 *  KeyboardMouseInput — PC 조작 (포인터 잠금 마우스 시점)
 *  TouchInput         — 모바일 조작 (nipplejs 조이스틱 2개 + 버튼)
 */
import nipplejs from 'nipplejs';
import type { JoystickManager, JoystickOutputData } from 'nipplejs/types/index';
import { CONFIG } from '../shared/config';
import { HOTBAR } from '../shared/blocks';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const $ = (id: string) => document.getElementById(id) as HTMLElement;

export class Controls {
  keys: Record<string, boolean> = {};
  mouseMine = false;
  moveX = 0;
  moveY = 0; // 이동 스틱 (-1~1, 위가 +)
  lookX = 0;
  lookY = 0; // 시점 스틱 (회전 속도 비율)
  stickSprint = false;
  jumpButton = false;
  mineButton = false;
  flyToggle = false; // 일회성
  dismount = false; // 일회성

  resetTouch(): void {
    this.moveX = this.moveY = this.lookX = this.lookY = 0;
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
  /** 시점 회전 (라디안) */
  turn(dYaw: number, dPitch: number): void;
  place(): void;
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
      if (m && Number(m[1]) <= HOTBAR.length) game.selectSlot(Number(m[1]) - 1);
      if (e.code === 'KeyF' && !e.repeat) c.flyToggle = true;
      if (e.code === 'KeyE' && !e.repeat) c.dismount = true;
    });
    window.addEventListener('keyup', (e) => {
      c.keys[e.code] = false;
    });
    window.addEventListener('blur', () => c.clearKeys());
    window.addEventListener('mousemove', (e) => {
      if (!game.isPlaying || !this.locked) return;
      const s = CONFIG.player.mouseSensitivity;
      game.turn(-e.movementX * s, -e.movementY * s);
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!game.isPlaying || game.touchMode) return;
      if (e.button === 0) c.mouseMine = true;
      else if (e.button === 2) game.place();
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

interface Stick {
  zoneId: string;
  kind: 'move' | 'look';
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
  private sticks: Stick[] = [];
  private mineDrag = { id: null as number | null, x: 0, y: 0 };

  constructor(private readonly game: InputHost) {}

  /** 터치 조작 켜기 (터치 기기면 시작 시, 아니면 첫 터치 때) */
  enable(): void {
    if (this.enabled) return;
    this.enabled = true;
    const game = this.game;
    const c = game.controls;
    game.setTouchMode(true);
    this.sticks = [this.makeStick('zoneL', 'move'), this.makeStick('zoneR', 'look')];
    this.watchFingers();

    const hold = (id: string, on: () => void, off: () => void) => {
      const b = $(id);
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          b.setPointerCapture(e.pointerId);
        } catch {
          /* 무시 */
        }
        b.classList.add('on');
        on();
      });
      const up = () => {
        b.classList.remove('on');
        off();
      };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
    };
    const tap = (id: string, fn: () => void) =>
      $(id).addEventListener('pointerdown', (e) => {
        e.preventDefault();
        fn();
      });
    // 점프 버튼은 조타륜을 잡고 있을 땐 '내리기'(data-mode=dismount)
    hold('bJump', () => {
      if ($('bJump').dataset.mode === 'dismount') c.dismount = true;
      else c.jumpButton = true;
    }, () => {
      c.jumpButton = false;
    });
    this.bindMineDrag();
    tap('bPlace', () => {
      if (game.isPlaying) game.place();
    });
    tap('btnPause', () => {
      if (game.isPlaying) game.pause();
    });
  }

  /* ---- 캐기 버튼: 누르면 채굴, 누른 채 끌면 그만큼 시점이 돈다 ---- */
  private bindMineDrag(): void {
    const game = this.game;
    const c = game.controls;
    const b = $('bMine');
    const d = this.mineDrag;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (d.id !== null) return;
      d.id = e.pointerId;
      d.x = e.clientX;
      d.y = e.clientY;
      try {
        b.setPointerCapture(e.pointerId);
      } catch {
        /* 무시 */
      }
      b.classList.add('on');
      c.mineButton = true;
    });
    b.addEventListener('pointermove', (e) => {
      if (e.pointerId !== d.id) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      if (game.isPlaying) {
        const s = CONFIG.touch.dragSensitivity;
        game.turn(-dx * s, -dy * s);
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId === d.id) this.endMineDrag();
    };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('lostpointercapture', up);
  }

  private endMineDrag(): void {
    this.mineDrag.id = null;
    this.game.controls.mineButton = false;
    $('bMine').classList.remove('on');
  }

  /* ---- 조이스틱 ----
     nipplejs 는 손가락을 뗐다는 신호(end)를 받아야 조이스틱을 지운다. 그 신호를 놓치면
     (화면 가장자리로 손가락이 빠짐, 시스템 제스처가 터치를 취소함 등) 조이스틱이 화면에 남아 새 조이스틱도 안 생긴다.
     그래서 손가락을 직접 추적해, 손가락이 없는데 조이스틱이 남아 있으면 강제로 놓고 새로 만든다. */
  private makeStick(zoneId: string, kind: 'move' | 'look'): Stick {
    const st: Stick = { zoneId, kind, mgr: null, active: false, fingers: new Set(), rebuilt: 0 };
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
      if (st.kind === 'move') {
        c.moveX = v.x;
        c.moveY = v.y;
        c.stickSprint = v.k > t.sprintAt;
      } else {
        const g = v.k ? Math.pow(v.k, t.lookCurve) / v.k : 0;
        c.lookX = v.x * g;
        c.lookY = v.y * g;
      }
    });
    mgr.on('end', () => {
      st.active = false;
      this.zero(st);
    });
    st.mgr = mgr;
  }

  private zero(st: Stick): void {
    const c = this.game.controls;
    if (st.kind === 'move') {
      c.moveX = c.moveY = 0;
      c.stickSprint = false;
    } else c.lookX = c.lookY = 0;
  }

  /** 조이스틱을 강제로 놓는다: 입력 0, 화면에 남은 조이스틱 제거, 관리자를 새로 만든다 */
  private releaseStick(st: Stick): void {
    this.zero(st);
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

  /** 화면 전환·창 전환 때: 잡고 있던 조이스틱을 모두 놓는다 */
  releaseAll(): void {
    for (const st of this.sticks) if (st.active || st.fingers.size) this.releaseStick(st);
    this.endMineDrag();
  }

  private watchFingers(): void {
    const inZone = (st: Stick, el: EventTarget | null) => {
      const z = $(st.zoneId);
      return el === z || !!(z.contains && el instanceof Node && z.contains(el));
    };
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'mouse') return;
        for (const st of this.sticks) if (inZone(st, e.target)) st.fingers.add(e.pointerId);
      },
      true,
    );
    const lift = (e: PointerEvent) => {
      for (const st of this.sticks) {
        if (!st.fingers.delete(e.pointerId) || st.fingers.size) continue;
        setTimeout(() => {
          if (st.active && !st.fingers.size) this.releaseStick(st);
        }, 80);
      }
    };
    window.addEventListener('pointerup', lift, true);
    window.addEventListener('pointercancel', lift, true);
    const allUp = (e: TouchEvent) => {
      if (e.touches && e.touches.length === 0)
        setTimeout(() => {
          for (const st of this.sticks) if (st.active) this.releaseStick(st);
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
