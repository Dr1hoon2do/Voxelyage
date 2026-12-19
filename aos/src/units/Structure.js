import * as THREE from 'three';
import { COL, INHIB_RESPAWN, RED, TEAM_NAME } from '../util/constants.js';
import { structPos } from '../world/Lane.js';
import { Unit } from './Unit.js';
import { scene } from '../render/Renderer.js';
import { dist } from '../util/math.js';
import { burst } from '../render/Fx.js';
import { SND } from '../util/audio.js';

/* ------------------------------ 구조물 ------------------------------ */
export function makeTowerMesh(team, big) {
  const g = new THREE.Group();
  const stone = new THREE.MeshLambertMaterial({ color: 0x9aa1ad });
  const dark = new THREE.MeshLambertMaterial({ color: 0x5b6270 });
  const glow = new THREE.MeshBasicMaterial({ color: COL[team] });
  const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  if (!big) {
    add(new THREE.CylinderGeometry(1.9, 2.2, 0.8, 10), dark, 0.4);
    add(new THREE.CylinderGeometry(1.1, 1.5, 4.2, 10), stone, 2.9);
    add(new THREE.CylinderGeometry(1.6, 1.2, 0.6, 10), dark, 5.2);
    const ring = add(new THREE.TorusGeometry(1.25, 0.1, 6, 20), glow, 3.2); ring.rotation.x = Math.PI / 2;
    g.crystal = add(new THREE.OctahedronGeometry(0.75), glow, 6.2);
  } else {
    add(new THREE.CylinderGeometry(3.2, 3.8, 1, 12), dark, 0.5);
    add(new THREE.CylinderGeometry(2.2, 2.8, 2.2, 12), stone, 2.1);
    const ring = add(new THREE.TorusGeometry(2.5, 0.14, 6, 24), glow, 2.7); ring.rotation.x = Math.PI / 2;
    g.crystal = add(new THREE.OctahedronGeometry(1.7), glow, 5.2); g.crystal.scale.y = 1.5;
  }
  g.glowMat = glow; g.scale.setScalar(big ? 0.72 : 0.66); return g;
}
export function makeInhibMesh(team) {
  const g = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: 0x4b5160 }), stone = new THREE.MeshLambertMaterial({ color: 0x8a909c }), glow = new THREE.MeshBasicMaterial({ color: COL[team] });
  const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  add(new THREE.BoxGeometry(3.4, 0.7, 3.4), dark, 0.35);
  add(new THREE.BoxGeometry(2.2, 0.9, 2.2), stone, 1.15);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new THREE.BoxGeometry(0.5, 1.6, 0.5), stone, 1.9).position.set(sx * 1.2, 1.9, sz * 1.2);
  g.crystal = add(new THREE.OctahedronGeometry(1.1), glow, 3.0); g.crystal.scale.y = 1.4;
  g.glowMat = glow; g.scale.setScalar(0.8); return g;
}
/* ------------------------------ 구조물 클래스 ------------------------------
   Structure = Unit + 메시/크리스탈 회전. 하위 클래스: Tower(포탑 공격), Inhibitor(부활), Nexus(파괴 시 게임 종료).
   def = constants.STRUCTS 항목 (위치는 structPos: 라인 구조물은 라인 li 의 호 길이, 기지 구조물은 ∓rx). 포탑 티어가 높을수록 크고 단단하다. */
export class Structure extends Unit {
  constructor(game, team, def, li = -1) {
    const big = def.type === 'nexus', inh = def.type === 'inhib', { x, z } = structPos(team, def, li);
    super(game, {
      type: def.type, team, x, z, li, r: big ? 2.0 : inh ? 1.6 : 1.25, hp: def.hp, armor: def.armor, mr: def.armor, structure: true, h: big ? 5.4 : inh ? 4.2 : 5.2,
      dmg: def.dmg || 0, as: 0.9, range: 7.8, tstack: 0, tlast: null, tier: def.tier, key: def.k, twin: !!def.twin,
    });
    this.maxhp = this.hp; this.obj = inh ? makeInhibMesh(team) : makeTowerMesh(team, big);
    if (!big && !inh) this.obj.scale.setScalar(0.6 + 0.04 * def.tier);
    this.obj.position.set(x, 0, z); scene.add(this.obj);
    this.spawn();
  }
  update(dt) {
    if (this.dead) return;
    const s = this;
    if (s.obj.crystal) { s.obj.crystal.rotation.y += dt * 1.5; s.obj.crystal.position.y += Math.sin(this.game.state.t * 2 + s.x) * dt * 0.15; }
  }
  /* 공통 파괴 연출 + 보상 (하위 클래스가 이어서 처리) */
  onDeath(killer) {
    const u = this, G = this.game.state;
    burst(u.x, 3, u.z, COL[u.team], 40, 9, 1.2, 1.6); burst(u.x, 3, u.z, 0xffffff, 20, 6, 1, 1.2);
    SND.boom(u.x); G.shake = 0.7; u.fallen = true;
  }
}
export class Tower extends Structure {
  update(dt) {
    if (this.dead) return;
    super.update(dt);
    const s = this, G = this.game.state, world = this.game.world;
    s.atkCd -= dt;
    const inR = (u) => dist(s, u) - u.r * 0.5 <= s.range;
    let t = null;
    for (const h of G.heroes) { if (h.team !== s.team && world.targetable(h) && (h.towerAggro || 0) > G.t && inR(h)) { t = h; break; } }
    if (!t) { let bd = 1e9; for (const u of G.units) { if (u.team === s.team || !world.targetable(u) || u.type !== 'minion' || !inR(u)) continue; const d = dist(s, u); if (d < bd) { bd = d; t = u; } } }
    if (!t) { let bd = 1e9; for (const u of G.units) { if (u.team === s.team || !world.targetable(u) || u.type !== 'hero' || !inR(u)) continue; const d = dist(s, u); if (d < bd) { bd = d; t = u; } } }
    if (t && s.atkCd <= 0) { this.game.combat.attack(s, t); s.act = 0; }
  }
  onDeath(killer) {
    super.onDeath(killer);
    const u = this, C = this.game.combat;
    this.game.hud.banner(`${TEAM_NAME[u.team]} 타워 파괴!`, u.team === RED ? '#7cc4ff' : '#ff8a8a');
    this.game.state.heroes.filter((h) => h.team !== u.team).forEach((h) => C.giveGold(h, 150 + 25 * (u.tier || 1)));
    C.refreshProtection();
    u.obj.visible = false;
  }
}
export class Inhibitor extends Structure {
  update(dt) { if (!this.dead) super.update(dt); }
  onDeath(killer) {
    super.onDeath(killer);
    const u = this, G = this.game.state, C = this.game.combat;
    this.game.hud.banner(`${TEAM_NAME[u.team]} 억제기 파괴!`, u.team === RED ? '#7cc4ff' : '#ff8a8a');
    G.heroes.filter((h) => h.team !== u.team).forEach((h) => C.giveGold(h, 150));
    u.respawnAt = G.t + INHIB_RESPAWN; u.obj.crystal.visible = false; u.obj.glowMat.color.setHex(0x555555); if (G.player && G.player.team !== u.team) this.game.hud.banner('억제기 파괴! 슈퍼 미니언이 합류합니다', '#ffe27a');
    C.refreshProtection();
  }
  /* 억제기 부활 (ObjectiveSystem 이 respawnAt 에 호출): 억제기가 살아나도 쌍둥이/넥서스 보호는 다시 걸리지 않는다(fallen 플래그) */
  revive() {
    const ih = this;
    ih.dead = false; ih.hp = ih.maxhp; ih.deadT = 0; ih.obj.visible = true; ih.obj.crystal.visible = true; ih.obj.glowMat.color.setHex(COL[ih.team]);
    burst(ih.x, 2, ih.z, COL[ih.team], 24, 6, 0.9, 1.4); this.game.combat.refreshProtection();
  }
}
export class Nexus extends Structure {
  onDeath(killer) { super.onDeath(killer); this.game.combat.endGame(1 - this.team); this.obj.visible = false; }
}
const KIND = { tower: Tower, inhib: Inhibitor, nexus: Nexus };
export const makeStructure = (game, team, def, li) => new KIND[def.type](game, team, def, li);
