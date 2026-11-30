/**
 * 왼쪽 제작 칸: 하위 분류 칩(가로로 넘김)과 레시피 목록. 도구 만들기는 두 단계다.
 *  1) 만들 도구를 고른다  2) 부품 칸마다 재료를 고르면서 예상 성능을 본다
 * 제작은 시간이 걸리지 않는다.
 */
import { ITEMS } from '../../shared/gameplay/items';
import { RECIPES, type Station } from '../../shared/gameplay/recipes';
import { RECIPE_CATEGORIES } from '../../shared/gameplay/content/recipes';
import { PARTS, PART_SLOTS, PART_SLOT_NAME, TOOL_KINDS, computeToolStats, type PartSlot, type ToolKind, type ToolParts } from '../../shared/gameplay/toolParts';
import { fmtKg } from './itemInfo';
import { iconImg } from './itemIconUi';
import { cellHtml } from './itemCell';
import { matches } from './search';
import type { InvContext } from './invContext';

const STATION_NAME: Record<string, string> = { stove: '화덕', forge: '대장간' };
const TOOL_TAB = '도구 만들기';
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
  sub: string = '전체';
  /** 검색어와 "만들 수 있는 것만" (가방 화면의 위쪽 검색 칸이 정한다) */
  query = '';
  only = false;
  /** 고른 레시피(묶음이면 묶음 id, 아니면 레시피 id) */
  private sel: string | null = null;
  private toolSel: number | null = null;
  private parts: Partial<ToolParts> = {};
  private openSlot: PartSlot | null = null;
  /** 묶음 레시피(재료만 다른 같은 물건)에서 고른 레시피 id: 묶음 id -> 레시피 id */
  private groupSel: Record<string, string> = {};

  /** 클릭 처리. 처리했으면 true */
  click(act: string, el: HTMLElement, ctx: InvContext): boolean {
    if (act === 'sub') {
      this.sub = el.dataset.sub!;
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
    const chips = ['전체', ...RECIPE_CATEGORIES, TOOL_TAB].map((c) => `<button class="chip ${c === this.sub ? 'on' : ''}" data-act="sub" data-sub="${c}">${c}</button>`).join('');
    const body = this.sub === TOOL_TAB ? (this.toolSel === null ? this.toolList(ctx) : this.toolDetail(ctx)) : this.recipes(ctx);
    return `<div class="craftwrap"><div class="subcol">${chips}</div><div class="craftlist">${body}</div></div>`;
  }

  /** 레시피 북: 위쪽은 결과물 아이콘 격자(재료가 모자라면 흐리게), 아래는 고른 레시피의 재료와 만들기 */
  private recipes(ctx: InvContext): string {
    const { sim, player } = ctx;
    const stations: Station[] = ['hand', ...sim.stationsNear(player)];
    const list = RECIPES.filter((r) => stations.includes(r.station) && (this.sub === '전체' || r.cat === this.sub));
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
      if (this.query && !matches(ITEMS[chosen.output[0]].name, this.query) && !matches(r.group ? r.group.name : r.name, this.query)) continue;
      if (this.only && !ok) continue;
      entries.push({ id: gid ?? r.id, rep: chosen, members, ok });
    }
    if (!entries.length) return `<div class="iempty">${this.only ? '지금 만들 수 있는 것이 없다' : '찾는 레시피가 없다'}</div>`;
    const cells = entries
      .map((e) => cellHtml({ key: e.rep.output[0], qty: e.rep.output[1] > 1 ? `×${e.rep.output[1]}` : '', dim: !e.ok, sel: this.sel === e.id, act: 'recipeSel', attrs: `data-sel="${e.id}"`, tip: `${e.members ? e.rep.group!.name : e.rep.name}${e.ok ? '' : '\n재료나 도구가 모자란다'}` }))
      .join('');
    const cur = entries.find((e) => e.id === this.sel);
    return `<div class="cells">${cells}</div>${cur ? this.detail(cur.rep, cur.members, ctx) : '<div class="hint">만들고 싶은 것을 누르세요</div>'}`;
  }

  /** 고른 레시피: 필요한 재료 칸(가진 수/필요 수), 작업대·도구·시간, 재료 고르기, 만들기 */
  private detail(r: (typeof RECIPES)[number], members: (typeof RECIPES) | null, ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const c = sim.canCraftNow(player, r);
    const ins = r.inputs.map(([i, n]) => { const have = sim.poolCount(player, i); return cellHtml({ key: i, qty: `${have}/${n}`, dim: have < n, tip: `${ITEMS[i].name}\n가진 수 ${have} / 필요 ${n}` }); }).join('');
    const tool = r.needTool ? `<span class="need ${inv.holdable().some((k) => ITEMS[k]?.tool === r.needTool) ? 'ok' : 'no'}">도구 필요</span>` : '';
    const st = r.station !== 'hand' ? `<span class="need ${sim.stationsNear(player).includes(r.station) ? 'ok' : 'no'}">${STATION_NAME[r.station] ?? r.station} 근처</span>` : '<span class="need ok">맨손</span>';
    const secs = `<span class="need ok">${r.seconds ?? 3}초</span>`;
    const opts = members ? `<div class="opts">${members.map((m) => `<button class="chip sm ${m.id === r.id ? 'on' : ''} ${sim.canCraftNow(player, m).ok ? '' : 'dim'}" data-act="recipePick" data-group="${r.group!.id}" data-recipe="${m.id}">${m.group!.label}</button>`).join('')}</div>` : '';
    const [oi, on] = r.output;
    const title = members ? `${r.group!.name}` : r.name;
    return `<div class="rdetail"><div class="dhead">${iconImg(oi)}<b>${title}</b><small>${ITEMS[oi].name} ×${on} · ${fmtKg(ITEMS[oi].mass * on)} kg</small></div><div class="cells rin">${ins}</div><div class="rneed">${st}${tool}${secs}</div>${opts}<button class="btn" data-act="craft" data-recipe="${r.id}" ${c.ok ? '' : 'disabled'} title="${c.text}">${c.ok ? '만들기' : c.text || '만들 수 없다'}</button></div>`;
  }

  /** 1단계: 만들 도구를 고른다 */
  private toolList(ctx: InvContext): string {
    const rows = Object.keys(TOOL_KINDS)
      .map(Number)
      .map((t) => {
        const kind = TOOL_KINDS[t];
        const missing = kind.required.filter((slot) => !Object.keys(PARTS).some((i) => PARTS[Number(i)].slot === slot && ctx.sim.poolCount(ctx.player, Number(i)) > 0));
        const state = missing.length ? `<small class="need no">${missing.map((s) => PART_SLOT_NAME[s]).join(', ')} 재료가 없다</small>` : '<small class="need ok">만들 수 있다</small>';
        return `<div class="ir ${missing.length ? 'dim' : ''}" data-act="toolPick" data-tool="${t}">${iconImg(t)}<div class="nm"><b>${ITEMS[t].name}</b><small>${(ITEMS[t].hands ?? 1) === 2 ? '양손' : '한손'} · 필수 부품: ${kind.required.map((s) => PART_SLOT_NAME[s]).join(', ')}</small>${state}</div></div>`;
      });
    return `<div class="sub">만들 도구를 고르세요</div>${rows.join('')}`;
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
    return `<div class="toolhead"><button class="mini" data-act="toolBack">도구 목록</button><b>${ITEMS[tool].name}</b><small>${(ITEMS[tool].hands ?? 1) === 2 ? '양손' : '한손'}</small></div>${stats}${rows}<div class="stick"><button class="btn" data-act="craftTool" ${ready ? '' : 'disabled'}>${ready ? `${ITEMS[tool].name} 만들기` : '필수 부품 재료가 모자라다'}</button></div>`;
  }
}
