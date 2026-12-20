export const BLUE = 0, RED = 1, NEUTRAL = 2;   // NEUTRAL = 정글 몬스터 진영 (모든 팀의 적)
export const COL = [0x35a7ff, 0xff4b4b, 0x9be06a];
export const CSS = ['#35a7ff', '#ff4b4b', '#9be06a'];
export const TEAM_NAME = ['블루', '레드', '중립'];
/* ---- 맵 기하 (시뮬레이션 좌표계: 블루 기지 -x / 레드 기지 +x) ----
   화면에서는 카메라를 VIEW_YAW(45°) 돌려 미드가 좌하(블루) → 우상(레드) 대각선으로 보인다. 맵 = 마름모 |x|+|z| <= MAP_R (화면에선 정사각형).
   3라인(0=탑 1=미드 2=바텀, world/Lane.js 의 LANES 폴리라인): 미드 = x 축, 탑(z<0)/바텀(z>0) = 마름모 변을 따라 꺾이는 라인.
   강 = x≈0 의 세로 띠(|x|<RIVER_HALF, z 방향 전체)로 미드를 가로지르고 탑/바텀 라인의 꺾임점을 지난다. 라인 폭 밖은 정글(걸어다닐 수 있음). */
export const LANE_HALF = 68;          // 플레이 영역 x 한계 (기지 뒤 여유)
export const HALF_W = 8.2;            // 라인 절반 폭
export const MAP_R = 90;              // 마름모 반경
export const BASE_X = 60;             // 넥서스 x
export const SPAWN_X = 53;            // 영웅/미니언 출발 x
export const FOUNTAIN_R = 9;
export const RIVER_HALF = 6.5;        // 강 절반 폭 (x)
export const LANE_NAMES = ['탑', '미드', '바텀'];
export const VIEW_YAW = Math.PI / 4;
/* 화면 벡터(오른쪽 sx, 아래쪽 sy) ↔ 월드(x,z). 조이스틱/조준 드래그/미니맵이 쓴다 */
export const viewToWorld = (sx, sy) => [sx * Math.cos(VIEW_YAW) - sy * Math.sin(VIEW_YAW), sx * Math.sin(VIEW_YAW) + sy * Math.cos(VIEW_YAW)];
export const worldToView = (x, z) => [x * Math.cos(VIEW_YAW) + z * Math.sin(VIEW_YAW), -x * Math.sin(VIEW_YAW) + z * Math.cos(VIEW_YAW)];
/* 구조물 스탯 + 배치. 순서 = 라인별 파괴 순서(앞 단계가 무너져야 다음을 공격 가능): 라인마다 t1,t2,t3,inhib 한 벌, 기지에 twinA,twinB,nexus 하나.
   arcs = [탑,미드,바텀] 라인의 블루 쪽 끝에서의 호 길이 (레드는 반대쪽 끝 기준 거울), 미드 값은 예전 x 위치와 같다 (22/34/44/49.5).
   rx,z = 기지 구조물 위치 (블루 x=-rx, 레드 +rx) */
export const STRUCTS = [
  { k: 't1', type: 'tower', tier: 1, arcs: [46, 38, 46], hp: 1700, armor: 25, dmg: 110 },
  { k: 't2', type: 'tower', tier: 2, arcs: [28, 26, 28], hp: 1900, armor: 30, dmg: 125 },
  { k: 't3', type: 'tower', tier: 3, arcs: [14, 16, 14], hp: 2100, armor: 35, dmg: 140 },
  { k: 'inhib', type: 'inhib', tier: 4, arcs: [6, 10.5, 6], hp: 1500, armor: 20 },
  { k: 'twinA', type: 'tower', tier: 4, rx: 54, z: -5.5, hp: 1600, armor: 40, dmg: 150, twin: true },
  { k: 'twinB', type: 'tower', tier: 4, rx: 54, z: 5.5, hp: 1600, armor: 40, dmg: 150, twin: true },
  { k: 'nexus', type: 'nexus', tier: 5, rx: 60, z: 0, hp: 2200, armor: 40 },
];
export const INHIB_RESPAWN = 240;     // 억제기 부활 시간(초)
export const teamDir = (t) => (t === BLUE ? 1 : -1);      // 적 기지를 향하는 x 방향
export const baseX = (t) => (t === BLUE ? -BASE_X : BASE_X);
/* 영웅 성장 상수 (units/Hero.js 가 재노출) */
export const MAX_LV = 12;
export const R_LEVELS = [4, 8, 12];
export const xpNeed = (lv) => 110 + 70 * lv;
