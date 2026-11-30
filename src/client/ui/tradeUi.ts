/** 거래 창: 상인의 물건(사기)과 내 물건(팔기), 내 금화 */
import { ITEMS } from '../../shared/gameplay/items';
import { cellHtml } from './itemCell';
import { iconImg } from './itemIconUi';
import type { TradeQuote } from '../../shared/systems/trade';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

export interface TradeHandlers {
  /** 사기: 아이템 id, 개수 → 결과 문구 */
  buy(item: number, n: number): void;
  /** 팔기: 키(배치 키일 수 있다), 개수 */
  sell(key: number, n: number): void;
  hire(): void;
  accept(offerId: string): void;
  turnIn(): void;
  close(): void;
}

export class TradeUi {
  constructor(private readonly h: TradeHandlers) {
    $('tradeBody').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-act]') as HTMLButtonElement | null;
      if (!b || b.disabled) return;
      const n = Number(b.dataset.n ?? 1);
      if (b.dataset.act === 'tsel') {
        const next = { side: b.dataset.side as 'buy' | 'sell', item: Number(b.dataset.item) };
        this.sel = this.sel && this.sel.side === next.side && this.sel.item === next.item ? null : next;
        this.render(this.lastQ, this.lastNote);
        return;
      }
      if (b.dataset.act === 'buy') this.h.buy(Number(b.dataset.item), n);
      else if (b.dataset.act === 'sell') this.h.sell(Number(b.dataset.item), n);
      else if (b.dataset.act === 'hire') this.h.hire();
      else if (b.dataset.act === 'accept') this.h.accept(b.dataset.offer!);
      else if (b.dataset.act === 'turnin') this.h.turnIn();
    });
    $('btnTradeClose').addEventListener('click', () => this.h.close());
  }

  /** 눌러서 고른 물건 (사기 또는 팔기) */
  private sel: { side: 'buy' | 'sell'; item: number } | null = null;
  private lastQ: TradeQuote | null = null;
  private lastNote = '';

  render(q: TradeQuote | null, note = ''): void {
    this.lastQ = q;
    this.lastNote = note;
    if (!q) {
      $('tradeBody').innerHTML = '<p>상인이 너무 멀어졌다.</p>';
      return;
    }
    $('tradeTitle').textContent = `${q.name} — ${q.title}`;
    $('tradeCoins').textContent = `내 금화 ${q.coins}냥`;
    $('tradeNote').textContent = note;
    // 물건은 공용 아이템 칸으로: 누르면 고르고, 아래 바에서 사고 판다. 칸 왼쪽 위의 숫자는 값(냥)이다
    const price = (p: number) => `<s class="pricebadge">${p}</s>`;
    const wares = q.wares
      .map((w) => cellHtml({ key: w.item, qty: `${w.stock}`, dim: w.stock <= 0 || q.coins < w.price, sel: this.sel?.side === 'buy' && this.sel.item === w.item, act: 'tsel', attrs: `data-side="buy" data-item="${w.item}"`, tip: `${ITEMS[w.item].name}\n${w.price}냥 · 재고 ${w.stock}` }).replace('</div>', `${price(w.price)}</div>`))
      .join('');
    const sells = q.sellable
      .map((s) => cellHtml({ key: s.key, qty: s.n > 1 ? `${s.n}` : '', dim: s.price <= 0, sel: this.sel?.side === 'sell' && this.sel.item === s.key, act: 'tsel', attrs: `data-side="sell" data-item="${s.key}"`, tip: `${s.label} ×${s.n}\n${s.price > 0 ? `${s.price}냥에 팔 수 있다` : '사 주지 않는다'}` }).replace('</div>', `${s.price > 0 ? price(s.price) : ''}</div>`))
      .join('');
    const bar = this.selectedBar(q);
    const hire = q.hire
      ? `<section class="isec"><h3>선원 고용 <small>배 위에 서서 고용하면 그 배에 탄다 · 지시: V 돛 · X 닻 · C 노 · G 목적지 · B 정지</small></h3>
        <div class="irow"><span class="nm">선원 한 명 <small>지금 ${q.hire.crew}/${q.hire.max}명</small></span><span class="ms">${q.hire.cost}냥</span>
        <button class="mini" data-act="hire" ${q.hire.onShip && q.hire.crew < q.hire.max && q.coins >= q.hire.cost ? '' : 'disabled'}>고용</button></div>
        ${q.hire.onShip ? '' : '<small>고용하려면 배 위에 서 있어야 한다</small>'}</section>`
      : '';
    const quests = `<section class="isec"><h3>의뢰 <small>길드 평판 ${Math.round(q.rep)} (${q.repTitle}) — 평판이 높으면 값을 깎아 준다</small></h3>
      ${q.refuses ? '<small>상인 길드가 당신을 믿지 않아 거래도 의뢰도 받아 주지 않는다.</small>' : ''}
      ${q.deliver > 0 ? `<div class="irow"><span class="nm">이 항구로 온 배달 ${q.deliver}건</span><button class="mini" data-act="turnin">배달 완료</button></div>` : ''}
      ${q.offers.map((o) => `<div class="irow"><span class="nm"><b>${o.title}</b><small>${o.desc} · 보상 ${o.reward.coins}냥</small></span><button class="mini" data-act="accept" data-offer="${o.id}">받기</button></div>`).join('') || (q.refuses ? '' : '<small>오늘은 새 의뢰가 없다</small>')}</section>`;
    $('tradeBody').innerHTML = `${quests}${hire}<section class="isec"><h3>상인의 물건 <small>누르면 고른다 · 칸의 숫자: 값(위), 재고(아래)</small></h3><div class="cells">${wares}</div>${wares ? '' : '<p>팔 물건이 없다</p>'}</section>
      <section class="isec"><h3>내 물건 <small>신선도가 떨어지면 값이 깎인다</small></h3><div class="cells">${sells}</div>${sells ? '' : '<p>팔 물건이 없다</p>'}</section>${bar}`;
  }

  /** 고른 물건: 이름과 값, 사기/팔기 단추 */
  private selectedBar(q: TradeQuote): string {
    if (!this.sel) return '<div class="hint">물건을 눌러 고르세요</div>';
    if (this.sel.side === 'buy') {
      const w = q.wares.find((x) => x.item === this.sel!.item);
      if (!w) return '';
      return `<div class="rdetail"><div class="dhead">${iconImg(w.item)}<b>${ITEMS[w.item].name}</b><small>${w.price}냥 · 재고 ${w.stock}</small></div><div class="cacts"><button class="mini" data-act="buy" data-item="${w.item}" data-n="1" ${w.stock > 0 && q.coins >= w.price ? '' : 'disabled'}>1개 사기</button><button class="mini" data-act="buy" data-item="${w.item}" data-n="5" ${w.stock >= 5 && q.coins >= w.price * 5 ? '' : 'disabled'}>5개 사기</button></div></div>`;
    }
    const sl = q.sellable.find((x) => x.key === this.sel!.item);
    if (!sl) return '';
    return `<div class="rdetail"><div class="dhead">${iconImg(sl.key)}<b>${sl.label}</b><small>${sl.price > 0 ? `${sl.price}냥` : '사 주지 않는다'} · ${sl.n}개</small></div><div class="cacts"><button class="mini" data-act="sell" data-item="${sl.key}" data-n="1" ${sl.price > 0 ? '' : 'disabled'}>1개 팔기</button><button class="mini" data-act="sell" data-item="${sl.key}" data-n="${sl.n}" ${sl.price > 0 && sl.n > 1 ? '' : 'disabled'}>전부 팔기</button></div></div>`;
  }
}
