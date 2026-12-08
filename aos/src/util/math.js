/* 시뮬레이션 전용 난수(mulberry32). three.js 가 객체/재질 UUID 를 만들 때 Math.random 을 소비하므로(렌더 캐시 상태에 따라 횟수가 달라짐)
   게임 로직이 Math.random 을 직접 쓰면 "이전에 어떤 게임을 했는지"에 따라 결과가 달라진다. 로직은 rand/rnd, 연출(파티클 등)은 rndFx 를 쓴다.
   Game.newGame 이 시작할 때 Math.random 에서 시드를 한 번 뽑아(cfg.seed 가 있으면 그 값) 재시드한다. */
export class Rng {
  constructor(seed = 1) { this.s = seed >>> 0; }
  seed(v) { this.s = v >>> 0; }
  next() { let t = (this.s = (this.s + 0x6D2B79F5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
}
export const simRng = new Rng(1);
export const rand = () => simRng.next();
export const rnd = (a, b) => a + rand() * (b - a);
export const rndFx = (a, b) => a + Math.random() * (b - a);   // 연출 전용 (시뮬레이션 상태에 영향 없음)
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
