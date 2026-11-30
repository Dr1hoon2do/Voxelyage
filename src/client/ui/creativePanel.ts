/**
 * 크리에이티브 모드의 왼쪽 칸: 모든 아이템을 격자로 보여 주고 눌러서 받는다. 시간과 날씨도 여기서 바꾼다.
 */
import { ITEMS } from '../../shared/gameplay/items';
import { ITEM_SUBS, itemSubs } from '../../shared/gameplay/itemCategories';
import { isWeightUnit } from '../../shared/gameplay/units';
import { cellHtml } from './itemCell';
import { itemTip } from './itemInfo';
import type { InvContext } from './invContext';

const QTY = [1, 10, 64];
const TIMES: [string, number][] = [['아침', 7], ['낮', 12], ['저녁', 18], ['밤', 22]];
const WEATHER: [string, string][] = [['자연', 'auto'], ['맑음', 'clear'], ['흐림', 'cloudy'], ['비', 'rain'], ['폭풍', 'storm']];

export class CreativePanel {
  private qty = 1;
  private cat = 'all';

  click(act: string, el: HTMLElement, ctx: InvContext): boolean {
    if (act === 'cqty') this.qty = Number(el.dataset.n);
    else if (act === 'ccat') this.cat = el.dataset.id!;
    else if (act === 'cgive') {
      const id = Number(el.dataset.key);
      const r = ctx.cmd({ type: 'creative', action: 'give', item: id, n: this.qty * (isWeightUnit(id) ? 100 : 1) });
      ctx.toast(r.text ?? '', r.ok ? 'good' : 'warn');
    } else if (act === 'ctime') ctx.toast(ctx.cmd({ type: 'creative', action: 'time', hour: Number(el.dataset.h) }).text ?? '', 'good');
    else if (act === 'cweather') ctx.toast(ctx.cmd({ type: 'creative', action: 'weather', kind: el.dataset.kind as 'auto' }).text ?? '', 'good');
    else return false;
    return true;
  }

  render(ctx: InvContext): string {
    const chip = (act: string, label: string, attrs: string, on: boolean) => `<button class="chip sm ${on ? 'on' : ''}" data-act="${act}" ${attrs}>${label}</button>`;
    const ids = Object.keys(ITEMS).map(Number).filter((i) => ITEMS[i]);
    const list = ids
      .filter((i) => this.cat === 'all' || itemSubs(i).some((s) => s === this.cat))
      .sort((a, b) => ITEM_SUBS.findIndex((c) => c.id === itemSubs(a)[0]) - ITEM_SUBS.findIndex((c) => c.id === itemSubs(b)[0]) || a - b);
    const cells = list.map((i) => cellHtml({ key: i, act: 'cgive', tip: `${itemTip(ctx.sim, i)}\n\n누르면 ${this.qty}개를 받는다` })).join('');
    return `<div class="sect"><div class="shead"><b>받을 개수</b></div><div class="chipbar2">${QTY.map((n) => chip('cqty', `${n}`, `data-n="${n}"`, this.qty === n)).join('')}</div></div>` +
      `<div class="sect"><div class="shead"><b>시각</b></div><div class="chipbar2">${TIMES.map(([l, h]) => chip('ctime', l, `data-h="${h}"`, false)).join('')}</div><div class="shead"><b>날씨</b></div><div class="chipbar2">${WEATHER.map(([l, k]) => chip('cweather', l, `data-kind="${k}"`, ctx.sim.weatherOverride === (k === 'auto' ? null : k))).join('')}</div></div>` +
      `<div class="sect"><div class="shead"><b>아이템</b><span>${list.length}개</span></div><div class="chipbar2">${[{ id: 'all', name: '전체' }, ...ITEM_SUBS].map((c) => chip('ccat', c.name, `data-id="${c.id}"`, this.cat === c.id)).join('')}</div></div>` +
      `<div class="cells">${cells}</div>`;
  }
}
