/** HUD: 상태 패널, 선박 패널, 핫바, 토스트, 채굴 진행 */
import { BLOCK_INFO, HOTBAR } from '../shared/blocks';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const COMPASS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];

export class Hud {
  private readonly slots: HTMLElement[] = [];
  private readonly el = {
    spd: $('spd'),
    hdg: $('hdg'),
    pos: $('pos'),
    shipPanel: $('shipPanel'),
    thv: $('thv'),
    thf: $('thf'),
    wnd: $('wnd'),
    windArrow: $('windArrow'),
    wndTxt: $('wndTxt'),
    mp: $('mp'),
    target: $('target'),
    toasts: $('toasts'),
    uw: $('uw'),
    bJump: $('bJump'),
  };
  private mineShown = -1;

  constructor(onSelect: (i: number) => void) {
    const bar = $('hotbar');
    HOTBAR.forEach((id, i) => {
      const info = BLOCK_INFO[id];
      const s = document.createElement('div');
      s.className = 'slot';
      s.innerHTML = `<i style="background:#${info.hex.toString(16).padStart(6, '0')}"></i><span>${info.name}</span><kbd>${i + 1}</kbd>`;
      s.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        onSelect(i);
      });
      bar.appendChild(s);
      this.slots.push(s);
    });
    this.select(0);
  }

  select(i: number): void {
    this.slots.forEach((s, k) => s.classList.toggle('on', k === i));
  }

  toast(text: string, kind = ''): void {
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = text;
    this.el.toasts.appendChild(t);
    while (this.el.toasts.children.length > 3) this.el.toasts.firstElementChild?.remove();
    setTimeout(() => t.remove(), 4100);
  }

  setStatus(knots: number, yaw: number, x: number, y: number, z: number): void {
    this.el.spd.textContent = knots.toFixed(1);
    // 북 = -z. yaw 가 늘면 왼쪽으로 도니까 나침반 각도(시계 방향)는 -yaw
    const deg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
    this.el.hdg.textContent = `${COMPASS[Math.round(deg / 45) % 8]} ${Math.round(deg)}°`;
    this.el.pos.textContent = `x ${x.toFixed(0)}  y ${y.toFixed(0)}  z ${z.toFixed(0)}`;
  }

  setShip(visible: boolean, throttle = 0, windEff = 1, windRel = 0): void {
    this.el.shipPanel.hidden = !visible;
    if (!visible) return;
    const t = Math.round(throttle * 100);
    this.el.thv.textContent = `${t}%`;
    const f = this.el.thf;
    f.classList.toggle('rev', throttle < 0);
    f.style.transform = `scaleX(${Math.min(1, Math.abs(throttle))})`;
    this.el.wnd.textContent = `${Math.round(windEff * 100)}%`;
    this.el.windArrow.style.transform = `rotate(${windRel}rad)`;
    this.el.wndTxt.textContent = windEff > 0.85 ? '순풍 — 최고 효율' : windEff < 0.5 ? '맞바람 — 느리다' : '옆바람';
  }

  setMine(frac: number): void {
    const f = Math.round(frac * 50);
    if (f === this.mineShown) return;
    this.mineShown = f;
    this.el.mp.style.transform = `scaleX(${frac})`;
  }

  setTarget(text: string): void {
    if (this.el.target.textContent !== text) this.el.target.textContent = text;
  }

  setUnderwater(on: boolean): void {
    this.el.uw.style.opacity = on ? '1' : '0';
  }

  /** 점프 버튼은 조타륜을 잡고 있을 땐 '내리기' */
  setJumpMode(mounted: boolean): void {
    const b = this.el.bJump;
    const mode = mounted ? 'dismount' : 'jump';
    if (b.dataset.mode === mode) return;
    b.dataset.mode = mode;
    b.textContent = mounted ? '내리기' : '점프';
  }
}
