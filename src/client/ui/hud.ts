/** HUD: 상태 패널, 선박 패널, 핫바(손에 들 수 있는 것), 토스트, 채굴 진행 */
import { iconImg } from './itemIconUi';
import { CONFIG } from '../../shared/core/config';
import { needLevel } from '../../shared/systems/needLevel';
import { CompassBar } from './compassBar';
import { CrewWheel, type CrewKind, type CrewWheelState } from './crewWheel';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

export class Hud {
  private readonly el = {
    hp: $('hpBar'),
    st: $('stBar'),
    stWrap: $('stWrap'),
    br: $('brBar'),
    brWrap: $('brWrap'),
    hurt: $('hurt'),
    pos: $('pos'),
    shipPanel: $('shipPanel'),
    thv: $('thv'),
    thf: $('thf'),
    wnd: $('wnd'),
    windArrow: $('windArrow'),
    wndTxt: $('wndTxt'),
    mp: $('mp'),
    mine: $('mine'),
    toasts: $('toasts'),
    uw: $('uw'),
    bJump: $('bJump'),
    hotbar: $('hotbar'),
    hotOff: $('hotOff'),
    bottomHud: $('bottomHud'),
    pickList: $('pickList'),
    pickHint: $('pickHint'),
    bUse: $('bUse'),
    needs: $('needs'),
    btnCrew: $('btnCrew'),
  };
  readonly crewWheel: CrewWheel;
  private crew: CrewWheelState | null = null;
  private readonly needRows: Record<'hg' | 'th' | 'wt' | 'sa' | 'ex' | 'rg' | 'we', { row: HTMLElement; level: number }> = { hg: this.needRow('hg', '배고픔'), th: this.needRow('th', '갈증'), wt: this.needRow('wt', '무거운 짐'), sa: this.needRow('sa', '바닷물 갈증'), ex: this.needRow('ex', '기력 고갈'), rg: this.needRow('rg', '체력 재생'), we: this.needRow('we', '젖음') };
  private pickText = '';
  private mineShown = -1;
  private readonly compassBar = new CompassBar($('compass'));

  private pickSig = '';

  constructor(
    private readonly onSlot: (slot: number | 'off') => void,
    private readonly onPick: (dropId: number) => void,
    onCrew: (kind: CrewKind) => void,
  ) {
    this.crewWheel = new CrewWheel(onCrew);
    // 액션바 칸을 누르면 그 칸을 쓴다 (한 곳에서 받는다: 칸 그림이 바뀌어도 눌림이 이어진다)
    this.el.bottomHud.addEventListener('pointerdown', (ev) => {
      const c = (ev.target as HTMLElement).closest('[data-i]') as HTMLElement | null;
      if (!c) return;
      ev.preventDefault();
      this.onSlot(c.dataset.i === 'off' ? 'off' : Number(c.dataset.i));
    });
  }

  /** 아래 가운데 액션바 8칸과 왼손 칸 (칸 그림은 hotbarUi 가 만든다) */
  setHotbar(main: string, off: string): void {
    this.el.hotbar.innerHTML = main;
    this.el.hotOff.innerHTML = off;
  }

  /** 가까이 떨어진 아이템 목록 (눌러서 줍는다). 비면 숨긴다 */
  setPickList(items: { id: number; item: number; name: string; amount: string; hex: number }[]): void {
    const sig = items.map((i) => `${i.id}:${i.amount}`).join(',');
    if (sig === this.pickSig) return;
    this.pickSig = sig;
    const box = this.el.pickList;
    box.classList.toggle('show', items.length > 0);
    box.textContent = '';
    for (const it of items.slice(0, 4)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `${iconImg(it.item)}<span>${it.name}</span><small>${it.amount}</small>`;
      b.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        this.onPick(it.id);
      });
      box.appendChild(b);
    }
    if (items.length > 4) {
      const m = document.createElement('small');
      m.style.color = 'var(--mist)';
      m.textContent = `외 ${items.length - 4}개 (인벤토리의 주변 바닥)`;
      box.appendChild(m);
    }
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

  /** 허기·갈증 (0~1): 정상이면 아이콘을 숨기고, 나빠질수록 막대 칸이 찬다 (needLevel) */
  setNeeds(hunger: number, thirst: number): void {
    this.showNeed(this.needRows.hg, needLevel(hunger, CONFIG.survival.lowBelow));
    this.showNeed(this.needRows.th, needLevel(thirst, CONFIG.survival.lowBelow));
  }

  private needRow(kind: 'hg' | 'th' | 'wt' | 'sa' | 'ex' | 'rg' | 'we', title: string): { row: HTMLElement; level: number } {
    const row = document.createElement('div');
    row.className = `need ${kind}`;
    row.dataset.kind = kind;
    row.title = title;
    row.innerHTML = '<div class="sq"></div><div class="pips"><i></i><i></i><i></i><i></i></div>';
    this.el.needs.append(row);
    return { row, level: 0 };
  }

  private showNeed(n: { row: HTMLElement; level: number }, level: number): void {
    if (n.level === level) return;
    n.level = level;
    n.row.className = `need ${n.row.dataset.kind}${level ? ` show l${level}` : ''}`;
    [...n.row.querySelectorAll('.pips i')].forEach((el, i) => el.classList.toggle('f', i < level));
  }

  /** 선원 지시: 선원이 있는 배 위에 있을 때만 지시 버튼(모바일)이 보이고, 열려 있는 도넛의 이름이 상태에 맞게 바뀐다 */
  setCrewBar(crew: number, sailsUp: boolean, anchored: boolean, rowing: boolean, goto: boolean, firing = false): void {
    this.el.btnCrew.hidden = crew <= 0;
    this.crew = crew > 0 ? { crew, sailsUp, anchored, rowing, goto, firing } : null;
    if (!this.crew) this.crewWheel.close();
    else if (this.crewWheel.isOpen) this.crewWheel.update(this.crew);
  }

  /** 도넛을 열거나 닫는다. 지시할 선원이 없으면 열지 않고 false */
  toggleCrewWheel(): boolean {
    if (this.crewWheel.isOpen) {
      this.crewWheel.close();
      return true;
    }
    if (!this.crew) return false;
    this.crewWheel.open(this.crew);
    return true;
  }

  /** 맞았을 때 화면 가장자리가 붉게 번쩍인다 (0~1) */
  setHurt(v: number): void {
    this.el.hurt.style.opacity = v <= 0.01 ? '0' : String(Math.min(1, v));
  }

  /** 짐 단계 (0 편함, 1~3 무거움): 편하면 아이콘을 숨기고, 무거울수록 막대 칸이 찬다 */
  setLoad(tier: number): void {
    this.showNeed(this.needRows.wt, tier === 0 ? 0 : tier + 1);
  }

  /** 규칙은 있는데 보이지 않던 상태들: 바닷물 갈증(1~5단계), 기력 고갈, 체력 재생(1~2), 젖음(1~2). 0 이면 숨긴다 */
  setEffects(saltStage: number, exhausted: boolean, regen: number, wet: number): void {
    this.showNeed(this.needRows.sa, Math.min(4, saltStage));
    this.showNeed(this.needRows.ex, exhausted ? 4 : 0);
    this.showNeed(this.needRows.rg, regen);
    this.showNeed(this.needRows.we, wet);
  }

  toast(text: string, kind = ''): void {
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = text;
    this.el.toasts.appendChild(t);
    while (this.el.toasts.children.length > (kind === 'chat' ? 6 : 3)) this.el.toasts.firstElementChild?.remove();
    setTimeout(() => t.remove(), kind === 'chat' ? 12100 : 4100);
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

  /** 부서진 정도 막대. at이 있으면 그 화면 좌표(-1~1)에, 없으면 화면 중앙(십자선 아래)에 둔다 */
  /** 나침반 띠 (null 이면 숨긴다) */
  setCompass(bearing: number | null): void {
    this.compassBar.update(bearing);
  }

  setMine(frac: number, at?: { x: number; y: number }): void {
    const f = Math.round(frac * 50);
    const style = this.el.mine.style;
    if (at) {
      style.left = `${(at.x * 0.5 + 0.5) * 100}%`;
      style.top = `${(0.5 - at.y * 0.5) * 100}%`;
      style.visibility = frac > 0 ? 'visible' : 'hidden';
    } else if (style.left) {
      style.left = '';
      style.top = '';
      style.visibility = '';
    }
    if (f === this.mineShown) return;
    this.mineShown = f;
    this.el.mp.style.transform = `scaleX(${frac})`;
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
    document.body.classList.toggle('driving', mounted);
  }
}
