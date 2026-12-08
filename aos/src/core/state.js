
/* ------------------------------ 게임 상태 ------------------------------ */
export const G = {
  t: 0, units: [], heroes: [], projs: [], queue: [], waveN: 0, waveT: 4, player: null, over: false, paused: true, running: false,
  cam: { x: 0, z: 0 }, shake: 0, diff: 1, cfg: null, auto: false, stats: { gold: 0 }, banner: 0, rootObjs: [], towers: [[], []], nexus: [], inhib: [], chain: [[], []], camps: [], obstacles: [],
};
/* 런타임 공유 가변 상태 (모듈 간 재할당이 필요한 값들) */
export const ST = { statBasic: false, shopSel: null, shopTab: 'rec', shopFilter: 'all' };
/* 호환용 현재 게임 참조: 클래스(Unit/시스템/Combat 등)는 생성자로 game 을 주입받는다. 영웅 스킬/AI 모듈의 함수형 API(damage, nearestFoe …)만 이 참조를 쓴다. */
export const ref = { game: null };
