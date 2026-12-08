import { gfx, Q } from '../render/Renderer.js';
import { $ } from '../util/dom.js';

/* ------------------------------ 루프 ------------------------------
   GameLoop = 고정 스텝 시뮬레이션(tick) + 렌더 프레임(frame) 의 유일한 진입점.
   - simSystems  : tick(dt) 마다 등록 순서대로 system.update(dt)  (Game 이 순서를 정한다)
   - frameSystems: 렌더 프레임마다 system.update(dt, paused)       (시각 동기화 · 카메라 · 조준선 · HUD)
   테스트/봇 벤치는 tick(=window.__aos.update) 과 step(=stepSim) 을 직접 호출한다. */
export class GameLoop {
  constructor(game) {
    this.game = game;
    this.simSystems = [];
    this.frameSystems = [];
    this.last = performance.now(); this.fpsAcc = 0; this.fpsN = 0; this.lowFps = 0;
    this.frame = this.frame.bind(this);
    this.tick = this.tick.bind(this);
    this.step = this.step.bind(this);
  }
  addSim(...sys) { this.simSystems.push(...sys); return this; }
  addFrame(...sys) { this.frameSystems.push(...sys); return this; }
  /* 시뮬레이션 1틱: 게임이 끝난 뒤에는 시간이 느리게(0.4배) 흐른다 */
  tick(dt) {
    const G = this.game.state;
    if (G.over) { dt = dt * 0.4; }
    G.t += dt;
    for (const s of this.simSystems) s.update(dt);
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
  frame(now) {
    const G = this.game.state, g = this.game;
    requestAnimationFrame(this.frame);
    let dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    if (G.running) {
      if (!G.paused) this.simStep(dt);
      for (const s of this.frameSystems) s.update(dt, G.paused);
    } else { // 메뉴 배경: 카메라 천천히 이동
      g.camera.menuIdle(now);
    }
    gfx.render(); g.overlay.draw();
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 1) {
      const f = Math.round(this.fpsN / this.fpsAcc); $('fps').textContent = f + ' fps';
      if (f < 28 && Q.level > 0 && G.running) { this.lowFps++; if (this.lowFps >= 3) { Q.level--; this.lowFps = 0; gfx.applyQuality(); g.hud.banner('성능을 위해 화질을 낮췄어요', '#ffd0a0'); } } else this.lowFps = 0;
      this.fpsAcc = 0; this.fpsN = 0;
    }
  }
}
