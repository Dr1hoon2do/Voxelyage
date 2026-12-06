/** 선원 지시 도넛: 화면 가운데에 조각으로 나뉜 고리를 띄우고, 조각을 누르면 그 지시를 내린다 (HUD 위 DOM) */
export type CrewKind = 'sails' | 'anchor' | 'row' | 'fire' | 'goto' | 'halt';

export interface CrewWheelState {
  crew: number;
  sailsUp: boolean;
  anchored: boolean;
  rowing: boolean;
  goto: boolean;
  firing: boolean;
}

interface Slice {
  kind: CrewKind;
  label: (s: CrewWheelState) => string;
  on?: (s: CrewWheelState) => boolean;
}

const SLICES: Slice[] = [
  { kind: 'sails', label: (s) => (s.sailsUp ? '돛 접어라' : '돛 펴라') },
  { kind: 'anchor', label: (s) => (s.anchored ? '닻 올려라' : '닻 내려라') },
  { kind: 'row', label: (s) => (s.rowing ? '노 멈춰라' : '노 저어라'), on: (s) => s.rowing },
  { kind: 'fire', label: (s) => (s.firing ? '사격 중지' : '대포 사격'), on: (s) => s.firing },
  { kind: 'goto', label: () => '저기로 가라' },
  { kind: 'halt', label: () => '멈춰라' },
];

const R_IN = 54, R_OUT = 140, GAP = 0.03;
const SVG = 'http://www.w3.org/2000/svg';

export class CrewWheel {
  /** 닫힐 때 (고른 것이 없어도) 부른다 */
  onClose: (() => void) | null = null;
  private readonly root = document.getElementById('crewWheel') as HTMLElement;
  private readonly center: SVGTextElement;
  private readonly paths: SVGPathElement[] = [];
  private readonly texts: SVGTextElement[] = [];

  constructor(private readonly pick: (kind: CrewKind) => void) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '-150 -150 300 300');
    const n = SLICES.length;
    SLICES.forEach((sl, i) => {
      const a0 = -Math.PI / 2 + (i / n) * Math.PI * 2 + GAP, a1 = -Math.PI / 2 + ((i + 1) / n) * Math.PI * 2 - GAP;
      const p = (r: number, a: number) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', `M ${p(R_IN, a0)} L ${p(R_OUT, a0)} A ${R_OUT} ${R_OUT} 0 0 1 ${p(R_OUT, a1)} L ${p(R_IN, a1)} A ${R_IN} ${R_IN} 0 0 0 ${p(R_IN, a0)} Z`);
      path.setAttribute('class', 'cw-slice');
      path.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
        this.pick(sl.kind);
      });
      const mid = (a0 + a1) / 2, rm = (R_IN + R_OUT) / 2;
      const t = document.createElementNS(SVG, 'text');
      t.setAttribute('x', (Math.cos(mid) * rm).toFixed(1));
      t.setAttribute('y', (Math.sin(mid) * rm).toFixed(1));
      t.setAttribute('class', 'cw-text');
      svg.append(path, t);
      this.paths.push(path);
      this.texts.push(t);
    });
    const hole = document.createElementNS(SVG, 'circle');
    hole.setAttribute('r', String(R_IN - 6));
    hole.setAttribute('class', 'cw-hole');
    hole.addEventListener('click', () => this.close());
    this.center = document.createElementNS(SVG, 'text');
    this.center.setAttribute('class', 'cw-center');
    this.center.setAttribute('pointer-events', 'none');
    svg.append(hole, this.center);
    this.root.append(svg);
  }

  get isOpen(): boolean {
    return this.root.classList.contains('show');
  }

  open(s: CrewWheelState): void {
    this.update(s);
    this.root.classList.add('show');
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.classList.remove('show');
    this.onClose?.();
  }

  /** 열려 있는 동안 상태가 바뀌면 이름과 켜짐 표시를 맞춘다 */
  update(s: CrewWheelState): void {
    SLICES.forEach((sl, i) => {
      this.texts[i].textContent = sl.label(s);
      this.paths[i].classList.toggle('on', !!sl.on?.(s));
    });
    this.center.textContent = `선원 ${s.crew}명${s.goto ? ' · 이동 중' : ''}`;
  }
}
