import { gfx, Q } from '../render/Renderer.js';
import { $ } from '../util/dom.js';

/* ------------------------------ 루프 ------------------------------
   GameLoop = 고정 스텝 시뮬레이션(tick) + 렌더 프레임(frame) 의 유일한 진입점.
   - simSystems  : tick(dt) 마다 등록 순서대로 system.update(dt)  (Game 이 순서를 정한다)
   - frameSystems: 렌더 프레임마다 system.update(dt, paused)       (시각 동기화 · 카메라 · 조준선 · HUD)
   테스트/봇 벤치는 tick(=window.__aos.update) 과 step(=stepSim) 을 직접 호출한다.
   game.perf(Profiler)가 켜져 있으면 시스템/렌더/오버레이 단계별 ms 를 기록한다(꺼져 있으면 불리언 하나 확인). */
const now = () => performance.now();
export class GameLoop {
  constructor(game) {
    this.game = game;
    this.simSystems = [];     // { name, sys }
    this.frameSystems = [];
    this.last = performance.now(); this.fpsAcc = 0; this.fpsN = 0; this.lowFps = 0;
    this.frame = this.frame.bind(this);
    this.tick = this.tick.bind(this);
    this.step = this.step.bind(this);
  }
  /** addSim(['wave', new WaveSystem(g)], ...) : [프로파일 이름, 시스템] */
  addSim(...entries) { for (const [name, sys] of entries) this.simSystems.push({ name, sys }); return this; }
  addFrame(...entries) { for (const [name, sys] of entries) this.frameSystems.push({ name, sys }); return this; }
  /* 시뮬레이션 1틱: 게임이 끝난 뒤에는 시간이 느리게(0.4배) 흐른다 */
  tick(dt) {
    const G = this.game.state, P = this.game.perf;
    if (G.over) { dt = dt * 0.4; }
    G.t += dt;
    if (P.on) { P.ticks++; for (const e of this.simSystems) { const t0 = now(); e.sys.update(dt); P.add('sim.' + e.name, now() - t0); } }
    else for (const e of this.simSystems) e.sys.update(dt);
  }
  /* 입력 폴링 + 시뮬레이션 1틱 */
  simStep(dt) { this.game.input.update(); this.tick(dt); }
  /* 렌더 없이 seconds 만큼 진행 (테스트용) */
  step(seconds, dt = 1 / 30) {
    const G = this.game.state;
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n && !G.over; i++) this.simStep(dt);
    this.game.visual.update(dt, false);
  }
  start() { requestAnimationFrame(this.frame); }
  frame(t) {
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (t - this.last) / 1000); this.last = t;
    this.frameStep(dt, t);
  }
  /* 프레임 본체 (rAF 와 분리: 툴이 고정 dt 로 직접 호출해 측정할 수 있다) */
  frameStep(dt, t = performance.now()) {
    const G = this.game.state, g = this.game, P = g.perf, on = P.on, f0 = on ? now() : 0;
    if (G.running) {
      if (!G.paused) { const t0 = on ? now() : 0; this.simStep(dt); if (on) P.add('sim', now() - t0); }
      if (on) for (const e of this.frameSystems) { const t0 = now(); e.sys.update(dt, G.paused); P.add('frame.' + e.name, now() - t0); }
      else for (const e of this.frameSystems) e.sys.update(dt, G.paused);
    } else { // 메뉴 배경: 카메라 천천히 이동
      g.camera.menuIdle(t);
    }
    let t1 = on ? now() : 0;
    gfx.render();
    if (on) { if (P.sync) { const gl = gfx.renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this._px || (this._px = new Uint8Array(4))); }   // GPU 완료까지 대기(소프트웨어 GL 에서 렌더 비용을 프레임에 귀속)
      const t2 = now(); P.add('render', t2 - t1); t1 = t2; }
    g.overlay.draw(dt); if (on) P.add('overlay', now() - t1);
    if (on) P.endFrame(now() - f0, gfx.renderer.info);
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 1) {
      const f = Math.round(this.fpsN / this.fpsAcc); $('fps').textContent = f + ' fps';
      if (f < 28 && Q.level > 0 && G.running) { this.lowFps++; if (this.lowFps >= 3) { Q.level--; this.lowFps = 0; gfx.applyQuality(); g.hud.banner('성능을 위해 화질을 낮췄어요', '#ffd0a0'); } } else this.lowFps = 0;
      this.fpsAcc = 0; this.fpsN = 0;
    }
  }
}
