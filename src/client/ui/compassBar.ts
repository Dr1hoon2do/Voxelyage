/** 나침반 띠: 위쪽 가운데에 시선 방위를 보여 준다 (나침반 아이템을 가졌을 때만) */
const PX_PER_DEG = 3;
const TICK_STEP = 15;
const TURNS = 3;
const LABELS: Record<number, string> = { 0: '북', 90: '동', 180: '남', 270: '서' };

export class CompassBar {
  private readonly strip: HTMLElement;
  private shown = -1;
  private visible = false;

  constructor(private readonly root: HTMLElement) {
    this.strip = document.createElement('div');
    this.strip.className = 'cstrip';
    for (let d = 0; d < 360 * TURNS; d += TICK_STEP) {
      const label = LABELS[d % 360];
      const el = document.createElement('span');
      el.className = label ? 'clabel' : 'ctick';
      el.style.left = `${d * PX_PER_DEG}px`;
      if (label) el.textContent = label;
      this.strip.appendChild(el);
    }
    root.appendChild(this.strip);
  }

  /** bearing: 북쪽에서 시계 방향으로 잰 도(0~360). null 이면 숨긴다 */
  update(bearing: number | null): void {
    const on = bearing !== null;
    if (on !== this.visible) {
      this.visible = on;
      this.root.hidden = !on;
      this.shown = -1;
    }
    if (bearing === null) return;
    const step = Math.round(bearing * 2); // 0.5도보다 작은 움직임은 다시 그리지 않는다
    if (step === this.shown) return;
    this.shown = step;
    const center = this.root.clientWidth / 2;
    this.strip.style.transform = `translateX(${center - (bearing + 360) * PX_PER_DEG}px)`;
  }
}
