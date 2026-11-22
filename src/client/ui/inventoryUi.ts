/** 가방 화면: 주머니와 배낭의 내용, 무게, 들기·옮기기·버리기·착용 */
import { CONFIG } from '../../shared/core/config';
import { ITEMS, type Contents, type Inventory } from '../../shared/gameplay/items';
import { canCraft, recipesFor, type Station } from '../../shared/gameplay/recipes';
import { itemLabel } from '../../shared/gameplay/freshness';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const STATION_NAME: Record<string, string> = { stove: '화덕' };
const fmt = (kg: number) => (Math.round(kg * 10) / 10).toString();

export class InventoryUi {
  constructor(
    private readonly onChange: () => void,
    private readonly onDrop: (item: number, n: number) => void = () => {},
    private readonly onCraft: (recipeId: string) => void = () => {},
    private readonly stations: () => Station[] = () => [],
  ) {
    $('invBody').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button[data-act]') as HTMLButtonElement | null;
      if (!b || !this.inv) return;
      const inv = this.inv;
      const act = b.dataset.act!;
      if (act === 'craft') {
        this.onCraft(b.dataset.recipe!);
        this.render(inv);
        this.onChange();
        return;
      }
      const item = Number(b.dataset.item);
      const from = b.dataset.from === 'pockets' ? 'pockets' : Number(b.dataset.from);
      const n = Number(b.dataset.n ?? 1);
      if (act === 'hold') inv.held = inv.held === item ? 0 : item;
      else if (act === 'drop') {
        const src = from === 'pockets' ? inv.pockets : inv.bags[from as number]?.contents;
        if (src && (src[item] ?? 0) > 0) {
          const out = Math.min(n, src[item]);
          src[item] -= out;
          this.onDrop(item, out); // 앞 바닥으로 던진다
          if (src[item] <= 0) delete src[item];
          if (inv.held === item && inv.count(item) === 0) inv.held = 0;
        }
      } else if (act === 'move') {
        const to = b.dataset.to === 'pockets' ? 'pockets' : Number(b.dataset.to);
        inv.move(item, n, from, to);
      } else if (act === 'wear') inv.wear(Number(b.dataset.bag));
      else if (act === 'unwear') inv.unwear();
      this.render(inv);
      this.onChange();
    });
  }

  private inv: Inventory | null = null;

  render(inv: Inventory): void {
    this.inv = inv;
    const w = inv.effectiveWeight();
    const sp = Math.round(inv.speedMul() * 100);
    $('invSummary').textContent = `몸이 느끼는 무게 ${fmt(w)} kg (편한 한도 ${CONFIG.inventory.comfort} kg) · 이동 속도 ${sp}%`;
    const bar = $('invBar') as HTMLElement;
    bar.style.transform = `scaleX(${Math.min(1, w / CONFIG.inventory.maxWeight)})`;
    bar.classList.toggle('over', w > CONFIG.inventory.comfort);

    const parts: string[] = [];
    parts.push(this.section('주머니', inv.pockets, CONFIG.inventory.pockets, 'pockets', 0, inv, '들고 다니는 도구와 소지품'));
    inv.bags.forEach((b, i) => {
      const d = ITEMS[b.item];
      const inner = Object.entries(b.contents).reduce((m, [k, v]) => m + ITEMS[Number(k)].mass * v, 0);
      const wearable = d.reduction !== undefined;
      const head = !wearable
        ? ''
        : b.worn
          ? `<button data-act="unwear" class="mini">벗기</button>`
          : `<button data-act="wear" data-bag="${i}" class="mini">착용</button>`;
      parts.push(
        this.section(
          wearable ? `${d.name}${b.worn ? ' (착용 중)' : ' (벗음)'}` : `${d.name} (음식이 ${d.preserve ?? 1}배 오래 간다)`,
          b.contents,
          d.capacity ?? 0,
          i,
          d.reduction ?? 0,
          inv,
          !wearable ? '음식을 넣어 두면 천천히 상한다. 들고 다니면 무겁다' : b.worn ? `안의 무게가 ${Math.round((d.reduction ?? 0) * 100)}% 줄어든다 · 지금 몸에 ${fmt(inner * (1 - (d.reduction ?? 0)))} kg` : '벗으면 안의 무게가 그대로 느껴진다',
          head,
        ),
      );
    });
    parts.push(this.crafting(inv));
    $('invBody').innerHTML = parts.join('');
  }

  private hour(): number | null {
    return this.inv?.clock?.hourStamp ?? null;
  }

  /** 맨손과 가까이 있는 제작대로 만들 수 있는 것들 */
  private crafting(inv: Inventory): string {
    const parts = [this.craftSection(inv, 'hand', '제작', '맨손')];
    for (const s of this.stations()) parts.push(this.craftSection(inv, s, STATION_NAME[s] ?? s, '근처'));
    return parts.join('');
  }

  private craftSection(inv: Inventory, station: Station, title: string, tag: string): string {
    const rows = recipesFor(station).map((r) => {
      const ins = r.inputs.map(([i, n]) => `${ITEMS[i].name} ${n}`).join(' + ');
      const [oi, on] = r.output;
      const c = canCraft(inv, r);
      const why = c.ok ? '' : c.reason === 'full' ? '(가방이 가득)' : '(재료 부족)';
      return `<div class="irow"><span>${r.name} <small>${ins} → ${ITEMS[oi].name} ${on}</small></span><span><button data-act="craft" data-recipe="${r.id}" class="mini" ${c.ok ? '' : 'disabled'}>만들기 ${why}</button></span></div>`;
    });
    return `<div class="isec"><h3>${title} <small>${tag}</small></h3>${rows.join('') || '<p>만들 수 있는 것이 없다</p>'}</div>`;
  }

  private section(title: string, c: Contents, cap: number, id: 'pockets' | number, reduction: number, inv: Inventory, note: string, head = ''): string {
    const used = Object.entries(c).reduce((m, [k, v]) => m + ITEMS[Number(k)].mass * v, 0);
    const rows = Object.entries(c)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => {
        const d = ITEMS[Number(k)];
        const holdable = d.kind !== 'container';
        const other = id === 'pockets' ? (inv.bags.findIndex((b) => b.worn) >= 0 ? inv.bags.findIndex((b) => b.worn) : 0) : 'pockets';
        const canMove = id === 'pockets' ? inv.bags.length > 0 : true;
        const held = inv.held === Number(k);
        return `<div class="irow">
          <i style="background:#${d.hex.toString(16).padStart(6, '0')}"></i>
          <span class="nm">${itemLabel(Number(k), this.hour())} <b>×${v}</b></span>
          <span class="ms">${fmt(d.mass * v)} kg</span>
          ${holdable ? `<button class="mini ${held ? 'on' : ''}" data-act="hold" data-item="${k}">${held ? '든 중' : '들기'}</button>` : ''}
          ${canMove ? `<button class="mini" data-act="move" data-item="${k}" data-from="${id}" data-to="${other}" data-n="1">→${id === 'pockets' ? '배낭' : '주머니'}</button>` : ''}
          <button class="mini warn" data-act="drop" data-item="${k}" data-from="${id}" data-n="1">버림</button>
        </div>`;
      })
      .join('');
    return `<section class="isec">
      <div class="ihead"><b>${title}</b><span>${fmt(used)} / ${cap} kg</span>${head}</div>
      <div class="ibar"><i style="transform:scaleX(${cap ? Math.min(1, used / cap) : 0})"></i></div>
      <small>${note}${reduction ? '' : ''}</small>
      ${rows || '<div class="iempty">비어 있음</div>'}
    </section>`;
  }
}
