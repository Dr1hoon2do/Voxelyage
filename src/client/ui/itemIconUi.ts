/**
 * 화면(HTML)에 아이템 아이콘을 넣는다. 아이콘은 16x16 도트 그림(shared/gameplay/itemIcons.ts)이고,
 * 작은 캔버스에 그려 data URL 로 만들어 나눠 쓴다. 크기는 CSS(.ic)가 정수 배율로 늘린다 (image-rendering: pixelated).
 */
import type { IconOpts } from '../../shared/gameplay/content/icons';
import { isInstanceKey } from '../../shared/gameplay/itemInstances';
import { itemIcon } from '../../shared/gameplay/itemIcons';
import { ITEMS } from '../../shared/gameplay/itemRegistry';
import { Item } from '../../shared/gameplay/content/itemIds';
import type { Sim } from '../../shared/sim';
import { ICON } from '../../shared/gameplay/pixelArt';

const urls = new Map<string, string>();

/** 아이템(배치 키여도 됨)의 아이콘 주소 */
export function iconUrl(item: number, opts?: IconOpts): string {
  const sp = itemIcon(item, opts);
  const key = `${item}:${opts ? `${opts.head}:${opts.handle}:${opts.lash}` : ''}`;
  let u = urls.get(key);
  if (!u) {
    const c = document.createElement('canvas');
    c.width = c.height = ICON;
    const ctx = c.getContext('2d')!;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(sp.data), ICON, ICON), 0, 0);
    u = c.toDataURL();
    urls.set(key, u);
  }
  return u;
}

/** 목록 한 줄의 앞에 붙는 아이콘 (img). 이름이 잘려도 알아볼 수 있게 크게 보인다 */
export const iconImg = (item: number, opts?: IconOpts): string => `<img class="ic" alt="" draggable="false" src="${iconUrl(item, opts)}">`;

/** 도구 머리 재료의 아이콘 색 (아이템 색과 다르게 보이는 것만) */
const HEAD_COLOR: Record<number, number> = { [Item.Flint]: 0x4a4a54, [Item.CopperIngot]: 0xd08a4c, [Item.IronIngot]: 0xb4bcc6, [Item.Obsidian]: 0x2e2650 };

/** 직접 조립한 도구의 부품 색 (머리, 손잡이, 로프). 부품이 없는 아이템이면 undefined */
export function toolIconOpts(sim: Sim, key: number): IconOpts | undefined {
  const parts = isInstanceKey(key) ? sim.items.get(key)?.parts : undefined;
  if (!parts) return undefined;
  const hex = (i: number | undefined): number | undefined => (i === undefined ? undefined : ITEMS[i]?.hex);
  return { head: parts.head === undefined ? undefined : HEAD_COLOR[parts.head] ?? hex(parts.head), handle: hex(parts.handle), lash: hex(parts.lashing) };
}
