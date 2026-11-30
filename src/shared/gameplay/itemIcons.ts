/**
 * 아이템 아이콘 (16x16 도트): 아이템마다 자기를 나타내는 그림 한 장.
 *  - 블록 아이템은 블록 아이콘 (world/blockIcon.ts): 블록 모양으로 보인다
 *  - 그 밖의 아이템은 손으로 그린 도트 (content/icons.ts)
 *  - 그림이 없는 아이템은 아이템 색의 덩어리
 * 직접 조립한 도구는 부품(머리, 손잡이, 로프) 재료 색으로 모양이 달라진다 (opts).
 */
import { blockIcon } from '../world/blockIcon';
import { baseOf } from './batch';
import { hasItemSprite, paintItemIcon, type IconOpts } from './content/icons';
import { ITEMS } from './itemRegistry';
import { Sprite, shadeColor } from './pixelArt';

const cache = new Map<string, Sprite>();

/** 아이템(배치 키여도 됨)의 아이콘. opts 가 있으면 도구 부품 색이 반영된다 */
export function itemIcon(key: number, opts?: IconOpts): Sprite {
  const id = baseOf(key);
  const ck = opts ? `${id}:${opts.head ?? ''}:${opts.handle ?? ''}:${opts.lash ?? ''}` : `${id}`;
  const hit = cache.get(ck);
  if (hit) return hit;
  const def = ITEMS[id];
  let s: Sprite;
  if (hasItemSprite(id)) {
    s = new Sprite();
    paintItemIcon(id, s, opts);
  } else if (def?.block !== undefined) s = blockIcon(def.block);
  else {
    // 아이템 색의 덩어리
    s = new Sprite();
    const c = def?.hex ?? 0x888888;
    s.disc(8, 8, 4.5, c).disc(7, 7, 2.4, shadeColor(c, 1.2)).pts(shadeColor(c, 0.7), [10, 10], [9, 11], [11, 8]).outline(0x1b1a22);
  }
  cache.set(ck, s);
  return s;
}
