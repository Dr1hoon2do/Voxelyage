/** 메뉴 화면 전환. 설정 화면처럼 여러 곳에서 열리는 화면은 돌아갈 곳을 기억한다. */
const $ = (id: string) => document.getElementById(id) as HTMLElement;

export const SCREEN_IDS = ['scrTitle', 'scrNew', 'scrLoad', 'scrPause', 'scrHow', 'scrInv', 'scrDead', 'scrDiag', 'scrSettings', 'scrNet', 'scrWorlds'];

export class Screens {
  private current: string | null = null;
  private returnTo = 'scrTitle';

  show(id: string | null): void {
    this.current = id;
    $('screen').hidden = id === null;
    document.body.classList.toggle('menuopen', id !== null);
    $('screen').classList.toggle('invmode', id === 'scrInv'); // 가방은 뒤의 게임이 비치는 전체 화면 패널
    for (const s of SCREEN_IDS) $(s).hidden = s !== id;
  }

  /** 지금 보이는 화면에서 설정 화면을 열고, 닫으면 그 화면으로 돌아온다 */
  openSettings(): void {
    if (this.current && this.current !== 'scrSettings') this.returnTo = this.current;
    this.show('scrSettings');
  }

  closeSettings(): void {
    this.show(this.returnTo);
  }
}
