/**
 * 공용 아이템 칸: 가방, 제작, 상자, 크리에이티브 목록이 모두 같은 칸을 쓴다.
 * 칸 안에는 아이콘, 총 무게(오른쪽 위), 개수(오른쪽 아래), 내구도 줄(아래), 장비 중 초록 줄, 새 아이템 점, 즐겨찾기 별이 있고 이름은 마우스를 올렸을 때 설명으로 뜬다.
 */
import { esc } from './invContext';
import { iconImg } from './itemIconUi';
import type { IconOpts } from '../../shared/gameplay/content/icons';

export interface CellOpts {
  key: number;
  /** 오른쪽 아래에 보일 글 (개수) */
  qty?: string;
  /** 오른쪽 위에 보일 글 (총 무게) */
  wt?: string;
  /** 손에 들고 있는 장비 (밑바닥에 초록 줄) */
  eq?: boolean;
  /** 내구도 0~1 (없으면 줄을 그리지 않는다) */
  dur?: number | null;
  fav?: boolean;
  isNew?: boolean;
  sel?: boolean;
  dim?: boolean;
  /** data-act 와 추가 data-* 속성 (이미 이스케이프한 글) */
  act?: string;
  attrs?: string;
  /** 마우스를 올리면 뜨는 설명 (여러 줄) */
  tip?: string;
  icon?: IconOpts;
  title?: string;
}

/** data-tip 에 넣을 수 있게 이스케이프한 글 (줄바꿈은 그대로 두고 CSS 가 살린다) */
export const tipAttr = (text: string): string => `data-tip="${esc(text).replace(/\n/g, '&#10;')}"`;

export function cellHtml(o: CellOpts): string {
  const dur = o.dur === null || o.dur === undefined ? '' : `<i class="dur${o.dur < 0.25 ? ' low' : ''}"><b style="width:${Math.round(o.dur * 100)}%"></b></i>`;
  const cls = ['cell', o.sel ? 'sel' : '', o.dim ? 'dim' : '', o.eq ? 'eq' : ''].filter(Boolean).join(' ');
  return `<div class="${cls}" ${o.act ? `data-act="${o.act}"` : ''} data-key="${o.key}" ${o.attrs ?? ''} ${o.tip ? tipAttr(o.tip) : ''}>${iconImg(o.key, o.icon)}${o.wt ? `<s class="w">${esc(o.wt)}</s>` : ''}${o.qty ? `<s class="q">${esc(o.qty)}</s>` : ''}${dur}${o.isNew ? '<u class="nw"></u>' : ''}${o.fav ? '<u class="fv"></u>' : ''}</div>`;
}
