/**
 * 충돌 그룹 (멤버십 << 16 | 필터).
 * 지형·구조물은 기본값(모두와 충돌)이다. 플레이어와 바닥 아이템은 지형·구조물에만 부딪히고 서로는 지나친다.
 */
export const GROUP_WORLD = 0x0001;
export const GROUP_PLAYER = 0x0002;
export const GROUP_DROP = 0x0004;
export const GROUP_ANCHOR = 0x0008;

export const PLAYER_GROUPS = (GROUP_PLAYER << 16) | GROUP_WORLD;
export const DROP_GROUPS = (GROUP_DROP << 16) | GROUP_WORLD;
/** 닻은 지형·구조물에 닿는다 (자기가 매인 구조물과는 관절이 접촉을 끈다) */
export const ANCHOR_GROUPS = (GROUP_ANCHOR << 16) | GROUP_WORLD;
