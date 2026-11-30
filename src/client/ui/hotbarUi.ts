/**
 * 액션바 그림: 게임 화면 아래의 8칸과 왼손 칸, 가방 화면 오른쪽 아래의 같은 칸들이 함께 쓴다.
 * 칸은 가방 안 아이템을 가리키는 포인터라서 개수와 내구도는 가방 쪽 값을 그대로 보여 준다.
 */
import type { Inventory } from '../../shared/gameplay/items';
import { formatAmount } from '../../shared/gameplay/units';
import { cellHtml } from './itemCell';
import type { IconOpts } from '../../shared/gameplay/content/icons';

/** 칸 하나. i 는 액션바 번호(0~7) 또는 'off', label 은 왼쪽 위의 작은 글 */
function slot(inv: Inventory, key: number, i: string, label: string, on: boolean, act: string, tip: ((key: number, n: number) => string) | undefined, icon: ((key: number) => IconOpts | undefined) | undefined): string {
  const n = key > 0 ? inv.count(key) : 0;
  const html =
    key > 0 && n > 0
      ? cellHtml({ key, qty: n > 1 ? formatAmount(key, n) : '', dur: inv.store.durabilityRatio(key), sel: on, eq: on, act, attrs: `data-i="${i}"`, tip: tip?.(key, n), icon: icon?.(key) })
      : `<div class="cell empty ${on ? 'sel' : ''}" data-act="${act}" data-i="${i}"></div>`;
  return html.replace(/^<div class="/, `<div data-lab="${label}" class="`);
}

/** 액션바 8칸과 왼손 칸의 HTML. 지금 쓰는 손의 칸에 노란 테두리가 간다 */
export function hotbarCells(inv: Inventory, act: string, tip?: (key: number, n: number) => string, icon?: (key: number) => IconOpts | undefined): { main: string; off: string } {
  const main = inv.hotbar.map((k, i) => slot(inv, k, `${i}`, `${i + 1}`, inv.active === 'right' && inv.sel === i, act, tip, icon)).join('');
  const off = slot(inv, inv.off, 'off', '왼손', inv.active === 'left', act, tip, icon);
  return { main, off };
}
