/**
 * 왼쪽 제작 칸: 하위 분류 칩(가로로 넘김)과 레시피 목록. 도구 만들기는 두 단계다.
 *  1) 만들 도구를 고른다  2) 부품 칸마다 재료를 고르면서 예상 성능을 본다
 * 제작은 시간이 걸리지 않는다.
 */
import { ITEMS } from '../../shared/gameplay/items';
import { RECIPES, type Station } from '../../shared/gameplay/recipes';
import { ITEM_BIGS, itemSubs, type ItemSub } from '../../shared/gameplay/itemCategories';
import { itemKey } from '../../shared/gameplay/itemKeys';
import { matcher } from '../../shared/gameplay/itemSearch';
import { itemSources } from '../../shared/gameplay/itemSources';
import { PARTS, PART_SLOTS, PART_SLOT_NAME, TOOL_KINDS, computeToolStats, type PartSlot, type ToolKind, type ToolParts } from '../../shared/gameplay/toolParts';
import { fmtKg } from './itemInfo';
import { esc } from './invContext';
import { iconImg } from './itemIconUi';
import { cellHtml } from './itemCell';
import type { InvContext } from './invContext';

export const STATION_NAME: Record<string, string> = { stove: '화덕', forge: '대장간' };
const r1 = (n: number): string => (Math.round(n * 10) / 10).toString();

/** 부품 하나가 주는 값 글 */
function contrib(slot: PartSlot, item: number, kind: ToolKind): string {
  const d = PARTS[item];
  if (slot === 'head') return `피해 ${r1((d.damage ?? 0) * kind.damageFactor)} · 경도 ${r1(d.hardness ?? 0)}`;
  if (slot === 'handle') return `내구도 ${r1(d.durability ?? 0)}`;
  if (slot === 'lashing') return `강도 ${r1(d.strength ?? 0)}`;
  return `경도 +${Math.round((d.hardnessBonus ?? 0) * 100)}% (20g)`;
}

export class CraftPanel {
  /** 고른 분류 (all = 전체). 만들어지는 아이템의 작은 분류로 나눈다 */
  sub: 'all' | ItemSub = 'all';
  /** "만들 수 있는 것만 보기" (가방 화면의 위쪽 단추가 정한다) */
  only = false;
  /** 검색어 (가방 화면의 검색창이 정한다) */
  query = '';
  /** 재료를 눌러 따라간 길: 돌아가기로 한 단계씩 되돌아간다 */
  private hist: { query: string; sel: string | null; only: boolean; sub: 'all' | ItemSub }[] = [];
  /** 따라가자마자: 결과가 하나면 자동으로 골라 상세를 연다 */
  private auto = false;
  /** 고른 레시피(묶음이면 묶음 id, 아니면 레시피 id) */
  private sel: string | null = null;
  private toolSel: number | null = null;
  /** 도구 부품 고르기 화면이 열려 있나 */
  get toolOpen(): boolean {
    return this.toolSel !== null;
  }
  private parts: Partial<ToolParts> = {};
  private openSlot: PartSlot | null = null;
  /** 묶음 레시피(재료만 다른 같은 물건)에서 고른 레시피 id: 묶음 id -> 레시피 id */
  private groupSel: Record<string, string> = {};

  /** 클릭 처리. 처리했으면 true */
  click(act: string, el: HTMLElement, ctx: InvContext): boolean {
    if (act === 'sub') {
      this.sub = el.dataset.sub as 'all' | ItemSub;
      this.toolSel = null;
    } else if (act === 'toolPick') {
      this.toolSel = Number(el.dataset.tool);
      this.parts = {};
      this.openSlot = null;
    } else if (act === 'toolBack') {
      this.toolSel = null;
      this.openSlot = null;
    } else if (act === 'partOpen') {
      const s = el.dataset.slot as PartSlot;
      this.openSlot = this.openSlot === s ? null : s;
    } else if (act === 'partSet') {
      this.parts[el.dataset.slot as PartSlot] = Number(el.dataset.item) || undefined;
      this.openSlot = null;
    } else if (act === 'goItem' || act === 'goUse' || act === 'goIng') {
      // 재료(또는 결과)를 눌러 검색한다: 지금 화면을 남겨 두고 이동
      this.hist.push({ query: this.query, sel: this.sel, only: this.only, sub: this.sub });
      const id = itemKey(Number(el.dataset.item));
      this.query = act === 'goItem' ? `id:${id}` : act === 'goUse' ? `use:${id}` : `ingredient:${id}`;
      this.sel = null;
      this.only = false;
      this.sub = 'all';
      this.toolSel = null;
      this.auto = act === 'goItem';
    } else if (act === 'searchBack') {
      const h = this.hist.pop();
      if (h) {
        this.query = h.query;
        this.sel = h.sel;
        this.only = h.only;
        this.sub = h.sub;
      }
      this.auto = false;
    } else if (act === 'recipeSel') {
      this.sel = this.sel === el.dataset.sel ? null : el.dataset.sel!;
    } else if (act === 'recipePick') {
      this.groupSel[el.dataset.group!] = el.dataset.recipe!;
    } else if (act === 'craft') {
      const r = ctx.cmd({ type: 'craft', recipe: el.dataset.recipe! });
      ctx.toast(r.text ?? '', r.ok ? 'good' : 'warn');
    } else if (act === 'craftTool') {
      const p = this.parts;
      const r = ctx.cmd({ type: 'craftTool', tool: this.toolSel!, head: p.head!, handle: p.handle!, lashing: p.lashing!, glue: p.glue });
      ctx.toast(r.text ?? '', r.ok ? 'good' : 'warn');
      this.parts = {};
    } else return false;
    return true;
  }

  render(ctx: InvContext): string {
    const chip = (id: string, name: string) => `<button class="chip ${id === this.sub ? 'on' : ''}" data-act="sub" data-sub="${id}">${name}</button>`;
    const chips = chip('all', '전체') + ITEM_BIGS.map((b) => `<div class="subhead">${b.name}</div>${b.subs.map((x) => chip(x.id, x.name)).join('')}`).join('');
    const body = this.toolSel === null ? this.recipes(ctx) : this.toolDetail(ctx);
    return `<div class="craftwrap"><div class="subcol">${chips}</div><div class="craftlist">${body}</div></div>`;
  }

  /** 레시피 북: 위쪽은 결과물 아이콘 격자(재료가 모자라면 흐리게), 아래는 고른 레시피의 재료와 만들기 */
  private recipes(ctx: InvContext): string {
    const { sim, player } = ctx;
    const stations: Station[] = ['hand', ...sim.stationsNear(player)];
    const match = this.query.trim() ? matcher(this.query) : null;
    const inSub = (key: number) => (this.sub === 'all' || itemSubs(key).includes(this.sub)) && (!match || match(key));
    const list = RECIPES.filter((r) => stations.includes(r.station) && inSub(r.output[0]));
    // 재료만 다른 같은 물건(판자 종류 등)은 한 칸으로 묶고, 그 안에서 재료를 고른다
    const seen = new Set<string>();
    const entries: { id: string; rep: (typeof RECIPES)[number]; members: (typeof RECIPES) | null; ok: boolean }[] = [];
    for (const r of list) {
      const gid = r.group?.id;
      if (gid && seen.has(gid)) continue;
      if (gid) seen.add(gid);
      const members = gid ? list.filter((x) => x.group?.id === gid) : null;
      const chosen = members ? members.find((x) => x.id === this.groupSel[gid!]) ?? members.find((x) => sim.canCraftNow(player, x).ok) ?? members[0] : r;
      const ok = members ? members.some((x) => sim.canCraftNow(player, x).ok) : sim.canCraftNow(player, r).ok;
      if (this.only && !ok) continue;
      entries.push({ id: gid ?? r.id, rep: chosen, members, ok });
    }
    // 도구는 부품을 골라 조립한다: 같은 칸에 아이콘만 놓고, 누르면 부품 고르기로 들어간다
    const tools = Object.keys(TOOL_KINDS).map(Number).filter(inSub).map((t) => ({ t, ok: !this.missingParts(ctx, t).length })).filter((e) => !this.only || e.ok);
    // 검색 중에는 만드는 법이 없는 재료(원재료)도 칸으로 보인다: 눌러서 얻는 곳을 보고, 그 재료를 쓰는 것으로 이어 간다
    const crafted = new Set<number>([...RECIPES.map((r) => r.output[0]), ...Object.keys(TOOL_KINDS).map(Number)]);
    const raws = match && !this.only ? Object.keys(ITEMS).map(Number).filter((i) => ITEMS[i] && !crafted.has(i) && inSub(i)) : [];
    if (this.auto) {
      this.auto = false;
      if (entries.length === 1 && !tools.length && !raws.length) this.sel = entries[0].id;
      else if (raws.length === 1 && !entries.length && !tools.length) this.sel = `item:${raws[0]}`;
    }
    const back = this.hist.length ? `<div class="sect"><button class="mini" data-act="searchBack">돌아가기</button></div>` : '';
    if (!entries.length && !tools.length && !raws.length) return `${back}<div class="iempty">${this.only ? '지금 만들 수 있는 것이 없다' : this.query.trim() ? '찾는 아이템이 없다' : '만들 수 있는 레시피가 없다'}</div>`;
    const toolCells = tools.map((e) => cellHtml({ key: e.t, dim: !e.ok, act: 'toolPick', attrs: `data-tool="${e.t}"`, tip: ITEMS[e.t].name })).join('');
    const cells = toolCells + entries
      .map((e) => cellHtml({ key: e.rep.output[0], qty: e.rep.output[1] > 1 ? `×${e.rep.output[1]}` : '', dim: !e.ok, sel: this.sel === e.id, act: 'recipeSel', attrs: `data-sel="${e.id}"`, tip: ITEMS[e.rep.output[0]].name }))
      .join('') + raws.map((i) => cellHtml({ key: i, sel: this.sel === `item:${i}`, act: 'recipeSel', attrs: `data-sel="item:${i}"`, tip: ITEMS[i].name })).join('');
    const cur = entries.find((e) => e.id === this.sel);
    const rawCur = this.sel?.startsWith('item:') ? Number(this.sel.slice(5)) : 0;
    const detail = cur ? this.detail(cur.rep, cur.members, ctx) : rawCur && raws.includes(rawCur) ? this.rawDetail(rawCur) : '<div class="hint">만들고 싶은 것을 누르세요</div>';
    return `${back}<div class="cells">${cells}</div>${detail}`;
  }

  /** 만드는 법이 없는 아이템: 얻는 곳과, 이 아이템을 쓰는 것으로 이어 가는 단추 */
  private rawDetail(id: number): string {
    const src = itemSources(id);
    const lines = src.length ? src.map((s) => `<div class="dnote">${esc(s)}</div>`).join('') : '<div class="dnote">얻는 법이 따로 없다</div>';
    return `<div class="rdetail"><div class="dhead">${iconImg(id)}<b>${esc(ITEMS[id].name)}</b></div>${lines}<div class="rneed"><button class="mini" data-act="goUse" data-item="${id}">쓰이는 곳</button></div></div>`;
  }

  /** 고른 레시피: 필요한 재료 칸(가진 수/필요 수), 작업대·도구·시간, 재료 고르기, 만들기 */
  private detail(r: (typeof RECIPES)[number], members: (typeof RECIPES) | null, ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const c = sim.canCraftNow(player, r);
    const ins = r.inputs.map(([i, n]) => { const have = sim.poolCount(player, i); return cellHtml({ key: i, qty: `${have}/${n}`, dim: have < n, act: 'goItem', attrs: `data-item="${i}"`, tip: ITEMS[i].name }); }).join('');
    const tool = r.needTool ? `<span class="need ${inv.holdable().some((k) => ITEMS[k]?.tool === r.needTool) ? 'ok' : 'no'}">도구 필요</span>` : '';
    const st = r.station !== 'hand' ? `<span class="need ${sim.stationsNear(player).includes(r.station) ? 'ok' : 'no'}">${STATION_NAME[r.station] ?? r.station} 근처</span>` : '<span class="need ok">맨손</span>';
    const secs = `<span class="need ok">${r.seconds ?? 3}초</span>`;
    const opts = members ? `<div class="opts">${members.map((m) => `<button class="chip sm ${m.id === r.id ? 'on' : ''} ${sim.canCraftNow(player, m).ok ? '' : 'dim'}" data-act="recipePick" data-group="${r.group!.id}" data-recipe="${m.id}">${m.group!.label}</button>`).join('')}</div>` : '';
    const [oi, on] = r.output;
    const title = members ? `${r.group!.name}` : r.name;
    return `<div class="rdetail"><div class="dhead">${iconImg(oi)}<b>${title}</b><small>${ITEMS[oi].name} ×${on} · ${fmtKg(ITEMS[oi].mass * on)} kg</small></div><div class="cells rin">${ins}</div><div class="rneed">${st}${tool}${secs}</div>${opts}<div class="rneed"><button class="mini" data-act="goIng" data-item="${oi}">재료 모아 보기</button><button class="mini" data-act="goUse" data-item="${oi}">쓰이는 곳</button></div><button class="btn" data-act="craft" data-recipe="${r.id}" ${c.ok ? '' : 'disabled'} title="${c.text}">${c.ok ? '만들기' : c.text || '만들 수 없다'}</button></div>`;
  }

  /** 도구를 만들 때 가진 재료가 없는 필수 부품 칸 */
  private missingParts(ctx: InvContext, tool: number): PartSlot[] {
    return TOOL_KINDS[tool].required.filter((slot) => !Object.keys(PARTS).some((i) => PARTS[Number(i)].slot === slot && ctx.sim.poolCount(ctx.player, Number(i)) > 0));
  }

  /** 2단계: 부품을 고르고 예상 성능을 본다 */
  private toolDetail(ctx: InvContext): string {
    const tool = this.toolSel!;
    const kind = TOOL_KINDS[tool];
    // 가진 재료 중 칸마다 기본값 정하기 (필수 칸은 첫 재료)
    const owned = (slot: PartSlot) => Object.keys(PARTS).map(Number).filter((i) => PARTS[i].slot === slot && ctx.sim.poolCount(ctx.player, i) > 0);
    for (const slot of PART_SLOTS) {
      const options = owned(slot);
      const required = kind.required.includes(slot);
      if (required && this.parts[slot] === undefined && options.length) this.parts[slot] = options[0];
      if (this.parts[slot] !== undefined && !options.includes(this.parts[slot]!)) this.parts[slot] = required ? options[0] : undefined;
    }
    const ready = kind.required.every((s) => this.parts[s] !== undefined);
    // 성능 막대: 가능한 최대값 대비
    const all = Object.keys(PARTS).map(Number);
    const max = (f: (i: number) => number) => Math.max(1, ...all.map(f));
    const mDmg = max((i) => (PARTS[i].damage ?? 0) * kind.damageFactor);
    const mDur = max((i) => PARTS[i].durability ?? 0);
    const mStr = max((i) => PARTS[i].strength ?? 0);
    const mHard = max((i) => (PARTS[i].hardness ?? 0) * (1 + Math.max(0, ...all.map((g) => PARTS[g].hardnessBonus ?? 0))));
    const st = ready ? computeToolStats(kind, this.parts as ToolParts) : null;
    const bar = (label: string, v: number | null, m: number) => `<div class="stat"><span>${label}</span><div class="sbar"><i style="width:${v === null ? 0 : Math.min(100, (v / m) * 100)}%"></i></div><b>${v === null ? '-' : r1(v)}</b></div>`;
    const stats = `<div class="stats">${bar('피해', st?.damage ?? null, mDmg)}${bar('내구도', st?.durability ?? null, mDur)}${bar('강도', st?.strength ?? null, mStr)}${bar('경도', st?.hardness ?? null, mHard)}</div>`;
    const rows = PART_SLOTS.map((slot) => {
      const required = kind.required.includes(slot);
      const cur = this.parts[slot];
      const options = owned(slot);
      const open = this.openSlot === slot;
      const label = cur !== undefined ? `${ITEMS[cur].name}<small>${contrib(slot, cur, kind)}</small>` : options.length ? '<small>선택 안 함</small>' : `<small class="need ${required ? 'no' : ''}">가진 재료가 없다</small>`;
      const head = `<div class="ir part ${open ? 'open' : ''}" data-act="partOpen" data-slot="${slot}">${cur !== undefined ? iconImg(cur) : '<i class="ic empty"></i>'}<div class="nm"><b>${PART_SLOT_NAME[slot]} <em class="tag ${required ? '' : 'opt'}">${required ? '필수' : '선택'}</em></b>${label}</div><div class="wt">${open ? '접기' : '바꾸기'}</div></div>`;
      if (!open) return head;
      const choices = [
        ...(required ? [] : [`<div class="ir choice ${cur === undefined ? 'sel' : ''}" data-act="partSet" data-slot="${slot}" data-item="0"><div class="nm"><b>쓰지 않음</b></div></div>`]),
        ...options.map((o) => `<div class="ir choice ${o === cur ? 'sel' : ''}" data-act="partSet" data-slot="${slot}" data-item="${o}">${iconImg(o)}<div class="nm"><b>${ITEMS[o].name} <small>${ctx.sim.poolCount(ctx.player, o)}개 있음</small></b><small>${contrib(slot, o, kind)}</small></div></div>`),
      ];
      return head + (choices.length ? choices.join('') : '<div class="iempty">가진 재료가 없다</div>');
    }).join('');
    return `<div class="toolhead"><button class="mini" data-act="toolBack">뒤로</button>${iconImg(tool)}<b>${ITEMS[tool].name}</b></div>${stats}${rows}<div class="stick"><button class="btn" data-act="craftTool" ${ready ? '' : 'disabled'}>${ready ? `${ITEMS[tool].name} 만들기` : '필수 부품 재료가 모자라다'}</button></div>`;
  }
}
