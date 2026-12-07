/**
 * 가방 화면 (모바일과 PC 공용).
 *  오른쪽: 내 인벤토리가 항상 보인다. 분류 칩(가로로 넘김)과 정렬 버튼이 위에 있고, 목록은 긴 바 한 줄씩이다.
 *  왼쪽: 위쪽 칩 줄(가로로 넘김)에서 제작, 주변 바닥, 가까운 작업대(약 2m 안)를 고르면 그 화면이 왼쪽에 뜬다.
 *  오른쪽 아래: 액션바 8칸과 왼손 칸. 아이템을 고르고 칸을 누르면 그 칸이 아이템을 가리킨다 (아이템은 가방에 그대로).
 * 그래서 인벤토리를 보면서 제작하고, 줍고, 보관함을 쓴다. 화면이 열려 있어도 게임은 계속 흐르므로 주기적으로 다시 그린다.
 */
import { ITEMS, type Inventory } from '../../shared/gameplay/items';
import type { Sim } from '../../shared/sim';
import { baseOf } from '../../shared/gameplay/batch';
import { isInstanceKey } from '../../shared/gameplay/itemInstances';
import { formatAmount } from '../../shared/gameplay/units';
import { CONFIG } from '../../shared/core/config';
import { CraftPanel } from './craftPanel';
import { CreativePanel } from './creativePanel';
import { enableDragScroll } from './dragScroll';
import { SkillPanel } from './skillPanel';
import { StationPanel, nearbyStations, type StationEntry } from './stationPanel';
import { ITEM_BIGS, SUB_NAME, itemBig, itemSubs, itemCategory, ITEM_SUBS, type ItemBig, type ItemSub } from '../../shared/gameplay/itemCategories';
import { cellWeight, fmtKg, itemTip } from './itemInfo';
import { matcher } from '../../shared/gameplay/itemSearch';
import { hotbarCells } from './hotbarUi';
import { cellHtml, tipAttr } from './itemCell';
import { iconImg, toolIconOpts } from './itemIconUi';
import { esc, type InvContext } from './invContext';
import type { InteractionTarget } from './interactionTarget';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const TIER_TEXT = ['편안함', '무거움 (이동 -20%)', '아주 무거움 (이동 -50%, 달리기·점프 불가)', '짓눌림 (이동 -75%, 체력이 깎인다)'];
type Sort = 'cat' | 'name' | 'weight' | 'recent';
const SORT_NAME: Record<Sort, string> = { cat: '분류순', name: '이름순', weight: '무게순', recent: '최근순' };
const SORT_NEXT: Record<Sort, Sort> = { cat: 'name', name: 'weight', weight: 'recent', recent: 'cat' };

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
const SUB_ORDER: ItemSub[] = ITEM_SUBS.map((c) => c.id);

export class InventoryScreen {
  private ctx: InvContext | null = null;
  /** 왼쪽에 뜬 화면: craft, creative, ground, st:<작업대> */
  private left = 'craft';
  /** 오른쪽 분류: 큰 분류와 그 안의 작은 분류 */
  private big: 'all' | ItemBig = 'all';
  private sub: 'all' | ItemSub = 'all';
  private sort: Sort = (store.get('sort') as Sort) in SORT_NAME ? (store.get('sort') as Sort) : 'cat';
  private view: 'grid' | 'list' = store.get('view') === 'list' ? 'list' : 'grid';
  private favs = new Set<number>(JSON.parse(store.get('favs') ?? '[]') as number[]);
  /** 가방 목록의 검색어 */
  private invQuery = '';
  private open_: string | null = null; // 눌러서 고른 아이템의 키 (상세 칸에 행동 단추가 뜬다)
  /** 고른 것이 액션바 칸에서 온 것이면, 다른 칸을 눌러도 덮어쓰지 않고 그 칸을 고른다 */
  private pickedFromBar = false;
  private shownOpen: string | null = null;
  /** 왼쪽에 뜬 대상 상호작용(상인 거래 등). 있으면 왼쪽 칩이 그 분류로 바뀐다 */
  private target: InteractionTarget | null = null;
  private inited = false;
  private readonly craft = new CraftPanel();
  private readonly creative = new CreativePanel();
  private readonly skillPanel = new SkillPanel();
  private readonly station = new StationPanel();
  private stations: StationEntry[] = [];
  private timer = 0;
  private pressing = false;
  /** 화면을 연 시각: 가방 단추를 누른 손가락의 뒤늦은 클릭이 같은 자리의 칸(오른쪽 아래 액션바)을 누르지 않게 한다 */
  private openedAt = 0;
  private last = { sum: '', bar: '', left: '', filt: '', list: '', hot: '', detail: '' };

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
    $('ctxOnly').addEventListener('click', () => {
      this.craft.only = !this.craft.only;
      this.render();
    });

    $('btnInvClose').addEventListener('click', () => this.onClose());
    // 손가락(마우스)을 누르고 있는 동안에는 다시 그리지 않는다: 누른 단추가 사라지면 눌림이 사라진다
    root.addEventListener('pointerdown', () => (this.pressing = true), true);
    window.addEventListener('pointerup', () => (this.pressing = false), true);
    window.addEventListener('pointercancel', () => (this.pressing = false), true);
    enableDragScroll($('ctxBar'));
    for (const id of ['ctxBody', 'invList', 'invSide', 'invDetail']) enableDragScroll($(id), 'y'); // 마우스로 끌어 넘기기 (터치는 기본 스크롤)
    // 검색창: 글자가 바뀔 때마다 바로 거른다
    $('ctxSearch').addEventListener('input', (e) => {
      const v = (e.target as HTMLInputElement).value;
      this.craft.query = v;
      this.render();
    });
    $('invSearch').addEventListener('input', (e) => {
      this.invQuery = (e.target as HTMLInputElement).value;
      this.render();
    });
    $('btnSort').dataset.act = 'sort';
    $('btnView').dataset.act = 'view';
  }

  /** 화면을 연다. station 을 주면 그 작업대가 왼쪽에 바로 뜬다 */
  show(ctx: InvContext, stationId?: string, target?: InteractionTarget): void {
    this.ctx = ctx;
    this.target = target ?? null;
    this.openedAt = performance.now();
    this.last = { sum: '', bar: '', left: '', filt: '', list: '', hot: '', detail: '' };
    if (!this.inited) {
      // 처음 열 때 가진 것은 새 아이템이 아니다
      this.inited = true;
      for (const k of ctx.sim.inventoryOf(ctx.player).allKeys()) known.add(baseOf(k));
    }
    if (target) this.left = `tg:${target.tabs(ctx)[0].id}`;
    else if (stationId) this.left = `st:${stationId}`;
    else if (this.left.startsWith('st:') || this.left.startsWith('tg:')) this.left = 'craft';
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
    this.target = null;
  }

  /** 아이템을 눌러 고른다 (같은 것을 다시 누르면 해제) */
  private select(key: string): void {
    this.open_ = this.open_ === key ? null : key;
    this.pickedFromBar = false;
    if (this.open_) known.add(baseOf(Number(key)));
  }

  render(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    this.stations = nearbyStations(ctx);
    if (this.left.startsWith('st:') && !this.stations.some((s) => `st:${s.id}` === this.left)) this.left = 'craft'; // 멀어진 작업대는 사라진다
    // 오른쪽 위: 무게
    const w = inv.effectiveWeight(), lim = inv.carryLimit(), hard = inv.hardLimit();
    const tier = inv.overloadTier();
    const marks = [CONFIG.inventory.tier1, CONFIG.inventory.tier2, CONFIG.inventory.tier3].map((m) => `<b style="left:${((m * lim) / hard) * 100}%"></b>`).join('');
    if (inv.creative) this.put('sum', 'invSummary', `<div class="wline"><span>무게 <b>${fmtKg(w)}</b> kg <small>(제한 없음)</small></span><span class="tier t0">크리에이티브</span></div>`);
    else this.put('sum', 'invSummary', `<div class="wline"><span>무게 <b>${fmtKg(w)}</b> / ${fmtKg(lim)} kg <small>(최대 ${fmtKg(hard)})</small></span><span class="tier t${tier}">${TIER_TEXT[tier]}</span></div><div class="wbar"><i class="t${tier}" style="width:${Math.min(100, (w / hard) * 100)}%"></i>${marks}</div>`);
    // 왼쪽 칩 줄
    const tabs = this.target?.tabs(ctx) ?? [];
    if (this.target && !tabs.some((t) => `tg:${t.id}` === this.left)) this.left = `tg:${tabs[0].id}`;
    const ground = sim.dropSystem.nearby(player, 4).length;
    const chips = this.target ? tabs.map((t) => this.chip('ctx', 'left', `tg:${t.id}`, t.label)).join('') : [
      this.chip('ctx', 'left', 'craft', '제작'),
      this.chip('ctx', 'left', 'skills', '숙련'),
      ...(sim.creative ? [this.chip('ctx', 'left', 'creative', '전체 아이템', 0, 'st')] : []),
      this.chip('ctx', 'left', 'ground', '주변 바닥', ground),
      ...this.stations.map((s) => this.chip('ctx', 'left', `st:${s.id}`, s.title, 0, 'st')),
    ].join('');
    this.put('bar', 'ctxBar', chips);
    // 왼쪽 본문
    let leftHtml = '';
    if (this.target && this.left.startsWith('tg:')) leftHtml = this.target.render(this.left.slice(3), ctx);
    else if (this.left === 'creative') leftHtml = this.creative.render(ctx);
    else if (this.left === 'skills') leftHtml = this.skillPanel.render(ctx);
    else if (this.left === 'ground') leftHtml = this.groundHtml(ctx);
    else if (this.left.startsWith('st:')) leftHtml = this.station.render(this.stations.find((s) => `st:${s.id}` === this.left)!, ctx);
    else leftHtml = this.craft.render(ctx);
    this.put('left', 'ctxBody', leftHtml);
    // 제작 화면에서만 위에 검색과 "만들 수 있는 것만" 이 보인다
    const searching = this.left === 'craft' && !this.craft.toolOpen;
    $('ctxTools').hidden = !searching;
    const box = $('ctxSearch') as HTMLInputElement;
    const q = this.craft.query;
    if (box.value !== q) box.value = q; // 재료를 눌러 따라가면 검색어가 바뀐다
    $('ctxOnly').classList.toggle('on', this.craft.only);
    $('ctxOnly').textContent = this.craft.only ? '전체 보기' : '만들 수 있는 것만';
    // 오른쪽 칩과 정렬, 목록
    this.put('filt', 'invFilters', this.filtersHtml());
    $('btnSort').textContent = SORT_NAME[this.sort];
    $('btnView').textContent = this.view === 'grid' ? '칸' : '목록';
    this.put('list', 'invList', this.itemsHtml(ctx));
    this.put('hot', 'invHot', this.hotbarHtml(ctx));
    this.put('detail', 'invDetail', this.detailHtml(ctx));
    // 상세 창이 뜨면 목록이 그만큼 줄어든다: 고른 아이템이 가려지지 않게 목록을 밀어 올린다
    if (this.open_ !== this.shownOpen) {
      this.shownOpen = this.open_;
      if (this.open_) ($('invList').querySelector('[data-act="row"].sel') as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
    }
  }

  private chip(act: string, key: string, id: string, name: string, badge = 0, cls = ''): string {
    const on = (key === 'left' ? this.left : key === 'big' ? this.big : this.sub) === id;
    return `<button class="chip ${cls} ${on ? 'on' : ''}" data-act="${act}" data-id="${id}">${esc(name)}${badge ? `<em>${badge}</em>` : ''}</button>`;
  }

  /** 오른쪽 분류 칩: 큰 분류 아래에 고른 큰 분류의 작은 분류가 붙는다 */
  private filtersHtml(): string {
    const out = [this.chip('filter', 'big', 'all', '전체')];
    for (const b of ITEM_BIGS) {
      out.push(this.chip('filter', 'big', b.id, b.name));
      if (this.big === b.id) for (const s of b.subs) out.push(this.chip('filterSub', 'sub', s.id, s.name, 0, 'sm'));
    }
    return out.join('');
  }

  /** 내용이 바뀌었을 때만 갈아 끼운다 (같은 내용이면 요소를 그대로 둔다) */
  private put(slot: 'sum' | 'bar' | 'left' | 'filt' | 'list' | 'hot' | 'detail', id: string, html: string): void {
    if (this.last[slot] === html) return;
    this.last[slot] = html;
    $(id).innerHTML = html;
  }

  /** 가진 개수: 가방(배낭, 통)은 몸에 지닌 개수 */
  private owned(inv: Inventory, key: number): number {
    return ITEMS[baseOf(key)]?.kind === 'container' ? inv.bags.filter((b) => b.item === key).length : inv.count(key);
  }

  /** 손에 들었거나 메고 있는 장비인가 */
  private equipped(inv: Inventory, key: number): boolean {
    return inv.inHand(key) || inv.bags.some((b) => b.item === key && b.worn);
  }

  /** 내 인벤토리: 장비 중인 것, 즐겨찾기가 맨 위, 그 아래는 정렬 방식대로. 칸 보기와 목록 보기 */
  private itemsHtml(ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const hour = inv.clock?.hourStamp ?? null;
    const all = new Set<number>([...inv.allKeys(), ...inv.bags.map((b) => b.item)]);
    const match = this.invQuery.trim() ? matcher(this.invQuery) : null;
    const keys = [...all].filter((k) => this.owned(inv, k) > 0 && (!match || match(k)) && (this.big === 'all' || itemBig(k) === this.big) && (this.sub === 'all' || itemSubs(k).includes(this.sub)));
    for (const k of keys) if (!firstSeen.has(k)) firstSeen.set(k, ++seq);
    const used = (k: number) => this.equipped(inv, k);
    const fav = (k: number) => this.favs.has(baseOf(k));
    const name = (k: number) => ITEMS[baseOf(k)]?.name ?? '';
    const mass = (k: number) => inv.keyMass(k) * this.owned(inv, k);
    const order = (a: number, b: number) => {
      if (used(a) !== used(b)) return used(a) ? -1 : 1;
      if (fav(a) !== fav(b)) return fav(a) ? -1 : 1;
      if (this.sort === 'name') return name(a).localeCompare(name(b), 'ko') || a - b;
      if (this.sort === 'weight') return mass(b) - mass(a) || a - b;
      if (this.sort === 'recent') return (firstSeen.get(b) ?? 0) - (firstSeen.get(a) ?? 0);
      return SUB_ORDER.indexOf(itemCategory(a)) - SUB_ORDER.indexOf(itemCategory(b)) || baseOf(a) - baseOf(b) || a - b;
    };
    keys.sort(order);
    const out: string[] = [];
    let group = '', cells: string[] = [];
    const flush = () => {
      if (cells.length) out.push(`<div class="cells">${cells.join('')}</div>`);
      cells = [];
    };
    for (const k of keys) {
      const g = used(k) ? '장비 중' : fav(k) ? '즐겨찾기' : this.sort === 'cat' && this.sub === 'all' ? SUB_NAME[itemCategory(k)] : '';
      if (g && g !== group) {
        flush();
        out.push(`<div class="grp">${g}</div>`);
      }
      if (g) group = g;
      if (this.view === 'grid') cells.push(this.itemCell(ctx, k, this.owned(inv, k)));
      else {
        flush();
        out.push(this.itemRow(ctx, k, this.owned(inv, k), hour));
      }
    }
    flush();
    return out.join('') || `<div class="iempty">비어 있다</div>`;
  }

  private durOf(sim: Sim, key: number): number | null {
    const inst = isInstanceKey(key) ? sim.items.get(key) : undefined;
    return inst && inst.maxDurability > 0 ? Math.max(0, inst.durability / inst.maxDurability) : null;
  }

  private itemCell(ctx: InvContext, key: number, n: number): string {
    const { sim, player } = ctx;
    const dur = this.durOf(sim, key);
    const inv = sim.inventoryOf(player);
    return cellHtml({ key, qty: dur !== null ? '' : n > 1 ? formatAmount(key, n) : '', wt: cellWeight(sim, key, n), dur, eq: this.equipped(inv, key), fav: this.favs.has(baseOf(key)), isNew: !known.has(baseOf(key)), sel: this.open_ === String(key), act: 'row', tip: itemTip(sim, key, n), icon: toolIconOpts(sim, key) });
  }

  private itemRow(ctx: InvContext, key: number, n: number, hour: number | null): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const at = inv.slotOf(key);
    const tag = this.equipped(inv, key) ? '<em class="tag eq">장비</em>' : at === 'off' ? '<em class="tag">왼손</em>' : at !== null ? `<em class="tag">${at + 1}번 칸</em>` : '';
    const dur = this.durOf(sim, key);
    const qty = dur !== null ? `<div class="dur${dur < 0.25 ? ' low' : ''}"><b style="width:${Math.round(dur * 100)}%"></b></div>` : `<div class="qty">${formatAmount(key, n)}</div>`;
    const label = inv.labelOf(key, hour).replace(/ \(내구 \d+%\)$/, '');
    const open = this.open_ === String(key);
    const dots = `${!known.has(baseOf(key)) ? '<u class="nw"></u>' : ''}${this.favs.has(baseOf(key)) ? '<u class="fv"></u>' : ''}`;
    return `<div class="ir ${open ? 'open' : ''} ${this.equipped(inv, key) ? 'eq' : ''}" data-act="row" data-key="${key}" ${tipAttr(itemTip(sim, key, n))}>${iconImg(key, toolIconOpts(sim, key))}<div class="nm"><b>${esc(label)}</b>${tag}${dots}</div>${qty}<div class="wt">${cellWeight(sim, key, n)}</div></div>`;
  }

  /** 오른쪽 아래: 액션바 8칸과 왼손 칸 */
  private hotbarHtml(ctx: InvContext): string {
    const { sim, player } = ctx;
    const { main, off } = hotbarCells(sim.inventoryOf(player), 'hslot', (k, n) => itemTip(sim, k, n), (k) => toolIconOpts(sim, k));
    return `<div class="hbar"><div class="cells hot">${main}</div><div class="cells hot off">${off}</div></div>`;
  }

  /** 고른 아이템의 상세: 이름, 효과, 행동 단추 */
  private detailHtml(ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const key = this.open_ === null ? 0 : Number(this.open_);
    const n = key ? this.owned(inv, key) : 0;
    if (!key || n <= 0) return '';
    const hour = inv.clock?.hourStamp ?? null;
    const label = inv.labelOf(key, hour).replace(/ \(내구 \d+%\)$/, '');
    const isFav = this.favs.has(baseOf(key));
    const tip = itemTip(sim, key, n).split('\n').slice(1);
    const body = tip.map((l) => `<div>${esc(l)}</div>`).join('');
    return `<div class="dhead">${iconImg(key, toolIconOpts(sim, key))}<b>${esc(label)}</b><button class="mini ${isFav ? 'on' : ''}" data-act="fav" data-key="${key}">${isFav ? '즐겨찾기 해제' : '즐겨찾기'}</button><button class="mini" data-act="closeDetail">닫기</button></div><div class="dtext">${body}</div><div class="iacts">${this.actions(ctx, key, n)}</div>`;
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
    if (this.target) out.push(this.target.itemActions(key, ctx));
    const at = inv.slotOf(key);
    if (d.kind === 'container') {
      const idx = inv.bags.findIndex((x) => x.item === d.id);
      if (d.reduction !== undefined) out.push(inv.bags[idx]?.worn ? b('bagOff', '벗기') : b('bagOn', '메기', `data-bag="${idx}"`));
    } else {
      if (at !== null) out.push(b('unslot', at === 'off' ? '왼손에서 빼기' : `${at + 1}번 칸에서 빼기`, `data-i="${at}"`));
      if (d.food) out.push(b('eat', '먹기'));
    }
    out.push(b('drop', '버리기 1', 'data-n="1"'));
    if (n > 1) out.push(b('drop', '전부 버리기', `data-n="${n}"`));
    return out.join('');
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

  /** 액션바 칸(또는 왼손 칸)을 눌렀다: 고른 아이템이 있으면 그 칸에 놓고, 없으면 그 칸의 아이템을 고른다 */
  private onHotSlot(ctx: InvContext, i: string): void {
    const inv = ctx.sim.inventoryOf(ctx.player);
    const cur = i === 'off' ? inv.off : inv.hotbar[Number(i)];
    const pick = this.open_ === null ? 0 : Number(this.open_);
    const can = !this.pickedFromBar && pick > 0 && ITEMS[baseOf(pick)]?.kind !== 'container' && this.owned(inv, pick) > 0;
    if (can && pick !== cur) {
      const r = i === 'off' ? ctx.cmd({ type: 'offhand', item: pick }) : ctx.cmd({ type: 'hotbar', index: Number(i), item: pick });
      if (!r.ok) ctx.toast('그 칸에 놓을 수 없다', 'warn');
      return;
    }
    if (i === 'off') ctx.cmd({ type: 'hand', hand: 'left' });
    else ctx.cmd({ type: 'select', index: Number(i) });
    this.open_ = cur > 0 ? String(cur) : null;
    this.pickedFromBar = this.open_ !== null;
  }

  private onClick(e: MouseEvent): void {
    const ctx = this.ctx;
    if (!ctx || performance.now() - this.openedAt < 350) return;
    const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
    if (!el || (el as HTMLButtonElement).disabled) return;
    const act = el.dataset.act!;
    const key = Number(el.dataset.key);
    const toast = (r: { ok: boolean; text?: string }) => {
      if (r.text) ctx.toast(r.text, r.ok ? 'good' : 'warn');
    };
    if (act === 'ctx') this.left = el.dataset.id!;
    else if (act === 'filter') {
      this.big = el.dataset.id as 'all' | ItemBig;
      this.sub = 'all';
      this.open_ = null;
    } else if (act === 'filterSub') {
      this.sub = this.sub === el.dataset.id ? 'all' : (el.dataset.id as ItemSub);
      this.open_ = null;
    } else if (act === 'sort') {
      this.sort = SORT_NEXT[this.sort];
      store.set('sort', this.sort);
    } else if (act === 'view') {
      this.view = this.view === 'grid' ? 'list' : 'grid';
      store.set('view', this.view);
    } else if (act === 'closeDetail') this.open_ = null;
    else if (act === 'fav') {
      const b = baseOf(key);
      if (this.favs.has(b)) this.favs.delete(b);
      else this.favs.add(b);
      store.set('favs', JSON.stringify([...this.favs]));
    } else if (act === 'row') this.select(String(key));
    else if (act === 'unslot') {
      if (el.dataset.i === 'off') ctx.cmd({ type: 'offhand', item: 0 });
      else ctx.cmd({ type: 'hotbar', index: Number(el.dataset.i), item: 0 });
    } else if (act === 'hslot') this.onHotSlot(ctx, el.dataset.i!);
    else if (act === 'eat') {
      ctx.cmd({ type: 'hand', hand: 'right' });
      ctx.cmd({ type: 'grip', item: key });
      toast(ctx.cmd({ type: 'eat' }));
    } else if (act === 'drop') toast(ctx.cmd({ type: 'drop', item: key, n: Number(el.dataset.n), dir: ctx.dropDir() }));
    else if (act === 'bagOn') ctx.cmd({ type: 'wear', bag: Number(el.dataset.bag) });
    else if (act === 'bagOff') ctx.cmd({ type: 'wear', bag: -1 });
    else if (act === 'pick') toast(ctx.cmd({ type: 'pickup', drop: Number(el.dataset.drop) }));
    else if (act === 'pickAll') for (const { drop } of ctx.sim.dropSystem.nearby(ctx.player, 4)) ctx.cmd({ type: 'pickup', drop: drop.id });
    else if (this.target?.click(act, el, ctx) || this.creative.click(act, el, ctx) || this.craft.click(act, el, ctx)) {
      /* 처리됨 */
    } else {
      const st = this.stations.find((s) => `st:${s.id}` === this.left);
      if (!st || !this.station.click(act, el, st, ctx)) return;
    }
    this.render();
  }
}
