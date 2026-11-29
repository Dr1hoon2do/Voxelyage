/**
 * 왼쪽 제작 칸: 하위 분류 칩(가로로 넘김)과 레시피 목록. 도구 만들기는 두 단계다.
 *  1) 만들 도구를 고른다  2) 부품 칸마다 재료를 고르면서 예상 성능을 본다
 * 제작은 시간이 걸리지 않는다.
 */
import { ITEMS } from '../../shared/gameplay/items';
import { RECIPES, type Station } from '../../shared/gameplay/recipes';
import { RECIPE_CATEGORIES } from '../../shared/gameplay/content/recipes';
import { PARTS, PART_SLOTS, PART_SLOT_NAME, TOOL_KINDS, computeToolStats, type PartSlot, type ToolKind, type ToolParts } from '../../shared/gameplay/toolParts';
import { fmtKg, hexOf } from './itemInfo';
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

  private recipes(ctx: InvContext): string {
    const { sim, player } = ctx;
    const stations: Station[] = ['hand', ...sim.stationsNear(player)];
    const list = RECIPES.filter((r) => stations.includes(r.station) && (this.sub === '전체' || r.cat === this.sub));
    if (!list.length) return '<div class="iempty">이 분류에서 만들 수 있는 것이 없다</div>';
    // 재료만 다른 같은 물건(판자 종류 등)은 한 줄로 묶고, 그 안에서 재료를 고른다
    const seen = new Set<string>();
    const rows: string[] = [];
    for (const r of list) {
      if (!r.group) {
        rows.push(this.row(r, null, ctx));
        continue;
      }
      if (seen.has(r.group.id)) continue;
      seen.add(r.group.id);
      const members = list.filter((x) => x.group?.id === r.group!.id);
      const chosen = members.find((x) => x.id === this.groupSel[r.group!.id]) ?? members.find((x) => sim.canCraftNow(player, x).ok) ?? members[0];
      rows.push(this.row(chosen, members, ctx));
    }
    return rows.join('');
  }

  /** 레시피 한 줄. members 가 있으면 재료 고르기 칩을 붙인다 */
  private row(r: (typeof RECIPES)[number], members: (typeof RECIPES) | null, ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const c = sim.canCraftNow(player, r);
    const ins = r.inputs.map(([i, n]) => { const have = sim.poolCount(player, i); return `<span class="need ${have >= n ? 'ok' : 'no'}">${ITEMS[i].name} ${have}/${n}</span>`; }).join('');
    const [oi, on] = r.output;
    const tool = r.needTool ? `<span class="need ${inv.holdable().some((k) => ITEMS[k]?.tool === r.needTool) ? 'ok' : 'no'}">도구 필요</span>` : '';
    const st = r.station !== 'hand' ? `<span class="need ok">${STATION_NAME[r.station] ?? r.station} 근처</span>` : '';
    const opts = members ? `<div class="opts">${members.map((m) => `<button class="chip sm ${m.id === r.id ? 'on' : ''} ${sim.canCraftNow(player, m).ok ? '' : 'dim'}" data-act="recipePick" data-group="${r.group!.id}" data-recipe="${m.id}">${m.group!.label}</button>`).join('')}</div>` : '';
    const title = members ? `${r.group!.name} <small>${r.group!.label}</small>` : r.name;
    return `<div class="ir recipe"><i style="background:${hexOf(ITEMS[oi].hex)}"></i><div class="nm"><b>${title}</b><small>${ins}${tool}${st}</small>${opts}</div><div class="wt">${fmtKg(ITEMS[oi].mass * on)} kg</div><button class="mini" data-act="craft" data-recipe="${r.id}" ${c.ok ? '' : 'disabled'} title="${c.text}">만들기</button></div>`;
  }

  /** 1단계: 만들 도구를 고른다 */
  private toolList(ctx: InvContext): string {
    const rows = Object.keys(TOOL_KINDS)
      .map(Number)
      .map((t) => {
        const kind = TOOL_KINDS[t];
        const missing = kind.required.filter((slot) => !Object.keys(PARTS).some((i) => PARTS[Number(i)].slot === slot && ctx.sim.poolCount(ctx.player, Number(i)) > 0));
        const state = missing.length ? `<small class="need no">${missing.map((s) => PART_SLOT_NAME[s]).join(', ')} 재료가 없다</small>` : '<small class="need ok">만들 수 있다</small>';
        return `<div class="ir ${missing.length ? 'dim' : ''}" data-act="toolPick" data-tool="${t}"><i style="background:${hexOf(ITEMS[t].hex)}"></i><div class="nm"><b>${ITEMS[t].name}</b><small>${(ITEMS[t].hands ?? 1) === 2 ? '양손' : '한손'} · 필수 부품: ${kind.required.map((s) => PART_SLOT_NAME[s]).join(', ')}</small>${state}</div></div>`;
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
      const head = `<div class="ir part ${open ? 'open' : ''}" data-act="partOpen" data-slot="${slot}"><i style="background:${cur !== undefined ? hexOf(ITEMS[cur].hex) : 'transparent'}"></i><div class="nm"><b>${PART_SLOT_NAME[slot]} <em class="tag ${required ? '' : 'opt'}">${required ? '필수' : '선택'}</em></b>${label}</div><div class="wt">${open ? '접기' : '바꾸기'}</div></div>`;
      if (!open) return head;
      const choices = [
        ...(required ? [] : [`<div class="ir choice ${cur === undefined ? 'sel' : ''}" data-act="partSet" data-slot="${slot}" data-item="0"><div class="nm"><b>쓰지 않음</b></div></div>`]),
        ...options.map((o) => `<div class="ir choice ${o === cur ? 'sel' : ''}" data-act="partSet" data-slot="${slot}" data-item="${o}"><i style="background:${hexOf(ITEMS[o].hex)}"></i><div class="nm"><b>${ITEMS[o].name} <small>${ctx.sim.poolCount(ctx.player, o)}개 있음</small></b><small>${contrib(slot, o, kind)}</small></div></div>`),
      ];
      return head + (choices.length ? choices.join('') : '<div class="iempty">가진 재료가 없다</div>');
    }).join('');
    return `<div class="toolhead"><button class="mini" data-act="toolBack">도구 목록</button><b>${ITEMS[tool].name}</b><small>${(ITEMS[tool].hands ?? 1) === 2 ? '양손' : '한손'}</small></div>${stats}${rows}<div class="stick"><button class="btn" data-act="craftTool" ${ready ? '' : 'disabled'}>${ready ? `${ITEMS[tool].name} 만들기` : '필수 부품 재료가 모자라다'}</button></div>`;
  }
}
