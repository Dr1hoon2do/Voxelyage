/** 가방 화면의 제작 칸: 하위 분류(로프와 끈, 도구 …), 재료 가진 정도 표시, 진행 막대. 도구 만들기(부품 조합)도 여기 있다 */
import { ITEMS } from '../../shared/gameplay/items';
import { RECIPES, canCraft, type Recipe, type Station } from '../../shared/gameplay/recipes';
import { RECIPE_CATEGORIES } from '../../shared/gameplay/content/recipes';
import { PARTS, PART_SLOTS, PART_SLOT_NAME, TOOL_KINDS, computeToolStats, type PartSlot, type ToolParts } from '../../shared/gameplay/toolParts';
import { fmtKg, hexOf } from './itemInfo';
import { esc, type InvContext } from './invContext';

const STATION_NAME: Record<string, string> = { stove: '화덕' };
const TOOL_TAB = '도구 만들기';

export class CraftPanel {
  sub: string = '전체';
  private toolSel = Number(Object.keys(TOOL_KINDS)[0] ?? 0);
  private parts: Partial<ToolParts> = {};

  /** 클릭 처리. 처리했으면 true */
  click(act: string, el: HTMLElement, ctx: InvContext): boolean {
    if (act === 'sub') this.sub = el.dataset.sub!;
    else if (act === 'toolKind') {
      this.toolSel = Number(el.dataset.tool);
      this.parts = {};
    } else if (act === 'craft') {
      const r = ctx.cmd({ type: 'craft', recipe: el.dataset.recipe! });
      if (!r.ok && r.text) ctx.toast(r.text, 'warn');
    } else if (act === 'craftTool') {
      const p = this.parts;
      const r = ctx.cmd({ type: 'craftTool', tool: this.toolSel, head: p.head!, handle: p.handle!, lashing: p.lashing!, glue: p.glue });
      this.parts = {};
      if (!r.ok && r.text) ctx.toast(r.text, 'warn');
    } else if (act === 'craftCancel') ctx.cmd({ type: 'craftCancel' });
    else return false;
    return true;
  }

  change(el: HTMLSelectElement): boolean {
    if (el.dataset.act !== 'toolPart') return false;
    this.parts[el.dataset.slot as PartSlot] = Number(el.value) || undefined;
    return true;
  }

  render(ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const chips = ['전체', ...RECIPE_CATEGORIES, TOOL_TAB].map((c) => `<button class="chip ${c === this.sub ? 'on' : ''}" data-act="sub" data-sub="${c}">${c}</button>`).join('');
    const job = sim.crafting.jobOf(player);
    const prog = job
      ? `<div class="cjob"><span>${esc(job.name)} ${Math.min(100, Math.floor((job.t / job.total) * 100))}%</span><div class="ibar"><i style="transform:scaleX(${Math.min(1, job.t / job.total)})"></i></div><button class="mini warn" data-act="craftCancel">취소</button><small>움직이거나 맞으면 끊긴다</small></div>`
      : '';
    const body = this.sub === TOOL_TAB ? this.toolSection(ctx) : this.recipes(ctx);
    void inv;
    return `<div class="chips">${chips}</div>${prog}${body}`;
  }

  private recipes(ctx: InvContext): string {
    const { sim, player } = ctx;
    const inv = sim.inventoryOf(player);
    const stations: Station[] = ['hand', ...sim.stationsNear(player)];
    const list = RECIPES.filter((r) => stations.includes(r.station) && (this.sub === '전체' || r.cat === this.sub));
    if (!list.length) return '<div class="iempty">이 분류에서 만들 수 있는 것이 없다</div>';
    return list
      .map((r) => {
        const c = canCraft(inv, r);
        const ins = r.inputs
          .map(([i, n]) => {
            const have = inv.count(i);
            return `<span class="need ${have >= n ? 'ok' : 'no'}">${ITEMS[i].name} ${have}/${n}</span>`;
          })
          .join('');
        const [oi, on] = r.output;
        const tool = r.needTool ? `<span class="need ${inv.holdable().some((k) => ITEMS[k]?.tool === r.needTool) ? 'ok' : 'no'}">도구 필요</span>` : '';
        const st = r.station !== 'hand' ? `<span class="need ok">${STATION_NAME[r.station] ?? r.station} 근처</span>` : '';
        const why = c.ok ? '' : c.reason === 'full' ? '더는 들 수 없다' : c.reason === 'tool' ? '도구가 필요하다' : '재료가 모자라다';
        return `<div class="ir recipe"><i style="background:${hexOf(ITEMS[oi].hex)}"></i><div class="nm"><b>${r.name}</b><small>${ins}${tool}${st}</small></div><div class="wt">${fmtKg(ITEMS[oi].mass * on)} kg<small>${r.seconds ?? 3}초</small></div><button class="mini" data-act="craft" data-recipe="${r.id}" ${c.ok ? '' : 'disabled'} title="${why}">만들기</button></div>`;
      })
      .join('');
  }

  /** 도구 만들기: 도구 종류를 고르고, 부품 칸마다 가진 재료 중에서 골라 조합한다. 예상 능력치가 바로 보인다 */
  private toolSection(ctx: InvContext): string {
    const inv = ctx.sim.inventoryOf(ctx.player);
    const kinds = Object.keys(TOOL_KINDS).map(Number);
    const kind = TOOL_KINDS[this.toolSel];
    const chips = kinds.map((t) => `<button class="chip ${t === this.toolSel ? 'on' : ''}" data-act="toolKind" data-tool="${t}">${ITEMS[t].name}</button>`).join('');
    const slots = PART_SLOTS.map((slot) => {
      const options = Object.keys(PARTS).map(Number).filter((item) => PARTS[item].slot === slot && inv.count(item) > 0);
      const required = kind.required.includes(slot);
      if (required && this.parts[slot] === undefined && options.length) this.parts[slot] = options[0];
      if (this.parts[slot] !== undefined && !options.includes(this.parts[slot]!)) this.parts[slot] = required ? options[0] : undefined;
      const cur = this.parts[slot];
      const opts = (required ? '' : '<option value="0">(없음)</option>') + options.map((o) => `<option value="${o}" ${o === cur ? 'selected' : ''}>${ITEMS[o].name} (${inv.count(o)})</option>`).join('');
      return `<div class="ir"><div class="nm"><b>${PART_SLOT_NAME[slot]}</b>${required ? '' : '<small>선택</small>'}</div><select data-act="toolPart" data-slot="${slot}" ${options.length ? '' : 'disabled'}>${options.length ? opts : '<option>가진 재료 없음</option>'}</select></div>`;
    }).join('');
    const ready = kind.required.every((s) => this.parts[s] !== undefined);
    let preview = '<small>필수 부품을 모두 골라야 한다</small>';
    if (ready) {
      const st = computeToolStats(kind, this.parts as ToolParts);
      preview = `<small>예상 피해 ${Math.round(st.damage * 10) / 10} · 내구도 ${Math.round(st.durability)} · 강도 ${Math.round(st.strength * 10) / 10} · 경도 ${Math.round(st.hardness * 10) / 10} · ${(ITEMS[this.toolSel].hands ?? 1) === 2 ? '양손' : '한손'}</small>`;
    }
    return `<div class="chips">${chips}</div>${slots}<div class="ir">${preview}<button class="mini" data-act="craftTool" ${ready ? '' : 'disabled'}>${ITEMS[this.toolSel].name} 만들기 (6초)</button></div>`;
  }
}

export type { Recipe };
