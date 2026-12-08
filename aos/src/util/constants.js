export const BLUE = 0, RED = 1;
export const COL = [0x35a7ff, 0xff4b4b];
export const CSS = ['#35a7ff', '#ff4b4b'];
export const TEAM_NAME = ['블루', '레드'];
export const LANE_HALF = 64;          // 맵 절반 길이 (x)
export const HALF_W = 8.2;            // 라인 절반 폭 (z)
export const BASE_X = 56;             // 넥서스 x
export const SPAWN_X = 49;            // 영웅/미니언 출발 x
export const FOUNTAIN_R = 9;
export const TOWER_X = [21, 39];      // 바깥(1차), 안쪽(2차) 타워 x
export const teamDir = (t) => (t === BLUE ? 1 : -1);      // 적 기지를 향하는 x 방향
export const baseX = (t) => (t === BLUE ? -BASE_X : BASE_X);
