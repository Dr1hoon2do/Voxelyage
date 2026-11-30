/** 가방 화면의 작업대 칸: 가까이(약 2m)에 있는 화덕, 증류기, 물통 같은 블록의 상태, 동작, 안에 든 것, 가방에서 넣을 것 */
import { formatAmount, isWeightUnit } from '../../shared/gameplay/units';
import { targetToRef } from '../../shared/protocol';
import type { Place } from '../../shared/systems/blockStates';
import { fmtKg, itemTip } from './itemInfo';
import { tipAttr } from './itemCell';
import { iconImg } from './itemIconUi';
import { esc, type InvContext } from './invContext';

export interface StationEntry {
  id: string;
  place: Place;
  title: string;
  block: number;
  dist: number;
}

const STEP = (key: number): number => (isWeightUnit(key) ? 100 : 1);
const ALL = 1_000_000;

export const stationId = (p: Place): string => `${p.kind}:${p.ship?.id ?? 0}:${p.x},${p.y},${p.z}`;

/** 지금 가까이 있는 작업대 목록 (멀어지면 사라진다) */
export function nearbyStations(ctx: InvContext): StationEntry[] {
  return ctx.sim.blockStates.nearbyStations(ctx.player, 2.2).map((s) => ({ id: stationId(s.place), place: s.place, title: s.title, block: s.block, dist: s.dist }));
}

export class StationPanel {
  click(act: string, el: HTMLElement, st: StationEntry, ctx: InvContext): boolean {
    const ref = targetToRef({ kind: st.place.kind, id: st.block, x: st.place.x, y: st.place.y, z: st.place.z, nx: 0, ny: 1, nz: 0, dist: 1, ship: st.place.ship });
    if (act === 'stDo') {
      const r = ctx.cmd({ type: 'stationAction', target: ref, action: el.dataset.do! });
      if (r.text) ctx.toast(r.text, r.ok ? 'good' : 'warn');
      return true;
    }
    if (act === 'stPut' || act === 'stTake') {
      const key = Number(el.dataset.item);
      const n = el.dataset.n === 'all' ? ALL : Number(el.dataset.n);
      const r = ctx.cmd({ type: 'transfer', target: ref, slot: el.dataset.slot!, item: key, n, dir: act === 'stPut' ? 'in' : 'out' });
      if (!r.ok && r.text) ctx.toast(r.text, 'warn');
      return true;
    }
    return false;
  }

  render(st: StationEntry, ctx: InvContext): string {
    const view = ctx.sim.blockStates.view(ctx.player, st.place);
    if (!view) return '<div class="iempty">너무 멀어졌다</div>';
    const top = (view.status ? `<div class="cstatus">${esc(view.status)}</div>` : '') +
      (view.actions.length ? `<div class="cacts">${view.actions.map((a) => `<button class="mini" data-act="stDo" data-do="${a.id}" ${a.why ? 'disabled' : ''}>${a.label}</button>${a.why ? `<small class="why">${esc(a.why)}</small>` : ''}`).join('')}</div>` : '');
    const row = (it: { key: number; label: string; n: number }, slot: string, act: 'stPut' | 'stTake') => {
      const step = STEP(it.key);
      const stepText = step === 1 ? '1' : formatAmount(it.key, step);
      return `<div class="ir" ${tipAttr(itemTip(ctx.sim, it.key, it.n))}>${iconImg(it.key)}<div class="nm"><b>${esc(it.label)}</b></div><div class="qty">${formatAmount(it.key, it.n)}</div><div class="wt">${fmtKg(ctx.sim.inventoryOf(ctx.player).keyMass(it.key) * it.n)} kg</div><button class="mini" data-act="${act}" data-slot="${slot}" data-item="${it.key}" data-n="${step}">${act === 'stPut' ? '넣기' : '꺼내기'} ${stepText}</button><button class="mini" data-act="${act}" data-slot="${slot}" data-item="${it.key}" data-n="all" ${it.n > step ? '' : 'disabled'}>전부</button></div>`;
    };
    const slots = view.slots
      .map((s) => {
        const inside = s.items.length ? s.items.map((i) => row(i, s.name, 'stTake')).join('') : '<div class="iempty">비어 있음</div>';
        return `<div class="sect"><div class="shead"><b>${s.label}</b><span>${fmtKg(s.used)} / ${fmtKg(s.capacity)} kg</span></div>${inside}</div>`;
      })
      .join('');
    return `<div class="sect"><div class="shead"><b>${st.title}</b><span>${st.dist.toFixed(1)}m</span></div>${top}</div>${slots}<small class="note">오른쪽 인벤토리에서 아이템을 눌러 펼친 뒤 "넣기"를 누르면 들어간다</small>`;
  }

  /** 이 작업대가 열려 있을 때, 내 아이템 key 를 넣을 수 있는 칸들 (오른쪽 목록의 행동 단추용) */
  slotsFor(st: StationEntry, key: number, ctx: InvContext): { slot: string; label: string; step: number }[] {
    const view = ctx.sim.blockStates.view(ctx.player, st.place);
    if (!view) return [];
    return view.slots.filter((s) => s.candidates.some((c) => c.key === key)).map((s) => ({ slot: s.name, label: s.label, step: STEP(key) }));
  }
}
