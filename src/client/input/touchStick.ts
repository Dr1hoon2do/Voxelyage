/**
 * 이동 조이스틱 (터치). 영역 안 아무 데나 누르면 그 자리에 스틱이 생기고, 끌면 방향과 세기(0~1)가 정해진다.
 * 손가락 하나만 번호(pointerId)로 추적하고, 놓음·취소·포인터 잃음·화면 이탈 어느 것으로든 반드시 풀린다.
 * 놓자마자 다시 눌러도 바로 새 스틱이 생긴다 (이전 손가락의 놓음 신호를 기다리지 않는다).
 */
export type StickMode = 'fixed' | 'follow';

export class TouchStick {
  /** -1~1, 오른쪽 +, 위 + */
  x = 0;
  y = 0;
  /** 0~1 */
  strength = 0;

  /** fixed: 화면의 정해진 자리에 늘 보이고, follow: 누른 자리에 생기고 손가락을 따라온다 */
  private mode: StickMode = 'fixed';
  private id: number | null = null;
  /** 지금 화면에 닿아 있는 손가락들 (놓음 신호를 놓친 손가락을 알아내려고) */
  private readonly alive = new Set<number>();
  private ox = 0;
  private oy = 0;
  /** 스틱 영역을 두 번 빠르게 탭했다 */
  onDoubleTap: (() => void) | null = null;
  private downAt = 0;
  private downX = 0;
  private downY = 0;
  private lastTapAt = 0;
  private readonly base = document.createElement('div');
  private readonly knob = document.createElement('div');

  constructor(
    private readonly zone: HTMLElement,
    private readonly size = 120,
    color = '#f0bd62',
    /** 세기를 이 비율 이상 밀면 최대로 본다 (끝까지 안 밀어도 최대 속도) */
    private readonly fullAt = 0.85,
  ) {
    const half = size / 2;
    Object.assign(this.base.style, { position: 'fixed', width: `${size}px`, height: `${size}px`, marginLeft: `${-half}px`, marginTop: `${-half}px`, borderRadius: '50%', border: `2px solid ${color}`, background: 'rgba(8,24,36,.35)', opacity: '0', pointerEvents: 'none', zIndex: '5', transition: 'opacity .12s' });
    Object.assign(this.knob.style, { position: 'absolute', left: '50%', top: '50%', width: `${size * 0.42}px`, height: `${size * 0.42}px`, marginLeft: `${-size * 0.21}px`, marginTop: `${-size * 0.21}px`, borderRadius: '50%', background: color, opacity: '.8' });
    this.base.appendChild(this.knob);
    document.body.appendChild(this.base);
    zone.style.touchAction = 'none';
    zone.addEventListener('pointerdown', (e) => this.down(e));
    // 움직임과 놓음은 창 전체에서 손가락 번호로 받는다: 포인터 캡처가 풀리거나 다른 손가락이 닿아도 이 손가락을 놓치지 않는다
    window.addEventListener('pointermove', (e) => this.move(e), true);
    window.addEventListener('pointerdown', (e) => this.alive.add(e.pointerId), true);
    window.addEventListener('pointerup', (e) => this.up(e), true);
    window.addEventListener('pointercancel', (e) => this.up(e), true);
    window.addEventListener('resize', () => this.layoutFixed());
    window.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => this.release());
    window.addEventListener('touchcancel', () => this.release(), true);
  }

  /** 모드를 바꾼다: 고정이면 정해진 자리에 늘 보인다 */
  setMode(mode: StickMode): void {
    this.mode = mode;
    this.release();
    this.layoutFixed();
  }

  /** 고정 모드의 자리: 왼쪽 아래 */
  private layoutFixed(): void {
    if (this.mode !== 'fixed') return;
    const half = this.size / 2;
    this.ox = Math.max(24, window.innerWidth * 0.05) + half + 12;
    this.oy = window.innerHeight - half - Math.max(28, window.innerHeight * 0.08);
    this.base.style.left = `${this.ox}px`;
    this.base.style.top = `${this.oy}px`;
    this.base.style.opacity = '.55';
  }

  /** 화면에 그릴지 (창이 열려 있을 때는 숨긴다) */
  setVisible(on: boolean): void {
    this.base.style.visibility = on ? 'visible' : 'hidden';
  }

  get active(): boolean {
    return this.id !== null;
  }

  private down(e: PointerEvent): void {
    if (e.pointerType === 'mouse') return;
    e.preventDefault();
    // 이미 스틱을 쥔 손가락이 아직 닿아 있으면 새 손가락(다른 손가락·손바닥)은 무시한다. 놓음을 놓친 낡은 손가락이면 새 손가락이 이어받는다
    if (this.id !== null) {
      if (this.alive.has(this.id)) return;
      this.release();
    }
    this.id = e.pointerId;
    this.downAt = performance.now();
    this.downX = e.clientX;
    this.downY = e.clientY;
    if (this.mode === 'follow') {
      this.ox = e.clientX;
      this.oy = e.clientY;
    } else this.layoutFixed();
    try {
      this.zone.setPointerCapture(e.pointerId);
    } catch {
      /* 무시 */
    }
    this.base.style.left = `${this.ox}px`;
    this.base.style.top = `${this.oy}px`;
    this.base.style.opacity = '1';
    if (this.mode === 'fixed') this.move(e);
    else this.set(0, 0);
  }

  private move(e: PointerEvent): void {
    if (e.pointerId !== this.id) return;
    const half = this.size / 2;
    let dx = e.clientX - this.ox, dy = e.clientY - this.oy;
    const d = Math.hypot(dx, dy);
    if (d > half && this.mode === 'follow') {
      // 손가락이 멀리 가면 스틱 중심이 따라온다 (끝까지 밀려 있는 상태를 유지)
      const k = (d - half) / d;
      this.ox += dx * k;
      this.oy += dy * k;
      this.base.style.left = `${this.ox}px`;
      this.base.style.top = `${this.oy}px`;
      dx = e.clientX - this.ox;
      dy = e.clientY - this.oy;
    }
    this.set(dx / half, -dy / half);
  }

  private up(e: PointerEvent): void {
    this.alive.delete(e.pointerId);
    if (e.pointerId === this.id) {
      // 짧게 눌렀다 떼면 탭: 두 번 연달아 탭하면 더블 탭
      const now = performance.now();
      if (e.type === 'pointerup' && now - this.downAt < 250 && Math.hypot(e.clientX - this.downX, e.clientY - this.downY) < 16) {
        if (now - this.lastTapAt < 400) {
          this.lastTapAt = 0;
          this.onDoubleTap?.();
        } else this.lastTapAt = now;
      }
      this.release();
    }
  }

  /** 스틱을 놓는다: 입력 0, 화면에서 숨김 */
  release(): void {
    if (this.id !== null) {
      try {
        this.zone.releasePointerCapture(this.id);
      } catch {
        /* 무시 */
      }
    }
    this.id = null;
    this.x = this.y = this.strength = 0;
    this.base.style.opacity = this.mode === 'fixed' ? '.55' : '0';
    this.knob.style.transform = 'translate(0,0)';
  }

  private set(x: number, y: number): void {
    const k = Math.min(1, Math.hypot(x, y));
    this.strength = Math.min(1, k / this.fullAt);
    const a = Math.atan2(y, x);
    this.x = k ? Math.cos(a) * this.strength : 0;
    this.y = k ? Math.sin(a) * this.strength : 0;
    const half = this.size / 2;
    this.knob.style.transform = `translate(${Math.cos(a) * k * half * 0.9}px,${-Math.sin(a) * k * half * 0.9}px)`;
  }
}
