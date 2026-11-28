/**
 * 가방 화면 (모바일과 PC 공용): 왼쪽은 분류(전체, 도구, 재료 …, 제작, 주변 바닥, 가까운 작업대), 오른쪽은 고른 분류의 목록.
 * 목록의 아이템은 긴 바 한 줄(이미지, 이름, 개수나 내구도, 무게)이고, 누르거나(PC는 우클릭) 하면 행동 단추가 펼쳐진다.
 * 가까이(약 2m)에 작업대가 있으면 분류에 나타나고 멀어지면 사라진다. 화면이 열려 있어도 게임은 계속 흐르므로 주기적으로 다시 그린다.
 */
import { ITEMS } from '../../shared/gameplay/items';
import { baseOf } from '../../shared/gameplay/batch';
import { isInstanceKey } from '../../shared/gameplay/itemInstances';
import { formatAmount } from '../../shared/gameplay/units';
import { CONFIG } from '../../shared/core/config';
import { CraftPanel } from './craftPanel';
import { StationPanel, nearbyStations, type StationEntry } from './stationPanel';
import { CAT_NAME, fmtKg, hexOf, itemCat, itemTooltip, type ItemCat } from './itemInfo';
import { esc, type InvContext } from './invContext';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
type Slot = 'left' | 'right' | 'back';
const SLOT_NAME: Record<Slot, string> = { left: '왼손', right: '오른손', back: '등' };
const TIER_TEXT = ['편안함', '무거움 (이동 -20%)', '아주 무거움 (이동 -50%, 달리기·점프 불가)', '짓눌림 (이동 -75%, 체력이 깎인다)'];
const NAV: { id: string; name: string }[] = [
  { id: 'all', name: '전체' },
  { id: 'tool', name: CAT_NAME.tool },
  { id: 'material', name: CAT_NAME.material },
  { id: 'food', name: CAT_NAME.food },
  { id: 'block', name: CAT_NAME.block },
  { id: 'equip', name: '장비' },
  { id: 'ground', name: '주변 바닥' },
  { id: 'craft', name: '제작' },
];

export class InventoryScreen {
  private ctx: InvContext | null = null;
  private cat = 'all';
  private open_: string | null = null; // 행동 단추가 펼쳐진 행의 키
  private readonly craft = new CraftPanel();
  private readonly station = new StationPanel();
  private stations: StationEntry[] = [];
  private timer = 0;
  private pressing = false;
  private last = { sum: '', nav: '', body: '' };

  constructor(private readonly onClose: () => void) {
    const root = $('scrInv');
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('contextmenu', (e) => {
      const row = (e.target as HTMLElement).closest('.ir[data-key]') as HTMLElement | null;
      if (!row) return;
      e.preventDefault();
      this.open_ = row.dataset.key!;
      this.render();
    });
    root.addEventListener('change', (e) => {
      if (this.craft.change(e.target as HTMLSelectElement)) this.render();
    });
    $('btnInvClose').addEventListener('click', () => this.onClose());
    // 손가락(마우스)을 누르고 있는 동안에는 다시 그리지 않는다: 누른 단추가 사라지면 눌림이 사라진다
    const scr = $('scrInv');
    scr.addEventListener('pointerdown', () => (this.pressing = true), true);
    window.addEventListener('pointerup', () => (this.pressing = false), true);
    window.addEventListener('pointercancel', () => (this.pressing = false), true);
  }

  /** 화면을 연다. station 을 주면 그 작업대 분류를 바로 보여 준다 */
  show(ctx: InvContext, stationId?: string): void {
    this.ctx = ctx;
    this.last = { sum: '', nav: '', body: '' };
    this.cat = stationId ? `st:${stationId}` : this.cat.startsWith('st:') ? 'all' : this.cat;
    this.open_ = null;
    this.render();
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => {
      const a = document.activeElement;
      if (a && a.tagName === 'SELECT' && $('invRoot').contains(a)) return; // 고르는 중에는 다시 그리지 않는다
      if (this.pressing) return;
      this.render();
    }, 400);
  }

  hide(): void {
    window.clearInterval(this.timer);
    this.ctx = null;
  }

  /** 열려 있으면 다시 그린다 */
  render(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    this.stations = nearbyStations(ctx);
    if (this.cat.startsWith('st:') && !this.stations.some((s) => `st:${s.id}` === this.cat)) this.cat = 'all'; // 멀어진 작업대 분류는 사라진다
    // 왼쪽: 무게와 분류
    const w = inv.effectiveWeight(), lim = inv.carryLimit(), hard = inv.hardLimit();
    const tier = inv.overloadTier();
    const marks = [CONFIG.inventory.tier1, CONFIG.inventory.tier2, CONFIG.inventory.tier3].map((m) => `<b style="left:${((m * lim) / hard) * 100}%"></b>`).join('');
    const sum = `<div class="wline"><span>무게 <b>${fmtKg(w)}</b> / ${fmtKg(lim)} kg</span><span class="tier t${tier}">${TIER_TEXT[tier]}</span></div><div class="wbar"><i class="t${tier}" style="width:${Math.min(100, (w / hard) * 100)}%"></i>${marks}</div><small>최대 ${fmtKg(hard)} kg까지 들 수 있다</small>`;
    this.put('sum', 'invSummary', sum);
    const navHtml = [...NAV.map((n) => this.navBtn(n.id, n.name, n.id === 'ground' ? this.groundCount() : 0)), ...this.stations.map((s) => this.navBtn(`st:${s.id}`, s.title, 0, 'st'))].join('');
    this.put('nav', 'invNav', navHtml);
    // 오른쪽
    let body = '';
    if (this.cat === 'craft') body = this.craft.render(ctx);
    else if (this.cat === 'equip') body = this.equipHtml(ctx);
    else if (this.cat === 'ground') body = this.groundHtml(ctx);
    else if (this.cat.startsWith('st:')) {
      const st = this.stations.find((s) => `st:${s.id}` === this.cat)!;
      body = this.station.render(st, ctx);
    } else body = this.itemsHtml(ctx, this.cat);
    this.put('body', 'invBody', body);
  }

  /** 내용이 바뀌었을 때만 갈아 끼운다 (같은 내용이면 요소를 그대로 둔다) */
  private put(slot: 'sum' | 'nav' | 'body', id: string, html: string): void {
    if (this.last[slot] === html) return;
    this.last[slot] = html;
    $(id).innerHTML = html;
  }

  private navBtn(id: string, name: string, badge = 0, cls = ''): string {
    return `<button class="nav ${cls} ${id === this.cat ? 'on' : ''}" data-act="cat" data-cat="${id}">${esc(name)}${badge ? `<em>${badge}</em>` : ''}</button>`;
  }

  private groundCount(): number {
    const c = this.ctx!;
    return c.sim.dropSystem.nearby(c.player, 4).length;
  }

  /** 내가 가진 것의 행 목록 (분류별) */
  private itemsHtml(ctx: InvContext, cat: string): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const hour = inv.clock?.hourStamp ?? null;
    const keys = inv.allKeys().filter((k) => (cat === 'all' ? true : itemCat(k) === (cat as ItemCat)));
    keys.sort((a, b) => baseOf(a) - baseOf(b) || a - b);
    const rows: string[] = [];
    for (const k of keys) {
      const n = inv.count(k);
      if (n < 1) continue;
      rows.push(this.itemRow(ctx, k, n, hour));
    }
    return rows.join('') || '<div class="iempty">비어 있다</div>';
  }

  private itemRow(ctx: InvContext, key: number, n: number, hour: number | null): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const d = ITEMS[baseOf(key)];
    const slot = inv.slotOf(key);
    const inst = isInstanceKey(key) ? sim.items.get(key) : undefined;
    const dur = inst && inst.maxDurability > 0 ? Math.max(0, inst.durability / inst.maxDurability) : null;
    const tag = slot ? `<em class="tag">${SLOT_NAME[slot]}</em>` : '';
    const worn = d.kind === 'container' ? inv.bags.some((b) => b.item === d.id && b.worn) : false;
    const wornTag = worn ? '<em class="tag">멤</em>' : '';
    const qty = dur !== null ? `<div class="dur${dur < 0.25 ? ' low' : ''}"><b style="width:${Math.round(dur * 100)}%"></b></div>` : `<div class="qty">${formatAmount(key, n)}</div>`;
    const label = inv.labelOf(key, hour).replace(/ \(내구 \d+%\)$/, '');
    const open = this.open_ === String(key);
    const acts = open ? `<div class="iacts">${this.actions(ctx, key, n)}</div>` : '';
    return `<div class="ir ${open ? 'open' : ''}" data-act="row" data-key="${key}" title="${esc(itemTooltip(sim, key, n))}"><i style="background:${hexOf(d.hex)}"></i><div class="nm"><b>${esc(label)}</b>${tag}${wornTag}</div>${qty}<div class="wt">${fmtKg(inv.keyMass(key) * n)} kg</div></div>${acts}`;
  }

  private actions(ctx: InvContext, key: number, n: number): string {
    const inv = ctx.sim.inventoryOf(ctx.player);
    const d = ITEMS[baseOf(key)];
    const b = (act: string, label: string, extra = '') => `<button class="mini" data-act="${act}" data-key="${key}" ${extra}>${label}</button>`;
    const out: string[] = [];
    const slot = inv.slotOf(key);
    if (d.kind === 'container') {
      const idx = inv.bags.findIndex((x) => x.item === d.id);
      if (d.reduction !== undefined) out.push(inv.bags[idx]?.worn ? b('bagOff', '벗기') : b('bagOn', '메기', `data-bag="${idx}"`));
    } else {
      if (slot === 'left' || slot === 'right') out.push(b('unequip', `${SLOT_NAME[slot]}에서 내려놓기`, `data-slot="${slot}"`));
      if (slot !== 'right') out.push(b('equip', '오른손에 들기', 'data-slot="right"'));
      if (slot !== 'left') out.push(b('equip', '왼손에 들기', 'data-slot="left"'));
      if (d.kind === 'tool') out.push(slot === 'back' ? b('unequip', '등에서 내리기', 'data-slot="back"') : b('equip', '등에 걸기', 'data-slot="back"'));
      if (d.food) out.push(b('eat', '먹기'));
    }
    out.push(b('drop', '버리기 1', 'data-n="1"'));
    if (n > 1) out.push(b('drop', `전부 버리기`, `data-n="${n}"`));
    return out.join('') + `<small>${(d.hands ?? 1) === 2 && d.kind === 'tool' ? '양손 도구: 두 손을 쓴다' : d.kind === 'tool' ? '한손 도구' : ''}</small>`;
  }

  /** 장비: 왼손, 오른손, 등, 배낭 */
  private equipHtml(ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const hour = inv.clock?.hourStamp ?? null;
    const slotRow = (slot: Slot) => {
      let k = inv.slots[slot];
      const locked = k === -1;
      if (locked) k = inv.slots[slot === 'left' ? 'right' : 'left'];
      const label = k > 0 ? esc(inv.labelOf(k, hour)) : '비어 있음';
      const btn = k > 0 && !locked ? `<button class="mini" data-act="unequip" data-slot="${slot}">내려놓기</button>` : '';
      return `<div class="ir"><div class="nm"><b>${SLOT_NAME[slot]}</b><small>${locked ? `양손 도구: ${label}` : label}</small></div>${btn}</div>`;
    };
    const bags = inv.bags.map((bag, i) => {
      const d = ITEMS[bag.item];
      if (d.reduction === undefined) return '';
      const info = `들 수 있는 무게 +${d.carryBonus ?? 0}kg · 안의 짐 무게 -${Math.round((d.reduction ?? 0) * 100)}%`;
      return `<div class="ir"><div class="nm"><b>${d.name}</b><small>${bag.worn ? '메고 있다' : '벗어 두었다'} · ${info}</small></div><button class="mini" data-act="${bag.worn ? 'bagOff' : 'bagOn'}" data-bag="${i}">${bag.worn ? '벗기' : '메기'}</button></div>`;
    });
    return `<div class="sect"><div class="shead"><b>손과 등</b><span>장비한 도구는 무게가 절반</span></div>${(['left', 'right', 'back'] as Slot[]).map(slotRow).join('')}</div><div class="sect"><div class="shead"><b>배낭</b></div>${bags.join('') || '<div class="iempty">배낭이 없다</div>'}</div><small class="note">머리, 몸, 다리, 발 장비는 옷 아이템이 생기면 여기에 추가된다</small>`;
  }

  /** 주변 바닥의 아이템 */
  private groundHtml(ctx: InvContext): string {
    const { sim, player } = ctx;
    const list = sim.dropSystem.nearby(player, 4);
    if (!list.length) return '<div class="iempty">가까이에 떨어진 것이 없다</div>';
    const hour = sim.inventoryOf(player).clock?.hourStamp ?? null;
    const inv = sim.inventoryOf(player);
    const rows = list.slice(0, 40).map(({ drop, dist }) => {
      const d = ITEMS[baseOf(drop.item)];
      const label = inv.labelOf(drop.item, hour);
      return `<div class="ir" title="${esc(itemTooltip(sim, drop.item, drop.n))}"><i style="background:${hexOf(d.hex)}"></i><div class="nm"><b>${esc(label)}</b><small>${dist.toFixed(1)}m</small></div><div class="qty">${formatAmount(drop.item, drop.n)}</div><div class="wt">${fmtKg(inv.keyMass(drop.item) * drop.n)} kg</div><button class="mini" data-act="pick" data-drop="${drop.id}">줍기</button></div>`;
    });
    return `<div class="ir"><button class="mini" data-act="pickAll">전부 줍기</button><small>무게 한도까지만 든다</small></div>${rows.join('')}`;
  }

  private onClick(e: MouseEvent): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
    if (!el || (el as HTMLButtonElement).disabled) return;
    const act = el.dataset.act!;
    const key = Number(el.dataset.key);
    const inv = ctx.sim.inventoryOf(ctx.player);
    const toast = (r: { ok: boolean; text?: string }) => {
      if (r.text) ctx.toast(r.text, r.ok ? 'good' : 'warn');
    };
    if (act === 'cat') {
      this.cat = el.dataset.cat!;
      this.open_ = null;
    } else if (act === 'row') this.open_ = this.open_ === String(key) ? null : String(key);
    else if (act === 'equip') toast(ctx.cmd({ type: 'equip', slot: el.dataset.slot as Slot, item: key }));
    else if (act === 'unequip') ctx.cmd({ type: 'unequip', slot: el.dataset.slot as Slot });
    else if (act === 'eat') {
      ctx.cmd({ type: 'equip', slot: inv.active, item: key });
      toast(ctx.cmd({ type: 'eat' }));
    } else if (act === 'drop') {
      const d = ctx.dropDir();
      toast(ctx.cmd({ type: 'drop', item: key, n: Number(el.dataset.n), dir: d }));
    } else if (act === 'bagOn') ctx.cmd({ type: 'wear', bag: Number(el.dataset.bag) });
    else if (act === 'bagOff') ctx.cmd({ type: 'wear', bag: -1 });
    else if (act === 'pick') toast(ctx.cmd({ type: 'pickup', drop: Number(el.dataset.drop) }));
    else if (act === 'pickAll') for (const { drop } of ctx.sim.dropSystem.nearby(ctx.player, 4)) ctx.cmd({ type: 'pickup', drop: drop.id });
    else if (this.craft.click(act, el, ctx)) {
      /* 처리됨 */
    } else {
      const st = this.stations.find((s) => `st:${s.id}` === this.cat);
      if (!st || !this.station.click(act, el, st, ctx)) return;
    }
    this.render();
  }
}
