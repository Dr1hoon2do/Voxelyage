
/* ------------------------------ 게임 상태 ------------------------------ */
export const G = {
  t: 0, units: [], heroes: [], projs: [], queue: [], waveN: 0, waveT: 4, player: null, over: false, paused: true, running: false,
  cam: { x: 0, z: 0 }, shake: 0, diff: 1, cfg: null, auto: false, stats: { gold: 0 }, banner: 0, rootObjs: [], towers: [[], []], nexus: [], inhib: [], chain: [[], []], camps: [], obstacles: [],
};
/* 런타임 공유 가변 상태 (모듈 간 재할당이 필요한 값들) */
export const ST = { statBasic: false, shopSel: null, shopTab: 'rec', shopFilter: 'all' };
