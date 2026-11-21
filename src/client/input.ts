import { emptyInput, type PlayerInput } from '../shared/player';

export class Input {
  yaw = 0;
  pitch = 0;
  locked = false;
  selected = 0;
  private readonly keys = new Set<string>();
  private flyToggle = false;

  constructor(
    private readonly lockTarget: HTMLElement,
    private readonly slots: number,
    private readonly onLockChange: (locked: boolean) => void,
    private readonly onSelect: (index: number) => void,
  ) {
    document.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.repeat) return;
      if (e.code === 'KeyF') this.flyToggle = true;
      const m = /^Digit([1-9])$/.exec(e.code);
      if (m && Number(m[1]) <= this.slots) this.select(Number(m[1]) - 1);
    });
    document.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch - e.movementY * 0.0022));
    });
    document.addEventListener('wheel', (e) => {
      if (!this.locked) return;
      this.select((this.selected + (e.deltaY > 0 ? 1 : -1) + this.slots) % this.slots);
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.lockTarget;
      if (!this.locked) this.keys.clear();
      this.onLockChange(this.locked);
    });
  }

  requestLock(): void {
    this.lockTarget.requestPointerLock();
  }

  private select(i: number): void {
    this.selected = i;
    this.onSelect(i);
  }

  /** 틱마다 한 번 호출. 일회성 입력(비행 토글)은 여기서 소비된다. */
  sample(): PlayerInput {
    const input = emptyInput();
    input.yaw = this.yaw;
    input.pitch = this.pitch;
    if (!this.locked) return input;
    const k = this.keys;
    input.moveZ = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    input.moveX = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    input.jump = k.has('Space');
    input.down = k.has('ShiftLeft') || k.has('ShiftRight');
    input.sprint = k.has('ControlLeft') || k.has('ControlRight') || input.down;
    input.toggleFly = this.flyToggle;
    this.flyToggle = false;
    return input;
  }
}
