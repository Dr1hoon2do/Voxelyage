/* ------------------------------ 경량 프로파일러 ------------------------------
   기본은 꺼져 있다(on=false: GameLoop 는 불리언 하나만 확인). 켜면 프레임 단계/시스템별 ms 를 누적한다.
   할당 없이 누적(acc[label] += ms)하므로 측정 자체의 오버헤드가 작다. 툴: __aos.perf.start() → 프레임 진행 → __aos.perf.report().
   라벨: sim.<system> (시뮬 시스템별) / frame.<system> / render / overlay / hud(frame.hud 포함) / draws, tris (렌더러 통계 평균) */
export class Profiler {
  constructor() { this.on = false; this.sync = false; this.reset(); }   // sync: 프레임마다 GPU 완료를 기다려 render 시간에 래스터 비용을 포함
  reset() { this.acc = Object.create(null); this.frames = 0; this.ticks = 0; this.draws = 0; this.tris = 0; this.totalMs = 0; }
  start(sync = false) { this.reset(); this.on = true; this.sync = sync; }
  stop() { this.on = false; }
  add(label, ms) { this.acc[label] = (this.acc[label] || 0) + ms; }
  /** 프레임 끝: 총 시간과 렌더러 통계 */
  endFrame(ms, info) { this.frames++; this.totalMs += ms; if (info) { this.draws += info.render.calls; this.tris += info.render.triangles; } }
  /** 프레임당 평균 ms (라벨별), draws/tris 평균 */
  report() {
    const f = Math.max(1, this.frames), out = { frames: this.frames, ticks: this.ticks, ms: {} };
    for (const k of Object.keys(this.acc).sort()) out.ms[k] = +(this.acc[k] / f).toFixed(3);
    out.total = +(this.totalMs / f).toFixed(3); out.draws = Math.round(this.draws / f); out.tris = Math.round(this.tris / f);
    return out;
  }
}
