/**
 * CraftingSystem — 시간이 걸리는 제작 (좀보이드식).
 * 제작을 시작하면 진행 막대가 차고, 걸어서 자리를 벗어나거나 맞으면 끊겨 처음부터 다시 해야 한다.
 * 끝나면 그때 재료를 쓰고 결과물을 준다 (재료가 없어졌거나 자리가 없으면 실패).
 */
import { CONFIG } from '../core/config';
import { ITEMS } from '../gameplay/items';
import { RECIPES, type Recipe } from '../gameplay/recipes';
import type { ToolParts } from '../gameplay/toolParts';
import type { PlayerState } from '../player';
import type { Sim } from '../sim';

export interface CraftJob {
  /** 레시피 id 또는 'tool' */
  kind: 'recipe' | 'tool';
  recipe?: string;
  tool?: number;
  parts?: Partial<ToolParts>;
  name: string;
  total: number;
  t: number;
  /** 시작한 자리 (벗어나면 끊긴다)와 시작한 때 */
  x: number;
  z: number;
  startedAt: number;
}

const DEFAULT_SECONDS = 3;
const TOOL_SECONDS = 6;
const MOVE_LIMIT = 0.7; // 이만큼(m) 벗어나면 끊긴다

export class CraftingSystem {
  private readonly jobs = new Map<number, CraftJob>();

  constructor(private readonly sim: Sim) {}

  jobOf(p: PlayerState): CraftJob | undefined {
    return this.jobs.get(p.id);
  }

  /** 레시피 제작을 시작한다. 이미 하는 것이 있으면 바꾼다 */
  startRecipe(p: PlayerState, id: string): { ok: boolean; text: string } {
    const r: Recipe | undefined = RECIPES.find((x) => x.id === id);
    if (!r) return { ok: false, text: '없는 레시피' };
    const c = this.sim.canCraftNow(p, r);
    if (!c.ok) return { ok: false, text: c.text };
    if (!CONFIG.crafting.timed) return this.finishNow(p, { kind: 'recipe', recipe: id });
    this.jobs.set(p.id, { kind: 'recipe', recipe: id, name: r.name, total: r.seconds ?? DEFAULT_SECONDS, t: 0, x: p.x, z: p.z, startedAt: this.sim.time });
    return { ok: true, text: '' };
  }

  startTool(p: PlayerState, tool: number, parts: Partial<ToolParts>): { ok: boolean; text: string } {
    if (!CONFIG.crafting.timed) return this.finishNow(p, { kind: 'tool', tool, parts });
    this.jobs.set(p.id, { kind: 'tool', tool, parts: { ...parts }, name: `${ITEMS[tool]?.name ?? '도구'} 만들기`, total: TOOL_SECONDS, t: 0, x: p.x, z: p.z, startedAt: this.sim.time });
    return { ok: true, text: '' };
  }

  /** 시간 없이 바로 만든다 (CONFIG.crafting.timed 가 꺼져 있을 때) */
  private finishNow(p: PlayerState, j: { kind: 'recipe' | 'tool'; recipe?: string; tool?: number; parts?: Partial<ToolParts> }): { ok: boolean; text: string } {
    if (j.kind === 'recipe') {
      const r = RECIPES.find((x) => x.id === j.recipe)!;
      const res = this.sim.craft(p, r);
      if (res.ok) return { ok: true, text: `${r.name}: ${ITEMS[r.output[0]].name} ${r.output[1]}개` };
      return { ok: false, text: res.reason === 'full' ? '더는 들 수 없다 (최대 무게)' : res.reason === 'station' ? '제작대 가까이에서만 만들 수 있다' : res.reason === 'tool' ? '도구가 필요하다' : '재료가 모자라다' };
    }
    const res = this.sim.craftTool(p, j.tool!, j.parts!);
    return { ok: res.ok, text: res.text };
  }

  cancel(p: PlayerState, why = ''): void {
    if (this.jobs.delete(p.id) && why) this.sim.events.push(p.id, why, 'bad');
  }

  update(dt: number): void {
    for (const p of this.sim.players) {
      const j = this.jobs.get(p.id);
      if (!j) continue;
      if (p.dead) {
        this.jobs.delete(p.id);
        continue;
      }
      if (Math.hypot(p.x - j.x, p.z - j.z) > MOVE_LIMIT || p.hurtAt > j.startedAt) {
        this.cancel(p, `${j.name}이(가) 끊겼다`);
        continue;
      }
      j.t += dt;
      if (j.t < j.total) continue;
      this.jobs.delete(p.id);
      if (j.kind === 'recipe') {
        const r = RECIPES.find((x) => x.id === j.recipe)!;
        const res = this.sim.craft(p, r);
        this.sim.events.push(p.id, res.ok ? `${r.name}: ${ITEMS[r.output[0]].name} ${r.output[1]}개` : res.reason === 'full' ? '더는 들 수 없다 (최대 무게)' : '재료가 모자라다', res.ok ? 'good' : 'bad');
      } else {
        const res = this.sim.craftTool(p, j.tool!, j.parts!);
        this.sim.events.push(p.id, res.text, res.ok ? 'good' : 'bad');
      }
    }
  }
}

