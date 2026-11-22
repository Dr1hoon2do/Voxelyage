/** 거래 창: 상인의 물건(사기)과 내 물건(팔기), 내 금화 */
import { ITEMS } from '../../shared/gameplay/items';
import type { TradeQuote } from '../../shared/systems/trade';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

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
      const b = (e.target as HTMLElement).closest('button[data-act]') as HTMLButtonElement | null;
      if (!b) return;
      const n = Number(b.dataset.n ?? 1);
      if (b.dataset.act === 'buy') this.h.buy(Number(b.dataset.item), n);
      else if (b.dataset.act === 'sell') this.h.sell(Number(b.dataset.item), n);
      else if (b.dataset.act === 'hire') this.h.hire();
      else if (b.dataset.act === 'accept') this.h.accept(b.dataset.offer!);
      else if (b.dataset.act === 'turnin') this.h.turnIn();
    });
    $('btnTradeClose').addEventListener('click', () => this.h.close());
  }

  render(q: TradeQuote | null, note = ''): void {
    if (!q) {
      $('tradeBody').innerHTML = '<p>상인이 너무 멀어졌다.</p>';
      return;
    }
    $('tradeTitle').textContent = `${q.name} — ${q.title}`;
    $('tradeCoins').textContent = `내 금화 ${q.coins}냥`;
    $('tradeNote').textContent = note;
    const wares = q.wares
      .map((w) => {
        const d = ITEMS[w.item];
        const can = w.stock > 0 && q.coins >= w.price;
        return `<div class="irow"><i style="background:${hex(d.hex)}"></i>
          <span class="nm">${d.name} <small>재고 ${w.stock}</small></span>
          <span class="ms">${w.price}냥</span>
          <button class="mini" data-act="buy" data-item="${w.item}" data-n="1" ${can ? '' : 'disabled'}>사기</button>
          <button class="mini" data-act="buy" data-item="${w.item}" data-n="5" ${w.stock >= 5 && q.coins >= w.price * 5 ? '' : 'disabled'}>×5</button>
        </div>`;
      })
      .join('');
    const sells = q.sellable
      .map((s) => {
        const d = ITEMS[s.key];
        return `<div class="irow"><i style="background:${hex(d.hex)}"></i>
          <span class="nm">${s.label} <b>×${s.n}</b></span>
          <span class="ms">${s.price > 0 ? `${s.price}냥` : '—'}</span>
          <button class="mini" data-act="sell" data-item="${s.key}" data-n="1" ${s.price > 0 ? '' : 'disabled'}>팔기</button>
          <button class="mini" data-act="sell" data-item="${s.key}" data-n="${s.n}" ${s.price > 0 && s.n > 1 ? '' : 'disabled'}>전부</button>
        </div>`;
      })
      .join('');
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
    $('tradeBody').innerHTML = `${quests}${hire}<section class="isec"><h3>상인의 물건 <small>살 때는 기본값의 1.3배</small></h3>${wares || '<p>팔 물건이 없다</p>'}</section>
      <section class="isec"><h3>내 물건 <small>팔 때는 0.55배, 신선도가 떨어지면 더 깎인다</small></h3>${sells || '<p>팔 물건이 없다</p>'}</section>`;
  }
}
