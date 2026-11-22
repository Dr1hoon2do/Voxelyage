/** 상호작용 정의. 새 '사용'은 defineInteraction 으로 더한다 (우선순위가 큰 것이 먼저). */
import { facingOf, useKind, FACING_NAME_SHIP, FACING_NAME_WORLD } from '../blockmodels';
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
