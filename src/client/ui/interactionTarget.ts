/** 인벤토리 화면 왼쪽에 뜨는 대상 상호작용 화면(상인 거래 등): 오른쪽은 늘 내 인벤토리다 */
import type { InvContext } from './invContext';

export interface TargetTab {
  id: string;
  label: string;
}

export interface InteractionTarget {
  /** 왼쪽 위 분류 칩 */
  tabs(ctx: InvContext): TargetTab[];
  /** 고른 분류의 내용 */
  render(tab: string, ctx: InvContext): string;
  /** 오른쪽 인벤토리에서 아이템을 골랐을 때 상세 칸에 더할 단추 */
  itemActions(key: number, ctx: InvContext): string;
  /** 눌림을 처리했으면 true */
  click(act: string, el: HTMLElement, ctx: InvContext): boolean;
}
