/** HUD: 상태 패널, 선박 패널, 핫바(손에 들 수 있는 것), 토스트, 채굴 진행 */

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const COMPASS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];

export class Hud {
  private readonly el = {
    spd: $('spd'),
    clk: $('clk'),
    hp: $('hpBar'),
    st: $('stBar'),
    stWrap: $('stWrap'),
    br: $('brBar'),
    brWrap: $('brWrap'),
    hgF: $('hgFront'),
    hgB: $('hgBack'),
    thF: $('thFront'),
    thB: $('thBack'),
    hurt: $('hurt'),
    crewBar: $('crewBar'),
    crewInfo: $('crewInfo'),
    cbSails: $('cbSails'),
    cbAnchor: $('cbAnchor'),
    cbRow: $('cbRow'),
    cbFire: $('cbFire'),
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
    wgt: $('wgt'),
    slotsR: $('slotsR'),
    pickList: $('pickList'),
    craftProg: $('craftProg'),
    craftName: $('craftName'),
    craftBar: $('craftBar'),
    pickHint: $('pickHint'),
    bUse: $('bUse'),
  };
  private pickText = '';
  private mineShown = -1;

  private pickSig = '';

  constructor(
    private readonly onSlot: (slot: 'left' | 'right' | 'back') => void,
    private readonly onPick: (dropId: number) => void,
  ) {}

  /** 오른쪽 세로 3칸 (왼손, 오른손, 등). 누르면 그 칸을 쓴다 */
  setSlots(entries: { slot: 'left' | 'right' | 'back'; label: string; name: string; hex: number; amount: string; bar: number | null; on: boolean; two: boolean }[]): void {
    const box = this.el.slotsR;
    box.textContent = '';
    entries.forEach((e) => {
      const s = document.createElement('div');
      s.className = 'slot' + (e.on ? ' on' : '') + (e.two ? ' two' : '');
      const dur = e.bar === null ? '' : `<em class="dur${e.bar < 0.25 ? ' low' : ''}"><b style="width:${Math.round(e.bar * 100)}%"></b></em>`;
      s.innerHTML = `<small>${e.label}</small><i style="background:${e.name ? '#' + e.hex.toString(16).padStart(6, '0') : 'transparent'}"></i><span>${e.name || '비었음'}${e.amount ? ` ${e.amount}` : ''}</span>${dur}`;
      s.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        this.onSlot(e.slot);
      });
      box.appendChild(s);
    });
  }

  /** 가까이 떨어진 아이템 목록 (눌러서 줍는다). 비면 숨긴다 */
  setPickList(items: { id: number; name: string; amount: string; hex: number }[]): void {
    const sig = items.map((i) => `${i.id}:${i.amount}`).join(',');
    if (sig === this.pickSig) return;
    this.pickSig = sig;
    const box = this.el.pickList;
    box.classList.toggle('show', items.length > 0);
    box.textContent = '';
    for (const it of items.slice(0, 4)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<i style="background:#${it.hex.toString(16).padStart(6, '0')}"></i><span>${it.name}</span><small>${it.amount}</small>`;
      b.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        this.onPick(it.id);
      });
      box.appendChild(b);
    }
    if (items.length > 4) {
      const m = document.createElement('small');
      m.style.color = 'var(--mist)';
      m.textContent = `외 ${items.length - 4}개 (가방의 주변 바닥)`;
      box.appendChild(m);
    }
  }

  /** 제작 진행 막대 (없으면 숨김) */
  setCraft(name: string | null, frac: number): void {
    this.el.craftProg.classList.toggle('show', name !== null);
    if (name === null) return;
    if (this.el.craftName.textContent !== name) this.el.craftName.textContent = name;
    this.el.craftBar.style.transform = `scaleX(${Math.max(0, Math.min(1, frac))})`;
  }

  /** 줍을 수 있는 아이템 안내 (없으면 숨김) */
  setPick(text: string, touch: boolean): void {
    if (text === this.pickText) return;
    this.pickText = text;
    this.el.pickHint.classList.toggle('show', !!text);
    this.el.bUse.classList.toggle('show', !!text);
    this.el.pickHint.innerHTML = text ? (touch ? text : `<kbd>E</kbd>${text}`) : '';
  }

  /** 체력·기력·숨 막대 (모두 0~1). 숨은 물속에서만 보인다 */
  setVitals(hp: number, stamina: number, breath: number, tired: boolean, underwater: boolean): void {
    this.el.hp.style.transform = `scaleX(${Math.max(0, Math.min(1, hp))})`;
    this.el.st.style.transform = `scaleX(${Math.max(0, Math.min(1, stamina))})`;
    this.el.stWrap.classList.toggle('tired', tired);
    this.el.brWrap.hidden = !(underwater || breath < 0.999);
    this.el.br.style.transform = `scaleX(${Math.max(0, Math.min(1, breath))})`;
  }

  /** 허기·수분 2단 막대 (0~1). 앞 막대 60%, 뒤 막대 40%. 칸이 줄어드는 만큼 채움 */
  setNeeds(hunger: number, thirst: number): void {
    const bar = (f: HTMLElement, b: HTMLElement, v: number) => {
      const front = Math.max(0, Math.min(1, (v - 0.4) / 0.6));
      const back = Math.max(0, Math.min(1, v / 0.4));
      f.style.background = ''; b.style.background = '';
      f.classList.add('on'); b.classList.add('on');
      f.style.opacity = String(0.25 + 0.75 * front);
      b.style.opacity = String(0.25 + 0.75 * back);
      f.style.clipPath = `inset(0 ${(1 - front) * 100}% 0 0)`;
      b.style.clipPath = `inset(0 ${(1 - back) * 100}% 0 0)`;
    };
    bar(this.el.hgF, this.el.hgB, hunger);
    bar(this.el.thF, this.el.thB, thirst);
  }

  /** 선원 지시 막대: 선원이 있는 배 위에 있을 때만 보인다. 상태에 맞게 단추 이름이 바뀐다 */
  setCrewBar(crew: number, sailsUp: boolean, anchored: boolean, rowing: boolean, goto: boolean, firing = false): void {
    this.el.crewBar.classList.toggle('show', crew > 0);
    if (crew <= 0) return;
    this.el.crewInfo.textContent = `선원 ${crew}명${goto ? ' · 이동 중' : ''}`;
    (this.el.cbSails.lastElementChild as HTMLElement).textContent = sailsUp ? '돛 접어라' : '돛 펴라';
    (this.el.cbAnchor.lastElementChild as HTMLElement).textContent = anchored ? '닻 올려라' : '닻 내려라';
    (this.el.cbRow.lastElementChild as HTMLElement).textContent = rowing ? '노 멈춰라' : '노 저어라';
    this.el.cbRow.classList.toggle('on', rowing);
    (this.el.cbFire.lastElementChild as HTMLElement).textContent = firing ? '사격 중지' : '대포 사격';
    this.el.cbFire.classList.toggle('on', firing);
  }

  /** 맞았을 때 화면 가장자리가 붉게 번쩍인다 (0~1) */
  setHurt(v: number): void {
    this.el.hurt.style.opacity = v <= 0.01 ? '0' : String(Math.min(1, v));
  }

  setClock(text: string): void {
    if (this.el.clk.textContent !== text) this.el.clk.textContent = text;
  }

  setWeight(text: string, heavy: boolean): void {
    this.el.wgt.textContent = text;
    this.el.wgt.style.color = heavy ? 'var(--bad)' : '';
  }

  toast(text: string, kind = ''): void {
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = text;
    this.el.toasts.appendChild(t);
    while (this.el.toasts.children.length > 3) this.el.toasts.firstElementChild?.remove();
    setTimeout(() => t.remove(), 4100);
  }

  setCoordsVisible(on: boolean): void {
    this.el.pos.hidden = !on;
  }

  setStatus(knots: number, yaw: number, x: number, y: number, z: number): void {
    this.el.spd.textContent = knots.toFixed(1);
    // 북 = -z. yaw 가 늘면 왼쪽으로 도니까 나침반 각도(시계 방향)는 -yaw
    const deg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
    this.el.hdg.textContent = `${COMPASS[Math.round(deg / 45) % 8]} ${Math.round(deg)}°`;
    this.el.pos.textContent = `x ${x.toFixed(0)}  y ${y.toFixed(0)}  z ${z.toFixed(0)}`;
  }

  /** 돛 폄(0~1)·돛 각도(rad, + = 우현)·방향타(-1~1)와, 지금 돛 각도의 바람 효율 */
  setShip(visible: boolean, sailSet = 0, windEff = 1, windRel = 0, trim = 0, rudder = 0, hasRudder = true, heel: number | null = null, anchor: string | null = null): void {
    this.el.shipPanel.hidden = !visible;
    if (!visible) return;
    const deg = Math.round((trim * 180) / Math.PI);
    this.el.thv.textContent = `펴기 ${Math.round(sailSet * 100)}% · 각도 ${deg === 0 ? '기본' : `${deg > 0 ? '우' : '좌'} ${Math.abs(deg)}°`}`;
    this.el.thf.style.transform = `scaleX(${Math.min(1, sailSet)})`;
    this.el.wnd.textContent = `${Math.round(windEff * 100)}%`;
    this.el.windArrow.style.transform = `rotate(${windRel}rad)`;
    const r = Math.round(rudder * 100);
    const heelText = heel === null ? '' : `기울기 ${Math.round(heel)}° · `;
    const anchorText = anchor ? `${anchor} · ` : '';
    this.el.wndTxt.textContent = anchorText + heelText + (hasRudder ? `키 ${r > 0 ? '우' : r < 0 ? '좌' : ''}${Math.abs(r)}% · ` : '방향타 블록이 없다 · ') + (windEff > 0.8 ? '돛이 바람을 잘 받는다' : windEff < 0.2 ? '돛이 펄럭인다 — 각도를 바꿔 보자' : '바람을 받는 중');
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
