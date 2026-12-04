/** 상인 상호작용: 의뢰, 선원 고용, 구매, 판매 (인벤토리 화면 왼쪽에 뜬다) */
import { ITEMS } from '../../shared/gameplay/items';
import type { ClientCommand } from '../../shared/protocol';
import { cellHtml } from './itemCell';
import { iconImg } from './itemIconUi';
import { esc, type InvContext } from './invContext';
import type { InteractionTarget, TargetTab } from './interactionTarget';
import type { TradeQuote } from '../../shared/systems/trade';

export interface TradeHandlers {
  /** 거래 한 건을 하고 결과 문구를 돌려준다 (접속자는 호스트가 정한 결과가 곧 돌아온다) */
  act(cmd: ClientCommand): void;
}

export class TradePanel implements InteractionTarget {
  private sel: { side: 'buy' | 'sell'; item: number } | null = null;
  private note = '';

  constructor(
    private readonly npc: number,
    private readonly h: TradeHandlers,
  ) {}

  setNote(text: string): void {
    this.note = text;
  }

  private quote(ctx: InvContext): TradeQuote | null {
    return ctx.sim.tradeQuote(ctx.player, this.npc);
  }

  tabs(ctx: InvContext): TargetTab[] {
    const q = this.quote(ctx);
    return [
      { id: 'quest', label: '의뢰' },
      ...(q?.hire ? [{ id: 'hire', label: '선원 고용' }] : []),
      { id: 'buy', label: '구매' },
      { id: 'sell', label: '판매' },
    ];
  }

  render(tab: string, ctx: InvContext): string {
    const q = this.quote(ctx);
    if (!q) return '<div class="iempty">상인이 너무 멀어졌다</div>';
    const head = `<div class="sect"><div class="shead"><b>${esc(q.name)} <small>${esc(q.title)}</small></b><span>내 금화 ${q.coins}냥</span></div>${this.note ? `<div class="cstatus">${esc(this.note)}</div>` : ''}</div>`;
    const body = tab === 'quest' ? this.quests(q) : tab === 'hire' ? this.hire(q) : tab === 'sell' ? this.sell(q) : this.buy(q);
    return head + body;
  }

  private quests(q: TradeQuote): string {
    const rows = q.offers.map((o) => `<div class="irow"><span class="nm"><b>${esc(o.title)}</b><small>${esc(o.desc)} · 보상 ${o.reward.coins}냥</small></span><button class="mini" data-act="accept" data-offer="${o.id}">받기</button></div>`).join('');
    return `<div class="sect"><div class="shead"><b>의뢰</b><span>평판 ${Math.round(q.rep)} (${esc(q.repTitle)})</span></div>
      ${q.refuses ? '<small>상인 길드가 당신을 믿지 않는다</small>' : ''}
      ${q.deliver > 0 ? `<div class="irow"><span class="nm">이 항구로 온 배달 ${q.deliver}건</span><button class="mini" data-act="turnin">배달 완료</button></div>` : ''}
      ${rows || (q.refuses ? '' : '<div class="iempty">새 의뢰가 없다</div>')}</div>`;
  }

  private hire(q: TradeQuote): string {
    const hr = q.hire;
    if (!hr) return '<div class="iempty">선원을 구하지 않는다</div>';
    return `<div class="sect"><div class="shead"><b>선원 고용</b><span>${hr.crew}/${hr.max}명</span></div>
      <div class="irow"><span class="nm">선원 한 명</span><span class="ms">${hr.cost}냥</span>
      <button class="mini" data-act="hire" ${hr.onShip && hr.crew < hr.max && q.coins >= hr.cost ? '' : 'disabled'}>고용</button></div>
      ${hr.onShip ? '' : '<small>배 위에 서 있어야 한다</small>'}</div>`;
  }

  private buy(q: TradeQuote): string {
    const price = (p: number) => `<s class="pricebadge">${p}</s>`;
    const cells = q.wares
      .map((w) => cellHtml({ key: w.item, qty: `${w.stock}`, dim: w.stock <= 0 || q.coins < w.price, sel: this.sel?.side === 'buy' && this.sel.item === w.item, act: 'tsel', attrs: `data-side="buy" data-item="${w.item}"`, tip: `${ITEMS[w.item].name}\n${w.price}냥 · 재고 ${w.stock}` }).replace('</div>', `${price(w.price)}</div>`))
      .join('');
    return `${this.bar(q, 'buy')}<div class="sect"><div class="cells">${cells}</div>${cells ? '' : '<div class="iempty">팔 물건이 없다</div>'}</div>`;
  }

  private sell(q: TradeQuote): string {
    const price = (p: number) => `<s class="pricebadge">${p}</s>`;
    const cells = q.sellable
      .map((s) => cellHtml({ key: s.key, qty: s.n > 1 ? `${s.n}` : '', dim: s.price <= 0, sel: this.sel?.side === 'sell' && this.sel.item === s.key, act: 'tsel', attrs: `data-side="sell" data-item="${s.key}"`, tip: `${s.label} ×${s.n}\n${s.price > 0 ? `${s.price}냥에 팔 수 있다` : '사 주지 않는다'}` }).replace('</div>', `${s.price > 0 ? price(s.price) : ''}</div>`))
      .join('');
    return `${this.bar(q, 'sell')}<div class="sect"><div class="cells">${cells}</div>${cells ? '' : '<div class="iempty">팔 물건이 없다</div>'}</div>`;
  }

  /** 고른 물건: 이름과 값, 사기/팔기 단추 (목록 위에 둔다) */
  private bar(q: TradeQuote, side: 'buy' | 'sell'): string {
    if (!this.sel || this.sel.side !== side) return '';
    if (side === 'buy') {
      const w = q.wares.find((x) => x.item === this.sel!.item);
      if (!w) return '';
      return `<div class="rdetail"><div class="dhead">${iconImg(w.item)}<b>${ITEMS[w.item].name}</b><small>${w.price}냥 · 재고 ${w.stock}</small></div><div class="cacts"><button class="mini" data-act="buy" data-item="${w.item}" data-n="1" ${w.stock > 0 && q.coins >= w.price ? '' : 'disabled'}>1개 사기</button><button class="mini" data-act="buy" data-item="${w.item}" data-n="5" ${w.stock >= 5 && q.coins >= w.price * 5 ? '' : 'disabled'}>5개 사기</button></div></div>`;
    }
    const sl = q.sellable.find((x) => x.key === this.sel!.item);
    if (!sl) return '';
    return `<div class="rdetail"><div class="dhead">${iconImg(sl.key)}<b>${esc(sl.label)}</b><small>${sl.price > 0 ? `${sl.price}냥` : '사 주지 않는다'} · ${sl.n}개</small></div><div class="cacts"><button class="mini" data-act="sell" data-item="${sl.key}" data-n="1" ${sl.price > 0 ? '' : 'disabled'}>1개 팔기</button><button class="mini" data-act="sell" data-item="${sl.key}" data-n="${sl.n}" ${sl.price > 0 && sl.n > 1 ? '' : 'disabled'}>전부 팔기</button></div></div>`;
  }

  itemActions(key: number, ctx: InvContext): string {
    const sl = this.quote(ctx)?.sellable.find((x) => x.key === key);
    if (!sl || sl.price <= 0) return '';
    return `<button class="mini put" data-act="sell" data-item="${key}" data-n="1">1개 팔기 (${sl.price}냥)</button>${sl.n > 1 ? `<button class="mini put" data-act="sell" data-item="${key}" data-n="${sl.n}">전부 팔기</button>` : ''}`;
  }

  click(act: string, el: HTMLElement, _ctx: InvContext): boolean {
    const n = Number(el.dataset.n ?? 1);
    if (act === 'tsel') {
      const next = { side: el.dataset.side as 'buy' | 'sell', item: Number(el.dataset.item) };
      this.sel = this.sel && this.sel.side === next.side && this.sel.item === next.item ? null : next;
    } else if (act === 'buy') this.h.act({ type: 'buy', npc: this.npc, item: Number(el.dataset.item), n });
    else if (act === 'sell') this.h.act({ type: 'sell', npc: this.npc, key: Number(el.dataset.item), n });
    else if (act === 'hire') this.h.act({ type: 'hire', npc: this.npc });
    else if (act === 'accept') this.h.act({ type: 'quest', action: 'accept', npc: this.npc, id: el.dataset.offer! });
    else if (act === 'turnin') this.h.act({ type: 'quest', action: 'turnin', npc: this.npc });
    else return false;
    return true;
  }
}
