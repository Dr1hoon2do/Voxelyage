/**
 * TradeSystem — 상인과의 사고팔기. 거래는 전부 아니면 전무다: 돈·재고·자리가 모자라면 아무것도 바뀌지 않는다.
 * 화폐는 금화(Item.Coin) 아이템이다. 가격 보정(평판 등)은 priceMul 한 곳에서 더한다.
 */
import { Item } from '../gameplay/content/itemIds';
import { ITEMS } from '../gameplay/items';
import { isInstanceKey } from '../gameplay/itemInstances';
import { Npc } from '../npc/npc';
import { CREW_COST, MAX_CREW } from './crew';
import { repTitle } from './reputation';
import type { QuestData } from '../quests/quest';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

export const TRADE_REACH = 4.5;

export interface TradeResult {
  ok: boolean;
  text: string;
}

export interface TradeQuote {
  npc: number;
  name: string;
  title: string;
  coins: number;
  /** 사는 물건: 아이템 id, 값(개당), 재고 */
  wares: { item: number; price: number; stock: number }[];
  /** 파는 물건: 배치 키, 이름(신선도 포함), 개수, 값(개당). 사 주지 않으면 값 0 */
  sellable: { key: number; label: string; n: number; price: number }[];
  /** 선원 고용 (고용해 주는 상인만) */
  hire: { cost: number; crew: number; max: number; onShip: boolean } | null;
  /** 오늘 이 상인이 내놓는 의뢰, 여기로 배달할 화물이 있는 의뢰 수, 상인 길드 평판 */
  offers: QuestData[];
  deliver: number;
  rep: number;
  repTitle: string;
  refuses: boolean;
}

export class TradeSystem {
  constructor(private readonly sim: Sim) {}

  /** 거래 가격 보정 (나중에 평판·세력이 여기서 값을 움직인다) */
  priceMul(_p: PlayerState, _npc: Npc): number {
    return 1;
  }

  /** 평판에 따른 값 배율: 살 때 / 팔 때 */
  private buyMul(p: PlayerState, npc: Npc): number {
    return this.priceMul(p, npc) * this.sim.reputation.buyMul(p, npc.def.faction);
  }
  private sellMul(p: PlayerState, npc: Npc): number {
    return this.priceMul(p, npc) * this.sim.reputation.sellMul(p, npc.def.faction);
  }

  /** 닳은 도구는 값이 깎인다: 내구도 비율 (개별 아이템이 아니거나 내구도가 없으면 1) */
  private wearMul(key: number): number {
    const r = isInstanceKey(key) ? this.sim.items.durabilityRatio(key) : null;
    return r === null ? 1 : Math.max(0, r);
  }

  private partner(p: PlayerState, npcId: number): { npc: Npc; err?: TradeResult } {
    const e = this.sim.entities.get(npcId);
    const npc = e instanceof Npc ? e : undefined;
    if (!npc?.merchant) return { npc: npc as Npc, err: { ok: false, text: '거래할 수 없는 상대다' } };
    const w = npc.worldPos(this.sim);
    if (Math.hypot(w.x - p.x, w.z - p.z) > TRADE_REACH) return { npc, err: { ok: false, text: '너무 멀다' } };
    return { npc };
  }

  /** 지금 거래 창에 보여 줄 시세 */
  quote(p: PlayerState, npcId: number): TradeQuote | null {
    const { npc, err } = this.partner(p, npcId);
    if (err) return null;
    const m = npc.merchant!;
    const bmul = this.buyMul(p, npc), smul = this.sellMul(p, npc);
    const inv = this.sim.inventoryOf(p);
    const hour = this.sim.clock.hourStamp;
    const wares = m.def.wares
      .map((w) => ({ item: w.item, price: Math.max(1, Math.round(m.buyPrice(w.item) * bmul)), stock: m.stock[w.item] ?? 0 }))
      .filter((w) => w.price > 0);
    const sellable: TradeQuote['sellable'] = [];
    const seen = new Set<number>();
    const scan = (c: Record<number, number>) => {
      for (const k in c) {
        const key = Number(k);
        if (c[k] <= 0 || seen.has(key) || key === Item.Coin || ITEMS[key].kind === 'container') continue;
        seen.add(key);
        sellable.push({ key, label: inv.labelOf(key, hour), n: inv.count(key), price: Math.floor(m.sellPrice(key, hour) * smul * this.wearMul(key)) });
      }
    };
    scan(inv.pockets);
    for (const b of inv.bags) scan(b.contents);
    const ship = this.sim.crew.shipOf(p);
    const hire = m.def.hires ? { cost: CREW_COST, crew: ship ? this.sim.crew.crewOf(ship.id).length : 0, max: MAX_CREW, onShip: !!ship } : null;
    const rep = this.sim.reputation.get(p.id, npc.def.faction ?? 'merchants');
    const refuses = this.sim.reputation.refuses(p, npc.def.faction);
    const deliver = this.sim.progress.of(p.id).quests.filter((q) => (npc.kind === 'guildmaster' ? q.kind === 'gather' : q.kind === 'delivery' && q.dest?.key === npc.key)).length;
    return {
      npc: npc.id, name: npc.name, title: npc.def.title, coins: inv.count(Item.Coin), wares, sellable, hire,
      offers: refuses ? [] : this.sim.quests.offers(npc, p),
      deliver, rep, repTitle: repTitle(rep), refuses,
    };
  }

  /** 상인에게 선원을 고용한다 (플레이어가 서 있는 배에 태운다) */
  hireCrew(p: PlayerState, npcId: number): TradeResult {
    const { npc, err } = this.partner(p, npcId);
    if (err) return err;
    if (!npc.merchant!.def.hires) return { ok: false, text: '이 상인은 선원을 소개해 주지 않는다' };
    return this.sim.crew.hire(p);
  }

  /** 상인에게서 산다 */
  buy(p: PlayerState, npcId: number, item: number, n = 1): TradeResult {
    const { npc, err } = this.partner(p, npcId);
    if (err) return err;
    const m = npc.merchant!;
    if (this.sim.reputation.refuses(p, npc.def.faction)) return { ok: false, text: '평판이 나빠 거래를 거절한다' };
    const unit = Math.max(1, Math.round(m.buyPrice(item) * this.buyMul(p, npc)));
    if (!m.buyPrice(item) || n < 1) return { ok: false, text: '팔지 않는 물건이다' };
    if ((m.stock[item] ?? 0) < n) return { ok: false, text: '재고가 모자란다' };
    const inv = this.sim.inventoryOf(p);
    const cost = unit * n;
    if (inv.count(Item.Coin) < cost) return { ok: false, text: `금화가 모자란다 (${cost}냥 필요)` };
    const snap = inv.snapshot();
    inv.remove(Item.Coin, cost);
    if (inv.add(item, n) < n) {
      inv.restore(snap);
      return { ok: false, text: '가방에 자리가 없다' };
    }
    m.stock[item] -= n;
    return { ok: true, text: `${ITEMS[item].name} ×${n} 구입 (−${cost}냥)` };
  }

  /** 상인에게 판다. key 는 배치 키(만든 시각이 붙은 더미)일 수 있다 */
  sell(p: PlayerState, npcId: number, key: number, n = 1): TradeResult {
    const { npc, err } = this.partner(p, npcId);
    if (err) return err;
    const m = npc.merchant!;
    const inv = this.sim.inventoryOf(p);
    if (n < 1 || inv.count(key) < n) return { ok: false, text: '그만큼 갖고 있지 않다' };
    if (key === Item.Coin) return { ok: false, text: '금화는 팔 수 없다' };
    if (this.sim.reputation.refuses(p, npc.def.faction)) return { ok: false, text: '평판이 나빠 거래를 거절한다' };
    const unit = Math.floor(m.sellPrice(key, this.sim.clock.hourStamp) * this.sellMul(p, npc) * this.wearMul(key));
    if (unit <= 0) return { ok: false, text: '이건 값을 쳐 주지 않는다' };
    inv.remove(key, n);
    if (isInstanceKey(key)) this.sim.items.delete(key); // 팔린 개별 아이템은 상인 재고(기본 id 개수)로만 남는다
    inv.add(Item.Coin, unit * n);
    m.take(key, n);
    return { ok: true, text: `${ITEMS[key].name} ×${n} 판매 (+${unit * n}냥)` };
  }
}
