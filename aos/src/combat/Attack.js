import { damage, faceTo } from './Combat.js';
import { SND } from '../util/audio.js';
import { ST } from '../core/state.js';
import { burst } from '../render/Fx.js';
import { addProj } from './Projectiles.js';
import { COL } from '../util/constants.js';

export function doAttack(a, t) {
  const hero = a.type === 'hero', P = hero ? a.def.passive : null;
  a.atkCd = 1 / (a.as || 1); a.act = 1; faceTo(a, t.x - a.x, t.z - a.z); a.face = a.faceT;
  let dmg = hero ? a.ad * (a.adMul || 1) : a.dmg;
  if (a.siege && t.structure) dmg *= 2.4;
  if (hero) { SND.shoot(a.x); if (P.onAttack) P.onAttack(a, t); }
  if (hero && a.def.melee) {
    ST.statBasic = true; damage(a, t, dmg); ST.statBasic = false; burst(t.x, 1.1, t.z, 0xffffff, 5, 3, 0.3, 0.9); SND.hit(t.x); if (P.onHit) P.onHit(a, t); return;
  }
  if (hero) burst(a.x + Math.sin(a.face) * 0.7, 1.4, a.z + Math.cos(a.face) * 0.7, 0xffffff, 3, 2, 0.15, 1.4);
  if (a.ranged || hero || a.type === 'tower') {
    const fx = a.type === 'tower' ? 0 : Math.sin(a.face) * 0.6, fz = a.type === 'tower' ? 0 : Math.cos(a.face) * 0.6;
    addProj({ x: a.x + fx, y: a.type === 'tower' ? 4.3 : hero ? 1.45 : 1.15, z: a.z + fz, team: a.team, owner: a, target: t, dmg, dtype: a.type === 'minion' && !a.siege ? 'magic' : 'phys', speed: a.type === 'tower' ? 20 : hero ? a.def.pspeed : 12, color: hero ? a.def.proj[a.team] : COL[a.team], size: a.type === 'tower' ? 0.38 : hero ? 0.17 : 0.15 });
  } else {
    damage(a, t, dmg); burst(t.x, 1.1, t.z, 0xffffff, 3, 2, 0.25, 0.7); if (a.type === 'minion') SND.hit(t.x);
  }
}
