/**
 * 입력
 *  Controls           — 키보드·마우스·터치 입력을 한곳에 모은 상태. 게임 로직은 이것만 읽는다.
 *  KeyboardMouseInput — PC 조작 (포인터 잠금 마우스 시점)
 *  TouchInput         — 모바일 조작: 왼쪽 이동 조이스틱(TouchStick) + 오른쪽 화면 드래그 시점 + 버튼
 *
 * 터치 시점은 조이스틱이 아니라 드래그다. 손가락이 움직인 만큼 곧바로 돌아서(속도가 아니라 변위) 정밀하게 조준할 수 있고,
 * 캐기·놓기·점프 버튼을 누른 손가락을 끌어도 시점이 돈다. 버튼을 누른 채 다른 손가락으로 오른쪽 화면을 끌어도 된다.
 */
import { TouchStick, type StickMode } from './touchStick';
import { CONFIG } from '../../shared/core/config';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const $ = (id: string) => document.getElementById(id) as HTMLElement;

export class Controls {
  keys: Record<string, boolean> = {};
  mouseMine = false;
  moveX = 0;
  moveY = 0; // 이동 스틱 (-1~1, 위가 +)
  /** 달리기 토글 (터치 버튼): 켜 두면 계속 달린다 */
  sprintToggle = false;
  /** 웅크리기 토글 (조이스틱 두 번 탭) */
  sneakToggle = false;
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
    this.jumpButton = this.mineButton = false;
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
    return !!(this.keys.ShiftLeft || this.keys.ShiftRight || this.sprintToggle);
  }
  get sneak(): boolean {
    return !!(this.keys.KeyC || this.keys.ControlLeft || this.sneakToggle);
  }
  get jump(): boolean {
    return !!(this.keys.Space || this.jumpButton);
  }
  get down(): boolean {
    return !!(this.keys.KeyC || this.keys.ControlLeft || this.sneakToggle);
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
  /** 터치 조작 방식: 'cross' 는 화면 가운데 십자선, 'touch' 는 누른 곳을 조준한다 */
  readonly touchScheme: 'cross' | 'touch';
  /** 터치 방식: 화면 좌표(-1~1)를 조준점으로 삼고 그곳에 닿는 것이 생명체인지 알려 준다 */
  aimAt(nx: number, ny: number): { foe: boolean; ranged: boolean };
  /** 터치 방식: 손을 뗐다 (휘두름이 끝날 때까지 조준 방향을 잠깐 유지한다) */
  releaseAim(): void;
  /** 시점 회전 (라디안) */
  turn(dYaw: number, dPitch: number): void;
  place(): void;
  eat(): void;
  throwHeld(): void;
  stopDrinking(): void;
  crewCommand(kind: 'sails' | 'anchor' | 'row' | 'goto' | 'halt' | 'fire', hotkey?: boolean): void;
  pause(): void;
  dismount(): void;
  selectSlot(i: number): void;
  cycleSlot(d: number): void;
  toggleHand(): void;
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
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return; // 검색창에 글자를 치는 중에는 조작 키가 아니다
      c.keys[e.code] = true;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      const m = /^Digit([1-8])$/.exec(e.code);
      if (m) game.selectSlot(Number(m[1]) - 1);
      if (e.code === 'KeyT' && !e.repeat) game.toggleHand();
      if (e.code === 'KeyF' && !e.repeat) c.flyToggle = true;
      if (e.code === 'KeyR' && !e.repeat) game.eat();
      if (e.code === 'KeyQ' && !e.repeat) game.throwHeld();
      if (!e.repeat) {
        if (e.code === 'KeyV') game.crewCommand('sails', true);
        else if (e.code === 'KeyX') game.crewCommand('anchor', true);
        else if (e.code === 'KeyC') game.crewCommand('row', true);
        else if (e.code === 'KeyG') game.crewCommand('goto', true);
        else if (e.code === 'KeyB') game.crewCommand('halt', true);
        else if (e.code === 'KeyZ') game.crewCommand('fire', true);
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

export class TouchInput {
  static isTouchDevice(): boolean {
    return matchMedia('(pointer: coarse)').matches;
  }

  enabled = false;
  private stick: TouchStick | null = null;
  private stickMode: StickMode = 'fixed';

  /** 설정: 조이스틱 고정 또는 따라가기 */
  setStickMode(m: StickMode): void {
    this.stickMode = m;
    this.stick?.setMode(m);
  }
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
    this.stick = new TouchStick($('zoneL'), CONFIG.touch.joystickSize, CONFIG.touch.joystickColor);
    this.stick.setMode(this.stickMode);
    this.stick.onDoubleTap = () => {
      c.sneakToggle = !c.sneakToggle;
    };
    window.addEventListener('blur', () => this.releaseAll());
    window.addEventListener('orientationchange', () => this.releaseAll());

    const press = (id: string, on: boolean) => $(id).classList.toggle('on', on);

    // 오른쪽 화면: 누르고 끌면 그만큼 시점이 돈다
    this.wireAimZone($('zoneR'));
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
    // 달리기 토글: 한 번 누르면 켜지고 다시 누르면 꺼진다
    $('bSprint').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      c.sprintToggle = !c.sprintToggle;
      $('bSprint').classList.toggle('on', c.sprintToggle);
    });
    // 놓기: 가볍게 탭하면 동작하고, 끌면 시점만 돈다 (끌려다가 블록이 놓이는 일이 없게 뗄 때 판정)
    this.finger($('bPlace'), {
      down: () => press('bPlace', true),
      up: (moved) => {
        press('bPlace', false);
        if (moved <= CONFIG.touch.tapMaxMove && game.isPlaying) game.place();
      },
    });

  }

  /**
   * 터치 방식의 화면 조작 (마인크래프트 BE 와 비슷): 누른 곳으로 조준하고 끌면 시점이 돌며 조준점도 손가락을 따라간다.
   * 블록(또는 허공): 짧게 누르면 놓기·사용, 꾹 누르면 휘두르기(캐기).
   * 생명체: 짧게 누르면 공격, 꾹 누르면 상호작용.
   * 십자선 방식에서는 시점 드래그만 한다.
   */
  private wireAimZone(zone: HTMLElement): void {
    const game = this.game, c = game.controls;
    const marker = $('touchAim');
    let state: 'none' | 'pending' | 'hold' | 'drag' = 'none';
    let foe = false, ranged = false;
    let timer = 0;
    let lastX = 0, lastY = 0;
    const aim = (x: number, y: number) => {
      lastX = x;
      lastY = y;
      marker.style.transform = `translate(${x}px, ${y}px)`;
      return game.aimAt((x / innerWidth) * 2 - 1, -((y / innerHeight) * 2 - 1));
    };
    this.finger(zone, {
      down: (x, y) => {
        if (game.touchScheme !== 'touch' || !game.isPlaying) return;
        state = 'pending';
        marker.classList.add('show');
        ({ foe, ranged } = aim(x, y));
        timer = window.setTimeout(() => {
          if (state !== 'pending') return;
          state = 'hold';
          ({ foe, ranged } = aim(lastX, lastY));
          if (foe) game.place();
          else {
            c.mineButton = true;
            c.attackEdge = true;
          }
        }, CONFIG.touch.holdMs);
      },
      move: (x, y, moved) => {
        if (state === 'none') return;
        if (state === 'pending' && moved > CONFIG.touch.tapMaxMove) {
          state = 'drag';
          clearTimeout(timer);
        }
        const r = aim(x, y);
        if (state !== 'hold') ({ foe, ranged } = r);
      },
      up: () => {
        clearTimeout(timer);
        const was = state;
        state = 'none';
        marker.classList.remove('show');
        c.mineButton = false;
        if (was === 'pending' && game.isPlaying) {
          if (foe || ranged) c.attackEdge = true;
          else game.place();
        }
        if (was !== 'none') game.releaseAim();
      },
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
  private finger(el: HTMLElement, hooks: { down?: (x: number, y: number) => void; move?: (x: number, y: number, moved: number) => void; up?: (moved: number) => void }): void {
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
      hooks.down?.(e.clientX, e.clientY);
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
        hooks.move?.(f.x, f.y, f.moved);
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

  setStickVisible(on: boolean): void {
    this.stick?.setVisible(on);
  }

  /** 이동 조이스틱의 값을 Controls 로 옮긴다 (프레임마다) */
  poll(): void {
    const st = this.stick;
    if (!st) return;
    const c = this.game.controls;
    c.moveX = st.x;
    c.moveY = st.y;
  }

  /** 화면 전환·창 전환 때: 잡고 있던 조이스틱과 모든 손가락을 놓는다 */
  releaseAll(): void {
    this.stick?.release();
    this.game.controls.moveX = this.game.controls.moveY = 0;
    for (const h of this.fingers) h.end();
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
