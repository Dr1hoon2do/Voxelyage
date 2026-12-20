import { HERO_KEYS } from '../heroes/registry.js';

/* 5 vs 5 팀 모드: 역할(탑 정글 미드 원딜 서포터) ↔ 라인/기본 영웅, 팀 구성.
   라인: 탑 0, 미드 1, 원딜+서포터 2(바텀 듀오). 정글러는 라인이 없다: h.li 는 '보는 라인 뷰'일 뿐이라 기본 미드(1), 갱킹 중엔 그 라인(ai/Roles.js). */
export const ROLES = ['top', 'jungle', 'mid', 'adc', 'support'];
export const ROLE_NAME = { top: '탑', jungle: '정글', mid: '미드', adc: '원딜', support: '서포터' };
export const ROLE_LANE = { top: 0, jungle: 1, mid: 1, adc: 2, support: 2 };
export const ROLE_HERO = { top: 'harin', jungle: 'beta', mid: 'azure', adc: 'vanguard', support: 'lumina' };
/** 한 팀 5명(ROLES 순서). mine = {role, def}: 그 역할은 고정, 나머지는 역할별 기본 영웅이되 팀 안에서 겹치면 아직 안 쓴 영웅으로 바꾼다 */
export function composeTeam(mine) {
  const used = new Set(mine ? [mine.def] : []);
  return ROLES.map((role) => {
    if (mine && role === mine.role) return { role, def: mine.def, lane: ROLE_LANE[role] };
    let d = ROLE_HERO[role]; if (used.has(d)) d = HERO_KEYS.find((k) => !used.has(k)) || d;
    used.add(d); return { role, def: d, lane: ROLE_LANE[role] };
  });
}
/** 사람이 role 을 맡는 5v5 설정 (적 팀 = 기본 구성). 같은 영웅이 양 팀에 있어도 된다 */
export function make5v5Cfg({ role = 'mid', def = ROLE_HERO[role], diff = 1 } = {}) {
  const blue = composeTeam({ role, def }).map((o) => (o.role === role ? { ...o, player: true } : o));
  return { mode: '5v5', blue, red: composeTeam(null), diff, lanes: [0, 1, 2] };
}
