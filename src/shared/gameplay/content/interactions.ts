/** 상호작용 정의. 새 '사용'은 defineInteraction 으로 더한다 (우선순위가 큰 것이 먼저). */
import { facingOf, useKind, FACING_NAME_SHIP, FACING_NAME_WORLD } from '../../world/blockmodels';
import { defineInteraction } from '../interactions';

/** 조타륜: 배 위의 것은 잡고(이미 잡고 있으면 내리고), 땅 위의 것은 이어진 블록을 배로 조립한다 */
defineInteraction({
  id: 'helm',
  priority: 100,
  match: (c) => useKind(c.target.id) === 'helm',
  run: (c) => {
    if (c.player.mounted) return { type: 'dismount', text: '조타륜을 놓았다', ok: true };
    c.player.fly = false;
    const r = c.sim.interactHelm(c.player, c.target);
    return { type: r.type, text: r.text, ok: r.type !== 'failed' };
  },
  hint: (c) => {
    const ship = c.target.kind === 'ship';
    const f = facingOf(c.target.id);
    const face = ship ? `${FACING_NAME_SHIP[f]} 방향` : `${FACING_NAME_WORLD[f]}쪽`;
    return `조타륜 (${face}) — {사용}으로 잡기`; // {사용} 은 클라이언트가 입력 방식에 맞는 말('우클릭' 또는 '놓기')로 바꾼다
  },
});

const ROPE_NAME = { halyard: '할야드 (돛 올리고 내리기)', sheet: '시트 (돛 각도)' } as const;

/**
 * 돛 줄: 배 위에서 돛에 매인 줄(할야드·시트)을 잡는다. 이미 잡고 있으면 놓는다.
 * 할야드를 잡으면 W/S 로 돛을 올리고 내리고(폄), 시트를 잡으면 A/D 로 붐 각도를 돌린다.
 */
defineInteraction({
  id: 'sailRope',
  priority: 90,
  match: (c) => c.target.kind === 'ship' && c.target.rope !== undefined,
  run: (c) => {
    if (c.player.rope) {
      c.player.rope = 0;
      return { type: 'ropeOff', text: '줄을 놓았다', ok: true };
    }
    if (c.player.mounted) return { type: 'failed', text: '조타륜에서 먼저 내려야 한다', ok: false };
    const t = c.target;
    c.player.rope = t.ship!.id;
    c.player.ropeGroup = t.group!;
    c.player.ropeKind = t.rope!;
    c.player.fly = false;
    return { type: 'roped', text: `${t.rope === 'halyard' ? '할야드' : '시트'}를 잡았다`, ok: true };
  },
  hint: (c) => `${ROPE_NAME[c.target.rope!]} — {사용}으로 ${c.player.rope ? '놓기' : '잡기'}`,
});
