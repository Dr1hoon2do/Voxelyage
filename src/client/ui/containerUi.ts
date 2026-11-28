/**
 * 내용물 창: 화덕, 건조대, 물통 같은 설치 블록의 칸과 내 가방 사이에서 물건을 옮긴다.
 * 칸마다 들어 있는 것(꺼내기)과 내 가방에서 넣을 수 있는 것(넣기)을 보여 주고, 단추 하나로 옮긴다 (터치에서도 같은 방식).
 */
import { formatAmount, isWeightUnit } from '../../shared/gameplay/units';
import { ITEMS } from '../../shared/gameplay/items';
import type { ContainerView, SlotView } from '../../shared/systems/blockStates';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const fmt = (kg: number) => (Math.round(kg * 100) / 100).toString();
/** 한 번에 옮기는 양: 무게 단위(g) 아이템은 100, 나머지는 1 */
const STEP = (key: number): number => (isWeightUnit(key) ? 100 : 1);
const ALL = 1_000_000;

export interface ContainerHandlers {
  /** 칸과 가방 사이로 옮긴다. in: 가방 → 칸, out: 칸 → 가방 */
  move(slot: string, key: number, n: number, dir: 'in' | 'out'): void;
  /** 작업대 동작 (불 붙이기 …) */
  act(action: string): void;
  close(): void;
}

export class ContainerUi {
  constructor(private readonly h: ContainerHandlers) {
    $('contBody').addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('button[data-do]') as HTMLButtonElement | null;
      if (a && !a.disabled) {
        this.h.act(a.dataset.do!);
        return;
      }
      const b = (e.target as HTMLElement).closest('button[data-act]') as HTMLButtonElement | null;
      if (!b || b.disabled) return;
      const key = Number(b.dataset.item);
      const n = b.dataset.n === 'all' ? ALL : Number(b.dataset.n);
      this.h.move(b.dataset.slot!, key, n, b.dataset.act === 'put' ? 'in' : 'out');
    });
    $('btnContClose').addEventListener('click', () => this.h.close());
  }

  render(view: ContainerView | null, note = ''): void {
    if (!view) {
      $('contTitle').textContent = '열 수 없다';
      $('contBody').innerHTML = '<p>너무 멀어졌거나 블록이 사라졌다.</p>';
      $('contNote').textContent = '';
      return;
    }
    $('contTitle').textContent = view.title;
    $('contNote').textContent = note;
    const top = (view.status ? `<p class="cstatus" id="contStatusLive">${view.status}</p>` : '') +
      (view.actions.length
        ? `<div class="cacts">${view.actions.map((a) => `<button class="mini" data-do="${a.id}" ${a.why ? 'disabled' : ''}>${a.label}</button>${a.why ? `<small>${a.why}</small>` : ''}`).join('')}</div>`
        : '');
    $('contBody').innerHTML = top + view.slots.map((s) => this.slot(s)).join('');
  }

  private row(item: { key: number; label: string; n: number }, slot: string, act: 'put' | 'take'): string {
    const d = ITEMS[item.key];
    const step = STEP(item.key);
    const arrow = act === 'put' ? '넣기' : '꺼내기';
    const stepText = step === 1 ? '1' : formatAmount(item.key, step);
    return `<div class="irow"><i style="background:${hex(d.hex)}"></i>
      <span class="nm">${item.label} <b>${formatAmount(item.key, item.n)}</b></span>
      <button class="mini" data-act="${act}" data-slot="${slot}" data-item="${item.key}" data-n="${step}">${arrow} ${stepText}</button>
      <button class="mini" data-act="${act}" data-slot="${slot}" data-item="${item.key}" data-n="all" ${item.n > step ? '' : 'disabled'}>전부</button>
    </div>`;
  }

  private slot(s: SlotView): string {
    const frac = s.capacity ? Math.min(1, s.used / s.capacity) : 0;
    const inside = s.items.length ? s.items.map((i) => this.row(i, s.name, 'take')).join('') : '<div class="iempty">비어 있음</div>';
    const cand = s.candidates.length ? s.candidates.map((i) => this.row(i, s.name, 'put')).join('') : '<div class="iempty">넣을 수 있는 물건이 없다</div>';
    return `<section class="isec">
      <div class="ihead"><b>${s.label}</b><span>${fmt(s.used)} / ${fmt(s.capacity)} kg</span></div>
      <div class="ibar"><i style="transform:scaleX(${frac})"></i></div>
      ${inside}
      <small>내 가방에서 넣기</small>
      ${cand}
    </section>`;
  }
}
