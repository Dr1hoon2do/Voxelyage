/**
 * 사전: 모든 아이템을 격자로 보고, 하나를 고르면 만드는 법, 쓰이는 곳, 얻는 곳을 아이콘으로 보여 준다.
 * 가격과 시세는 상인마다 달라서 여기에도 적지 않는다.
 */
import { ITEMS } from '../../shared/gameplay/items';
import { RECIPES, type Recipe } from '../../shared/gameplay/recipes';
import { ITEM_SUBS, itemSubs, type ItemSub } from '../../shared/gameplay/itemCategories';
import { itemSources, itemUses } from '../../shared/gameplay/itemSources';
import { matcher } from '../../shared/gameplay/itemSearch';
import { PARTS, PART_SLOT_NAME, TOOL_KINDS } from '../../shared/gameplay/toolParts';
import { cellHtml } from './itemCell';
import { STATION_NAME } from './craftPanel';
import { iconImg } from './itemIconUi';
import { itemTip } from './itemInfo';
import { esc, type InvContext } from './invContext';

const ALL_IDS = (): number[] => Object.keys(ITEMS).map(Number).filter((i) => ITEMS[i]);

export class DictPanel {
  private sel = 0;
  private sub: 'all' | ItemSub = 'all';
  /** 검색어 (가방 화면의 검색창이 정한다) */
  query = '';
  /** 이전에 본 아이템들: 돌아가기로 한 단계씩 되돌아간다 */
  private hist: number[] = [];

  /** 이 아이템을 사전에서 연다 */
  open(item: number): void {
    if (this.sel && this.sel !== item) this.hist.push(this.sel);
    this.sel = item;
    this.sub = 'all';
  }

  click(act: string, el: HTMLElement): boolean {
    if (act === 'dsub') this.sub = el.dataset.sub as 'all' | ItemSub;
    else if (act === 'dsel') this.open(Number(el.dataset.key));
    else if (act === 'dback') this.sel = this.hist.pop() ?? this.sel;
    else return false;
    return true;
  }

  render(ctx: InvContext): string {
    const chip = (id: string, name: string) => `<button class="chip sm ${id === this.sub ? 'on' : ''}" data-act="dsub" data-sub="${id}">${name}</button>`;
    const chips = chip('all', '전체') + ITEM_SUBS.map((s) => chip(s.id, s.name)).join('');
    const match = this.query.trim() ? matcher(this.query) : null;
    const ids = ALL_IDS()
      .filter((i) => (this.sub === 'all' || itemSubs(i).includes(this.sub)) && (!match || match(i)))
      .sort((a, b) => ITEM_SUBS.findIndex((s) => s.id === itemSubs(a)[0]) - ITEM_SUBS.findIndex((s) => s.id === itemSubs(b)[0]) || a - b);
    const cells = ids.map((i) => cellHtml({ key: i, act: 'dsel', sel: this.sel === i, tip: itemTip(ctx.sim, i) })).join('');
    return `<div class="sect"><div class="shead"><b>사전</b><span>${ids.length}개</span></div><div class="chipbar2">${chips}</div>${this.hist.length ? '<button class="mini" data-act="dback">돌아가기</button>' : ''}</div><div class="cells">${cells}</div>${this.sel ? this.detail(this.sel) : '<div class="hint">아이템을 누르면 만드는 법과 쓰임이 보입니다</div>'}`;
  }

  /** 레시피 한 줄: 재료 칸들 → 결과 칸 */
  private recipeRow(r: Recipe, focus: number): string {
    const inputs = r.inputs.map(([i, n]) => cellHtml({ key: i, qty: n > 1 ? `${n}` : '', act: 'dsel', sel: i === focus, tip: ITEMS[i].name })).join('');
    const out = cellHtml({ key: r.output[0], qty: r.output[1] > 1 ? `${r.output[1]}` : '', act: 'dsel', sel: r.output[0] === focus, tip: ITEMS[r.output[0]].name });
    const need = [r.station !== 'hand' ? `${STATION_NAME[r.station] ?? r.station} 근처` : '', r.needTool ? '도구 필요' : ''].filter(Boolean).join(' · ');
    return `<div class="drow"><div class="cells rin">${inputs}</div><span class="arrow">▶</span><div class="cells rin">${out}</div>${need ? `<small>${need}</small>` : ''}<small class="rname">${esc(r.group ? r.group.name : r.name)}</small></div>`;
  }

  private detail(id: number): string {
    const d = ITEMS[id];
    if (!d) return '';
    const makes = RECIPES.filter((r) => r.output[0] === id);
    const usedIn = RECIPES.filter((r) => r.inputs.some(([i]) => i === id));
    // 재료만 다른 같은 물건(판자 종류 등)은 첫 레시피 하나만 보인다
    const uniq = (list: Recipe[]) => {
      const seen = new Set<string>();
      return list.filter((r) => {
        const k = r.group ? r.group.id : r.id;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    };
    const sec = (title: string, body: string) => (body ? `<div class="dsec"><div class="shead"><b>${title}</b></div>${body}</div>` : '');
    const kind = TOOL_KINDS[id];
    const toolMake = kind ? `<div class="dnote">부품을 골라 조립한다: ${kind.required.map((s) => PART_SLOT_NAME[s]).join(', ')} (필수)</div>` : '';
    const getLines = itemSources(id).filter((s) => !s.startsWith('제작'));
    const useLines = itemUses(id).filter((s) => !s.startsWith('재료'));
    const part = PARTS[id];
    const partNote = part ? `<div class="dnote">도구 부품: ${PART_SLOT_NAME[part.slot]}</div>` : '';
    const lines = (a: string[]) => a.map((s) => `<div class="dnote">${esc(s)}</div>`).join('');
    const rows = (list: Recipe[]) => uniq(list).slice(0, 12).map((r) => this.recipeRow(r, id)).join('');
    return `<div class="rdetail"><div class="dhead">${iconImg(id)}<b>${esc(d.name)}</b></div>` +
      sec('만드는 법', toolMake + rows(makes)) +
      sec('얻는 곳', lines(getLines)) +
      sec('재료로 쓰이는 곳', rows(usedIn)) +
      sec('그 밖의 쓰임', partNote + lines(useLines)) +
      '</div>';
  }
}
