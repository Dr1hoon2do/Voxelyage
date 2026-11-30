/**
 * 가방 화면 (모바일과 PC 공용).
 *  오른쪽: 내 인벤토리가 항상 보인다. 분류 칩(가로로 넘김)과 정렬 버튼이 위에 있고, 목록은 긴 바 한 줄씩이다.
 *  왼쪽: 위쪽 칩 줄(가로로 넘김)에서 장비, 제작, 주변 바닥, 가까운 작업대(약 2m 안)를 고르면 그 화면이 왼쪽에 뜬다.
 * 그래서 인벤토리를 보면서 제작하고, 줍고, 보관함을 쓴다. 화면이 열려 있어도 게임은 계속 흐르므로 주기적으로 다시 그린다.
 */
import { ITEMS } from '../../shared/gameplay/items';
import { baseOf } from '../../shared/gameplay/batch';
import { isInstanceKey } from '../../shared/gameplay/itemInstances';
import { formatAmount } from '../../shared/gameplay/units';
import { CONFIG } from '../../shared/core/config';
import { CraftPanel } from './craftPanel';
import { CreativePanel } from './creativePanel';
import { enableDragScroll } from './dragScroll';
import { StationPanel, nearbyStations, type StationEntry } from './stationPanel';
import { ITEM_CATS } from '../../shared/gameplay/itemCategories';
import { CAT_NAME, fmtKg, itemCat, itemTip, type ItemCat } from './itemInfo';
import { cellHtml, tipAttr } from './itemCell';
import { matches } from './search';
import { iconImg, toolIconOpts } from './itemIconUi';
import { esc, type InvContext } from './invContext';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
type Slot = 'left' | 'right' | 'back';
const SLOT_NAME: Record<Slot, string> = { left: '왼손', right: '오른손', back: '등' };
const TIER_TEXT = ['편안함', '무거움 (이동 -20%)', '아주 무거움 (이동 -50%, 달리기·점프 불가)', '짓눌림 (이동 -75%, 체력이 깎인다)'];
const FILTERS: { id: string; name: string }[] = [{ id: 'all', name: '전체' }, ...ITEM_CATS.map((c) => ({ id: c.id, name: c.chip }))];
type Sort = 'cat' | 'name' | 'weight' | 'value' | 'recent';
const SORT_NAME: Record<Sort, string> = { cat: '분류순', name: '이름순', weight: '무게순', value: '가치순', recent: '최근순' };
const SORT_NEXT: Record<Sort, Sort> = { cat: 'name', name: 'weight', weight: 'value', value: 'recent', recent: 'cat' };

/** 브라우저 저장소 (막혀 있어도 화면은 돌아간다) */
const store = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(`vox.inv.${k}`);
    } catch {
      return null;
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem(`vox.inv.${k}`, v);
    } catch {
      /* 저장 못 해도 괜찮다 */
    }
  },
};
/** 이 접속에서 이미 본 아이템(기본 id)과 처음 본 순서: 새 아이템 점과 최근순 정렬에 쓴다 */
const known = new Set<number>();
const firstSeen = new Map<number, number>();
let seq = 0;
const CAT_ORDER: ItemCat[] = ITEM_CATS.map((c) => c.id);

export class InventoryScreen {
  private ctx: InvContext | null = null;
  /** 왼쪽에 뜬 화면: equip, craft, ground, st:<작업대> */
  private left = 'equip';
  private filter = 'all';
  private sort: Sort = (store.get('sort') as Sort) in SORT_NAME ? (store.get('sort') as Sort) : 'cat';
  private view: 'grid' | 'list' = store.get('view') === 'list' ? 'list' : 'grid';
  private query = '';
  private favs = new Set<number>(JSON.parse(store.get('favs') ?? '[]') as number[]);
  private open_: string | null = null; // 눌러서 고른 아이템의 키 (상세 칸에 행동 단추가 뜬다)
  private inited = false;
  /** 상세 칸에 긴 설명(얻는 곳, 쓰임)을 펼쳤나 */
  private info = false;
  private readonly craft = new CraftPanel();
  private readonly creative = new CreativePanel();
  private readonly station = new StationPanel();
  private stations: StationEntry[] = [];
  private timer = 0;
  private pressing = false;
  private last = { sum: '', bar: '', left: '', filt: '', list: '', detail: '' };

  constructor(private readonly onClose: () => void) {
    const root = $('scrInv');
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('contextmenu', (e) => {
      const row = (e.target as HTMLElement).closest('#invList [data-act="row"]') as HTMLElement | null;
      if (!row) return;
      e.preventDefault();
      this.select(row.dataset.key!);
      this.render();
    });
    $('ctxSearch').addEventListener('input', (e) => {
      this.craft.query = this.creative.query = (e.target as HTMLInputElement).value;
      this.render();
    });
    $('ctxOnly').addEventListener('click', () => {
      this.craft.only = !this.craft.only;
      this.render();
    });
    $('invSearch').addEventListener('input', (e) => {
      this.query = (e.target as HTMLInputElement).value;
      this.open_ = null;
      this.render();
    });
    $('btnInvClose').addEventListener('click', () => this.onClose());
    // 손가락(마우스)을 누르고 있는 동안에는 다시 그리지 않는다: 누른 단추가 사라지면 눌림이 사라진다
    root.addEventListener('pointerdown', () => (this.pressing = true), true);
    window.addEventListener('pointerup', () => (this.pressing = false), true);
    window.addEventListener('pointercancel', () => (this.pressing = false), true);
    enableDragScroll($('ctxBar'));
    for (const id of ['ctxBody', 'invList', 'invSide', 'invDetail']) enableDragScroll($(id), 'y'); // 마우스로 끌어 넘기기 (터치는 기본 스크롤)
    $('btnSort').dataset.act = 'sort';
    $('btnView').dataset.act = 'view';
  }

  /** 화면을 연다. station 을 주면 그 작업대가 왼쪽에 바로 뜬다 */
  show(ctx: InvContext, stationId?: string): void {
    this.ctx = ctx;
    this.last = { sum: '', bar: '', left: '', filt: '', list: '', detail: '' };
    if (!this.inited) {
      // 처음 열 때 가진 것은 새 아이템이 아니다
      this.inited = true;
      for (const k of ctx.sim.inventoryOf(ctx.player).allKeys()) known.add(baseOf(k));
    }
    if (stationId) this.left = `st:${stationId}`;
    else if (this.left.startsWith('st:')) this.left = 'equip';
    this.open_ = null;
    this.render();
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => {
      if (this.pressing) return;
      this.render();
    }, 400);
  }

  hide(): void {
    window.clearInterval(this.timer);
    if (this.ctx) for (const k of this.ctx.sim.inventoryOf(this.ctx.player).allKeys()) known.add(baseOf(k)); // 열어 본 아이템은 더는 새것이 아니다
    this.ctx = null;
  }

  /** 아이템을 눌러 고른다 (같은 것을 다시 누르면 해제) */
  private select(key: string): void {
    this.open_ = this.open_ === key ? null : key;
    if (this.open_) known.add(baseOf(Number(key)));
  }

  render(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    this.stations = nearbyStations(ctx);
    if (this.left.startsWith('st:') && !this.stations.some((s) => `st:${s.id}` === this.left)) this.left = 'equip'; // 멀어진 작업대는 사라진다
    // 오른쪽 위: 무게
    const w = inv.effectiveWeight(), lim = inv.carryLimit(), hard = inv.hardLimit();
    const tier = inv.overloadTier();
    const marks = [CONFIG.inventory.tier1, CONFIG.inventory.tier2, CONFIG.inventory.tier3].map((m) => `<b style="left:${((m * lim) / hard) * 100}%"></b>`).join('');
    if (inv.creative) this.put('sum', 'invSummary', `<div class="wline"><span>무게 <b>${fmtKg(w)}</b> kg <small>(제한 없음)</small></span><span class="tier t0">크리에이티브</span></div>`);
    else this.put('sum', 'invSummary', `<div class="wline"><span>무게 <b>${fmtKg(w)}</b> / ${fmtKg(lim)} kg <small>(최대 ${fmtKg(hard)})</small></span><span class="tier t${tier}">${TIER_TEXT[tier]}</span></div><div class="wbar"><i class="t${tier}" style="width:${Math.min(100, (w / hard) * 100)}%"></i>${marks}</div>`);
    // 왼쪽 칩 줄
    const ground = sim.dropSystem.nearby(player, 4).length;
    const chips = [
      this.chip('ctx', 'left', 'equip', '장비'),
      this.chip('ctx', 'left', 'craft', '제작'),
      ...(sim.creative ? [this.chip('ctx', 'left', 'creative', '전체 아이템', 0, 'st')] : []),
      this.chip('ctx', 'left', 'ground', '주변 바닥', ground),
      ...this.stations.map((s) => this.chip('ctx', 'left', `st:${s.id}`, s.title, 0, 'st')),
    ].join('');
    this.put('bar', 'ctxBar', chips);
    // 왼쪽 본문
    let leftHtml = '';
    if (this.left === 'craft') leftHtml = this.craft.render(ctx);
    else if (this.left === 'creative') leftHtml = this.creative.render(ctx);
    else if (this.left === 'ground') leftHtml = this.groundHtml(ctx);
    else if (this.left.startsWith('st:')) leftHtml = this.station.render(this.stations.find((s) => `st:${s.id}` === this.left)!, ctx);
    else leftHtml = this.equipHtml(ctx);
    this.put('left', 'ctxBody', leftHtml);
    // 제작 화면에서만 위에 검색과 "만들 수 있는 것만" 이 보인다
    $('ctxTools').hidden = !(this.left === 'creative' || (this.left === 'craft' && this.craft.sub !== '도구 만들기'));
    $('ctxOnly').hidden = this.left === 'creative';
    $('ctxSearch').setAttribute('placeholder', this.left === 'creative' ? '아이템 검색 (초성도 됩니다)' : '만들 것 검색 (초성도 됩니다)');
    $('ctxOnly').classList.toggle('on', this.craft.only);
    // 오른쪽 칩과 정렬, 목록
    this.put('filt', 'invFilters', FILTERS.map((f) => this.chip('filter', 'filter', f.id, f.name)).join(''));
    $('btnSort').textContent = SORT_NAME[this.sort];
    $('btnView').textContent = this.view === 'grid' ? '칸' : '목록';
    this.put('list', 'invList', this.itemsHtml(ctx));
    this.put('detail', 'invDetail', this.detailHtml(ctx));
  }

  private chip(act: string, key: string, id: string, name: string, badge = 0, cls = ''): string {
    const on = (key === 'left' ? this.left : this.filter) === id;
    return `<button class="chip ${cls} ${on ? 'on' : ''}" data-act="${act}" data-id="${id}">${esc(name)}${badge ? `<em>${badge}</em>` : ''}</button>`;
  }

  /** 내용이 바뀌었을 때만 갈아 끼운다 (같은 내용이면 요소를 그대로 둔다) */
  private put(slot: 'sum' | 'bar' | 'left' | 'filt' | 'list' | 'detail', id: string, html: string): void {
    if (this.last[slot] === html) return;
    this.last[slot] = html;
    $(id).innerHTML = html;
  }

  /** 내 인벤토리: 장비 중인 것, 즐겨찾기가 맨 위, 그 아래는 정렬 방식대로. 칸 보기와 목록 보기 */
  private itemsHtml(ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const hour = inv.clock?.hourStamp ?? null;
    const keys = inv.allKeys().filter((k) => inv.count(k) > 0 && (this.filter === 'all' || itemCat(k) === (this.filter as ItemCat)) && matches(ITEMS[baseOf(k)]?.name ?? '', this.query));
    for (const k of keys) if (!firstSeen.has(k)) firstSeen.set(k, ++seq);
    const used = (k: number) => inv.slotOf(k) !== null;
    const fav = (k: number) => this.favs.has(baseOf(k));
    const name = (k: number) => ITEMS[baseOf(k)]?.name ?? '';
    const mass = (k: number) => inv.keyMass(k) * inv.count(k);
    const value = (k: number) => (ITEMS[baseOf(k)]?.value ?? 0) * inv.count(k);
    const order = (a: number, b: number) => {
      if (used(a) !== used(b)) return used(a) ? -1 : 1;
      if (fav(a) !== fav(b)) return fav(a) ? -1 : 1;
      if (this.sort === 'name') return name(a).localeCompare(name(b), 'ko') || a - b;
      if (this.sort === 'weight') return mass(b) - mass(a) || a - b;
      if (this.sort === 'value') return value(b) - value(a) || a - b;
      if (this.sort === 'recent') return (firstSeen.get(b) ?? 0) - (firstSeen.get(a) ?? 0);
      return CAT_ORDER.indexOf(itemCat(a)) - CAT_ORDER.indexOf(itemCat(b)) || baseOf(a) - baseOf(b) || a - b;
    };
    keys.sort(order);
    const out: string[] = [];
    let group = '', cells: string[] = [];
    const flush = () => {
      if (cells.length) out.push(`<div class="cells">${cells.join('')}</div>`);
      cells = [];
    };
    for (const k of keys) {
      const g = used(k) ? '장비 중' : fav(k) ? '즐겨찾기' : this.sort === 'cat' && this.filter === 'all' ? CAT_NAME[itemCat(k)] : '';
      if (g && g !== group) {
        flush();
        out.push(`<div class="grp">${g}</div>`);
      }
      if (g) group = g;
      if (this.view === 'grid') cells.push(this.itemCell(ctx, k, inv.count(k)));
      else {
        flush();
        out.push(this.itemRow(ctx, k, inv.count(k), hour));
      }
    }
    flush();
    return out.join('') || `<div class="iempty">${this.query ? '찾는 아이템이 없다' : '비어 있다'}</div>`;
  }

  private itemCell(ctx: InvContext, key: number, n: number): string {
    const { sim } = ctx;
    const inst = isInstanceKey(key) ? sim.items.get(key) : undefined;
    const dur = inst && inst.maxDurability > 0 ? Math.max(0, inst.durability / inst.maxDurability) : null;
    return cellHtml({ key, qty: dur !== null ? '' : n > 1 ? formatAmount(key, n) : '', dur, fav: this.favs.has(baseOf(key)), isNew: !known.has(baseOf(key)), sel: this.open_ === String(key), act: 'row', tip: itemTip(sim, key, n), icon: toolIconOpts(sim, key) });
  }

  private itemRow(ctx: InvContext, key: number, n: number, hour: number | null): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const slot = inv.slotOf(key);
    const inst = isInstanceKey(key) ? sim.items.get(key) : undefined;
    const dur = inst && inst.maxDurability > 0 ? Math.max(0, inst.durability / inst.maxDurability) : null;
    const tag = slot ? `<em class="tag">${SLOT_NAME[slot]}</em>` : '';
    const qty = dur !== null ? `<div class="dur${dur < 0.25 ? ' low' : ''}"><b style="width:${Math.round(dur * 100)}%"></b></div>` : `<div class="qty">${formatAmount(key, n)}</div>`;
    const label = inv.labelOf(key, hour).replace(/ \(내구 \d+%\)$/, '');
    const open = this.open_ === String(key);
    const dots = `${!known.has(baseOf(key)) ? '<u class="nw"></u>' : ''}${this.favs.has(baseOf(key)) ? '<u class="fv"></u>' : ''}`;
    return `<div class="ir ${open ? 'open' : ''}" data-act="row" data-key="${key}" ${tipAttr(itemTip(sim, key, n))}>${iconImg(key, toolIconOpts(sim, key))}<div class="nm"><b>${esc(label)}</b>${tag}${dots}</div>${qty}<div class="wt">${fmtKg(inv.keyMass(key) * n)} kg</div></div>`;
  }

  /** 고른 아이템의 상세: 이름, 설명(얻는 곳, 쓰임), 행동 단추 */
  private detailHtml(ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const key = this.open_ === null ? 0 : Number(this.open_);
    const n = key ? inv.count(key) : 0;
    if (!key || n <= 0) return '<div class="hint">아이템을 누르면 자세한 설명과 행동이 보입니다</div>';
    const hour = inv.clock?.hourStamp ?? null;
    const label = inv.labelOf(key, hour).replace(/ \(내구 \d+%\)$/, '');
    const isFav = this.favs.has(baseOf(key));
    const tip = itemTip(sim, key, n).split('\n');
    const head = tip.slice(1).map((l) => (l ? `<div>${esc(l)}</div>` : '<div class="gap"></div>')).join('');
    return `<div class="dhead">${iconImg(key, toolIconOpts(sim, key))}<b>${esc(label)}</b><button class="mini ${this.info ? 'on' : ''}" data-act="info">설명</button><button class="mini ${isFav ? 'on' : ''}" data-act="fav" data-key="${key}">${isFav ? '즐겨찾기 해제' : '즐겨찾기'}</button></div>${this.info ? `<div class="dtext">${head}</div>` : `<div class="dtext">${esc(tip[1] ?? '')}</div>`}<div class="iacts">${this.actions(ctx, key, n)}</div>`;
  }

  private actions(ctx: InvContext, key: number, n: number): string {
    const inv = ctx.sim.inventoryOf(ctx.player);
    const d = ITEMS[baseOf(key)];
    const b = (act: string, label: string, extra = '') => `<button class="mini" data-act="${act}" data-key="${key}" ${extra}>${label}</button>`;
    const out: string[] = [];
    // 왼쪽에 작업대가 열려 있으면 "넣기" 가 맨 앞에 온다 (눌러서 펼친 뒤 넣기를 눌러야 들어간다)
    const st = this.stations.find((s) => `st:${s.id}` === this.left);
    if (st) {
      for (const sl of this.station.slotsFor(st, key, ctx)) {
        out.push(`<button class="mini put" data-act="stPut" data-slot="${sl.slot}" data-item="${key}" data-n="${sl.step}">${esc(st.title)} ${sl.label}에 넣기</button>`);
        if (n > sl.step) out.push(`<button class="mini put" data-act="stPut" data-slot="${sl.slot}" data-item="${key}" data-n="all">전부 넣기</button>`);
      }
    }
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
    if (n > 1) out.push(b('drop', '전부 버리기', `data-n="${n}"`));
    return out.join('') + `<small>${(d.hands ?? 1) === 2 && d.kind === 'tool' ? '양손 도구: 두 손을 쓴다' : d.kind === 'tool' ? '한손 도구' : ''}</small>`;
  }

  /** 왼쪽 기본 화면: 손과 등, 배낭 */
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
    const inv = sim.inventoryOf(player);
    const hour = inv.clock?.hourStamp ?? null;
    const rows = list.slice(0, 40).map(({ drop, dist }) => {
      return `<div class="ir" ${tipAttr(itemTip(sim, drop.item, drop.n))}>${iconImg(drop.item)}<div class="nm"><b>${esc(inv.labelOf(drop.item, hour))}</b><small>${dist.toFixed(1)}m</small></div><div class="qty">${formatAmount(drop.item, drop.n)}</div><div class="wt">${fmtKg(inv.keyMass(drop.item) * drop.n)} kg</div><button class="mini" data-act="pick" data-drop="${drop.id}">줍기</button></div>`;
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
    if (act === 'ctx') this.left = el.dataset.id!;
    else if (act === 'filter') {
      this.filter = el.dataset.id!;
      this.open_ = null;
    } else if (act === 'sort') {
      this.sort = SORT_NEXT[this.sort];
      store.set('sort', this.sort);
    } else if (act === 'view') {
      this.view = this.view === 'grid' ? 'list' : 'grid';
      store.set('view', this.view);
    } else if (act === 'info') this.info = !this.info;
    else if (act === 'fav') {
      const b = baseOf(key);
      if (this.favs.has(b)) this.favs.delete(b);
      else this.favs.add(b);
      store.set('favs', JSON.stringify([...this.favs]));
    } else if (act === 'row') this.select(String(key));
    else if (act === 'equip') toast(ctx.cmd({ type: 'equip', slot: el.dataset.slot as Slot, item: key }));
    else if (act === 'unequip') ctx.cmd({ type: 'unequip', slot: el.dataset.slot as Slot });
    else if (act === 'eat') {
      ctx.cmd({ type: 'equip', slot: inv.active, item: key });
      toast(ctx.cmd({ type: 'eat' }));
    } else if (act === 'drop') toast(ctx.cmd({ type: 'drop', item: key, n: Number(el.dataset.n), dir: ctx.dropDir() }));
    else if (act === 'bagOn') ctx.cmd({ type: 'wear', bag: Number(el.dataset.bag) });
    else if (act === 'bagOff') ctx.cmd({ type: 'wear', bag: -1 });
    else if (act === 'pick') toast(ctx.cmd({ type: 'pickup', drop: Number(el.dataset.drop) }));
    else if (act === 'pickAll') for (const { drop } of ctx.sim.dropSystem.nearby(ctx.player, 4)) ctx.cmd({ type: 'pickup', drop: drop.id });
    else if (this.creative.click(act, el, ctx) || this.craft.click(act, el, ctx)) {
      /* 처리됨 */
    } else {
      const st = this.stations.find((s) => `st:${s.id}` === this.left);
      if (!st || !this.station.click(act, el, st, ctx)) return;
    }
    this.render();
  }
}
