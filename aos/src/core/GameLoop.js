import { G } from './state.js';
import { makeMinion, spawnWave, updateMinion } from '../units/Minion.js';
import { BLUE, RED } from '../util/constants.js';
import { tickStatus } from '../units/StatusEffects.js';
import { botUpdate } from '../ai/BotController.js';
import { updateHero } from '../units/Hero.js';
import { updateStructure } from '../units/Structure.js';
import { separate } from '../units/Unit.js';
import { updateProjs } from '../combat/Projectiles.js';
import { Q, applyQuality, camera, renderer, scene } from '../render/Renderer.js';
import { updateFx } from '../render/Fx.js';
import { playerInput } from '../ui/InputController.js';
import { syncVisual } from '../systems/VisualSystem.js';
import { updateCamera } from '../systems/CameraSystem.js';
import { updateAimIndicator } from '../ui/AimIndicator.js';
import { banner, updateHud } from '../ui/Hud.js';
import { drawUI } from '../render/UICanvas.js';
import { $ } from '../util/dom.js';

/* ------------------------------ 메인 갱신 ------------------------------ */
export function update(dt) {
  if (G.over) { dt = dt * 0.4; }
  G.t += dt;
  // 웨이브
  G.waveT -= dt;
  if (G.waveT <= 0 && !G.over) { G.waveT = 28; spawnWave(BLUE); spawnWave(RED); G.waveN++; }
  for (let i = G.queue.length - 1; i >= 0; i--) { const q = G.queue[i]; if (G.t >= q.t) { makeMinion(q.team, q.kind); G.queue.splice(i, 1); } }
  for (const u of G.units) {
    if (u.dead) { if (u.type !== 'hero') u.deadT += dt; continue; }
    if (!u.structure) tickStatus(u, dt);
    if (u.type === 'hero') { if (u.bot) botUpdate(u, dt); updateHero(u, dt); }
    else if (u.type === 'minion') updateMinion(u, dt);
    else updateStructure(u, dt);
  }
  for (const h of G.heroes) if (h.def.gtick) h.def.gtick(h, dt);
  // 죽은 영웅도 갱신
  for (const h of G.heroes) if (h.dead) { if (h.bot) botUpdate(h, dt); updateHero(h, dt); }
  separate(dt);
  updateProjs(dt);
  // 골드 패시브는 영웅 갱신에 포함. 정리
  for (let i = G.units.length - 1; i >= 0; i--) {
    const u = G.units[i];
    if (u.type === 'minion' && u.dead && u.deadT > 1.1) { scene.remove(u.obj); G.units.splice(i, 1); }
  }
  updateFx(dt);
  G.shake = Math.max(0, G.shake - dt * 1.4);
}

/* ------------------------------ 루프 ------------------------------ */
export let last = performance.now(), fpsAcc = 0, fpsN = 0, lowFps = 0;
export function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (G.running) {
    if (!G.paused) { playerInput(); update(dt); }
    syncVisual(G.paused ? 0 : dt); updateCamera(dt); updateAimIndicator(); updateHud();
  } else { // 메뉴 배경: 카메라 천천히 이동
    G.cam.x = Math.sin(now / 6000) * 20; camera.position.set(G.cam.x, 15.5, 11.5); camera.lookAt(G.cam.x, 0.3, 0);
  }
  renderer.render(scene, camera); drawUI();
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { const f = Math.round(fpsN / fpsAcc); $('fps').textContent = f + ' fps'; if (f < 28 && Q.level > 0 && G.running) { lowFps++; if (lowFps >= 3) { Q.level--; lowFps = 0; applyQuality(); banner('성능을 위해 화질을 낮췄어요', '#ffd0a0'); } } else lowFps = 0; fpsAcc = 0; fpsN = 0; }
}
export function stepSim(seconds, dt = 1 / 30) { const n = Math.round(seconds / dt); for (let i = 0; i < n && !G.over; i++) { playerInput(); update(dt); } syncVisual(dt); }

/* ------------------------------ 부트 ------------------------------ */
