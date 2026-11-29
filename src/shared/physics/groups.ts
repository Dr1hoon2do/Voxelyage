/**
 * 충돌 그룹 (멤버십 << 16 | 필터).
 * 지형·구조물은 기본값(모두와 충돌)이다. 플레이어와 바닥 아이템은 지형·구조물에만 부딪히고 서로는 지나친다.
 */
export const GROUP_WORLD = 0x0001;
export const GROUP_PLAYER = 0x0002;
export const GROUP_DROP = 0x0004;
export const GROUP_ANCHOR = 0x0008;
export const GROUP_ENTITY = 0x0010;
/** 땅에 붙은 잎: 플레이어·아이템·닻은 부딪히지만 구조물(쓰러지는 나무, 배)은 지나친다 (이웃 나무의 우거진 잎에 끼어 안 쓰러지는 일을 막는다) */
export const GROUP_LEAF = 0x0020;
/** 지나갈 수 있는 구조물 블록(돛, 풍향계, 노, 수레 손잡이): 플레이어·엔티티·아이템은 지나치지만 지형과 다른 구조물과는 부딪힌다 (구조물이 땅 밑으로 꺼지지 않게) */
export const GROUP_PASSABLE = 0x0040;

/** 지형·구조물: 엔티티의 키네마틱 콜라이더와는 부딪히지 않는다 (엔티티가 갑판 위에 서 있어도 배가 눌리지 않게) */
export const WORLD_GROUPS = (GROUP_WORLD << 16) | (GROUP_WORLD | GROUP_PLAYER | GROUP_DROP | GROUP_ANCHOR | GROUP_PASSABLE);
export const PASSABLE_GROUPS = (GROUP_PASSABLE << 16) | GROUP_WORLD;
export const PLAYER_GROUPS = (GROUP_PLAYER << 16) | GROUP_WORLD | GROUP_ENTITY | GROUP_LEAF;
export const LEAF_GROUPS = (GROUP_LEAF << 16) | (GROUP_PLAYER | GROUP_DROP | GROUP_ANCHOR);
/** 플레이어가 지형·구조물만 조회할 때(앞이 막혔나, 계단·물가 턱): 엔티티는 올라서거나 타고 넘을 것이 아니라서 뺀다 */
export const PLAYER_TERRAIN_QUERY = (GROUP_PLAYER << 16) | GROUP_WORLD | GROUP_LEAF;
/** 엔티티(NPC·동물)는 플레이어에게만 부딪힌다 (지형과는 자기 이동 코드가 처리한다) */
export const ENTITY_GROUPS = (GROUP_ENTITY << 16) | GROUP_PLAYER;
export const DROP_GROUPS = (GROUP_DROP << 16) | GROUP_WORLD | GROUP_LEAF;
/** 닻은 지형·구조물에 닿는다 (자기가 매인 구조물과는 관절이 접촉을 끈다) */
export const ANCHOR_GROUPS = (GROUP_ANCHOR << 16) | GROUP_WORLD | GROUP_LEAF;
