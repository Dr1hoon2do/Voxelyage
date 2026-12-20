import * as THREE from 'three';
import { NEUTRAL } from '../util/constants.js';
import { Unit } from './Unit.js';
import { scene } from '../render/Renderer.js';
import { rnd, rand } from '../util/math.js';
import { isRooted, msMul } from './StatusEffects.js';
import { burst, floater } from '../render/Fx.js';
import { itemKill } from '../items/ItemFx.js';
import { jungleKill } from '../items/JungleFx.js';

/* ------------------------------ 정글 몬스터(중립 진영) ------------------------------
   캠프 = 몬스터 묶음. 모두 죽으면 respawn 초 뒤 되살아난다(ObjectiveSystem). 건드려야만(캠프 누구든 피해를 입으면) 캠프 전체가 가해 영웅을 쫓고,
   집(home)에서 LEASH 이상 멀어지면 포기하고 돌아가 체력을 회복한다. */
export const LEASH = 13;
/* 몬스터 종류: hp dmg as range r h ms 처치 보상(gold xp) mdl(메시 종류) s(크기 배율) */
export const MON = {
  slime: { hp: 340, dmg: 15, as: 0.9, range: 1.7, r: 0.8, h: 1.6, ms: 3.0, gold: 12, xp: 20, mdl: 'slime', s: 1 },
  wolf: { hp: 300, dmg: 15, as: 1.0, range: 1.8, r: 0.8, h: 1.7, ms: 4.2, gold: 12, xp: 20, mdl: 'wolf', s: 0.9 },
  wolfBig: { hp: 650, dmg: 28, as: 0.9, range: 2.0, r: 1.1, h: 2.2, ms: 4.0, gold: 28, xp: 45, mdl: 'wolf', s: 1.35 },
  golemSm: { hp: 420, dmg: 16, as: 0.8, range: 1.9, r: 0.9, h: 2.0, ms: 2.6, gold: 15, xp: 25, mdl: 'golem', s: 0.7 },
  golem: { hp: 1300, dmg: 40, as: 0.7, range: 2.3, r: 1.5, h: 3.4, ms: 2.4, gold: 45, xp: 70, mdl: 'golem', s: 1.25 },
  treant: { hp: 4200, dmg: 85, as: 0.7, range: 3.0, r: 2.3, h: 5.2, ms: 2.6, gold: 150, xp: 260, mdl: 'treant', s: 1, boss: true },
};
/* 캠프 종류: members(종류,오프셋) respawn(초) first(첫 등장 시각) buff(처치 시 보상 버프: mana|power|team) ic(미니맵 색) */
export const CAMP = {
  slime: { name: '슬라임 무리', members: [['slime', 0, 0], ['slime', 1.6, 0.9], ['slime', -1.4, 1.2]], respawn: 75, first: 35, buff: null, ic: '#8be36a' },
  wolf: { name: '늑대 무리', members: [['wolfBig', 0, 0], ['wolf', 2.0, 1.0], ['wolf', -1.8, 1.4]], respawn: 80, first: 40, buff: null, ic: '#c9c9d4' },
  mana: { name: '마나 골렘', members: [['golem', 0, 0], ['golemSm', 2.4, 1.2], ['golemSm', -2.2, 1.4]], respawn: 120, first: 50, buff: 'mana', ic: '#58b8ff' },
  power: { name: '화염 골렘', members: [['golem', 0, 0], ['golemSm', 2.4, 1.2], ['golemSm', -2.2, 1.4]], respawn: 120, first: 50, buff: 'power', ic: '#ff7a4a' },
  boss: { name: '고대 나무정령', members: [['treant', 0, 0]], respawn: 240, first: 120, buff: 'team', ic: '#d9a8ff' },
};
export const BUFF_T = 90;
/* 캠프 배치(시뮬레이션 좌표). 정글 4구역(블루/레드쪽 × 탑-미드 사이(z<0)/미드-바텀 사이(z>0))마다 슬라임·늑대·버프 골렘(위쪽 마나, 아래쪽 화염) + 강 한가운데 보스 2마리 */
export const CAMP_LAYOUT = (() => {
  const out = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    out.push({ kind: 'slime', x: sx * 16, z: sz * 28 }, { kind: 'wolf', x: sx * 30, z: sz * 18 }, { kind: sz < 0 ? 'mana' : 'power', x: sx * 13, z: sz * 15 });
  }
  for (const sz of [-1, 1]) out.push({ kind: 'boss', x: 0, z: sz * 34 });
  return out;
})();

/* ---- 메시: 복셀 느낌의 상자 조합 ---- */
const mat = (c, em) => new THREE.MeshLambertMaterial({ color: c, emissive: em || 0x000000 });
function box(g, w, h, d, c, x, y, z, em) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c, em)); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; }
export function makeMonsterMesh(kind, buff) {
  const g = new THREE.Group(), d = MON[kind], k = d.s;
  const body = new THREE.Group(); g.add(body); g.body = body;
  if (d.mdl === 'slime') {
    box(body, 1.3, 0.9, 1.3, 0x6fd45a, 0, 0.45, 0, 0x1b4a12); box(body, 0.9, 0.5, 0.9, 0x9af07c, 0, 1.05, 0, 0x2a6a1c);
    box(body, 0.22, 0.26, 0.1, 0x10200c, -0.28, 0.75, 0.66); box(body, 0.22, 0.26, 0.1, 0x10200c, 0.28, 0.75, 0.66);
  } else if (d.mdl === 'wolf') {
    box(body, 0.9, 0.8, 1.7, 0x8d8d99, 0, 0.95, 0); box(body, 0.7, 0.65, 0.7, 0xa3a3b0, 0, 1.25, 1.0); box(body, 0.3, 0.25, 0.4, 0x55555e, 0, 1.12, 1.5);
    box(body, 0.16, 0.3, 0.16, 0x6d6d78, -0.25, 1.7, 0.95); box(body, 0.16, 0.3, 0.16, 0x6d6d78, 0.25, 1.7, 0.95); box(body, 0.2, 0.2, 0.9, 0x6d6d78, 0, 1.15, -1.1);
    for (const [lx, lz] of [[-0.3, 0.6], [0.3, 0.6], [-0.3, -0.6], [0.3, -0.6]]) box(body, 0.2, 0.6, 0.2, 0x6d6d78, lx, 0.3, lz);
    box(body, 0.14, 0.14, 0.08, 0xffd24a, -0.2, 1.38, 1.36, 0x886600); box(body, 0.14, 0.14, 0.08, 0xffd24a, 0.2, 1.38, 1.36, 0x886600);
  } else if (d.mdl === 'golem') {
    const cc = buff === 'mana' ? 0x58b8ff : buff === 'power' ? 0xff7a4a : 0xc9b05a, ce = buff === 'mana' ? 0x1c4a80 : buff === 'power' ? 0x802a10 : 0x504410;
    box(body, 1.5, 1.2, 1.1, 0x7b7f88, 0, 1.0, 0); box(body, 1.0, 1.0, 0.8, 0x969aa3, 0, 2.05, 0); box(body, 0.55, 0.45, 0.2, cc, 0, 1.25, 0.58, ce);
    box(body, 0.5, 1.3, 0.5, 0x6a6e77, -1.1, 1.3, 0); box(body, 0.5, 1.3, 0.5, 0x6a6e77, 1.1, 1.3, 0); box(body, 0.6, 0.6, 0.7, 0x6a6e77, -0.4, 0.3, 0); box(body, 0.6, 0.6, 0.7, 0x6a6e77, 0.4, 0.3, 0);
    box(body, 0.2, 0.15, 0.1, cc, -0.2, 2.15, 0.42, ce); box(body, 0.2, 0.15, 0.1, cc, 0.2, 2.15, 0.42, ce);
    if (k > 1) { box(body, 0.35, 0.7, 0.35, cc, -0.5, 2.8, -0.1, ce); box(body, 0.35, 0.9, 0.35, cc, 0.4, 2.85, -0.2, ce); }
  } else {   // treant 보스
    box(body, 2.4, 3.2, 2.2, 0x6b4a2b, 0, 1.6, 0); box(body, 1.6, 1.6, 1.6, 0x7e5a36, 0, 3.6, 0.1);
    box(body, 3.6, 1.2, 3.6, 0x2f7a35, 0, 4.9, 0); box(body, 2.6, 1.1, 2.6, 0x3f9a45, 0, 5.8, 0); box(body, 1.4, 0.9, 1.4, 0x56b85c, 0.2, 6.6, 0);
    box(body, 0.9, 2.4, 0.9, 0x5a3c22, -1.8, 2.0, 0.3); box(body, 0.9, 2.4, 0.9, 0x5a3c22, 1.8, 2.0, 0.3);
    box(body, 0.4, 0.3, 0.2, 0xffe27a, -0.4, 3.75, 0.95, 0xaa8800); box(body, 0.4, 0.3, 0.2, 0xffe27a, 0.4, 3.75, 0.95, 0xaa8800);
    box(body, 0.5, 0.5, 0.5, 0xd9a8ff, 0, 7.3, 0, 0x7a3ab0);
  }
  body.scale.setScalar(kind === 'treant' ? 0.72 : k); return g;
}

/* 몬스터 한 마리: 캠프에 속하고(home hx,hz) 캠프 가해자만 쫓는다. 죽은 채로 만들어 두고 ObjectiveSystem 이 revive() 로 살린다 */
export class Monster extends Unit {
  constructor(game, camp, mk, ox, oz) {
    const d = MON[mk], hx = camp.x + ox, hz = camp.z + oz;
    super(game, {
      type: 'monster', kind: mk, team: NEUTRAL, camp, x: hx, z: hz, hx, hz, r: d.r, h: d.h, hp: d.hp, maxhp: d.hp, dmg: d.dmg, as: d.as, range: d.range, ms: d.ms, armor: mk === 'treant' ? 30 : mk.startsWith('golem') ? 20 : 5, mr: 10,
      gold: d.gold, xp: d.xp, boss: !!d.boss, tgt: null, dead: true, deadT: 9, thinkT: rand() * 0.3, face: rnd(0, 6.28),
    });
    this.obj = makeMonsterMesh(mk, CAMP[camp.kind].buff); this.obj.visible = false; this.obj.position.set(hx, 0, hz); scene.add(this.obj); this.spawn(); camp.members.push(this);
  }
  revive() {
    const m = this;
    m.dead = false; m.deadT = 0; m.hp = m.maxhp; m.x = m.hx; m.z = m.hz; m.vx = m.vz = 0; m.tgt = null; m.atkCd = 0; m.lastDmgT = -99; m.lastHeroHitBy = null; m.stunT = 0; m.slows.length = 0; m.rootT = 0;
    m.obj.visible = true; m.obj.scale.setScalar(1); m.obj.position.set(m.hx, 0, m.hz);
  }
  /** 캠프 가해자: 캠프 구성원 중 최근(6초) 영웅에게 맞은 구성원의 가해 영웅 */
  campAttacker() {
    const G = this.game.state, world = this.game.world; let best = null, bt = -1;
    for (const o of this.camp.members) if (!o.dead && o.lastHeroHitBy && o.lastDmgT > G.t - 6 && o.lastDmgT > bt && world.targetable(o.lastHeroHitBy)) { bt = o.lastDmgT; best = o.lastHeroHitBy; }
    return best;
  }
  update(dt) {
    const m = this;
    m.atkCd -= dt; m.act = Math.max(0, m.act - dt * 3.5);
    if (m.stunT > 0) { m.vx = m.vz = 0; m.spd += (0 - m.spd) * Math.min(1, dt * 10); return; }
    const msm = isRooted(m) ? 0 : msMul(m);
    let t = m.campAttacker();
    if (t && Math.hypot(t.x - m.hx, t.z - m.hz) > LEASH + 3) t = null;   // 너무 멀리 끌려가면 포기
    let sp = 0;
    if (t) {
      const dx = t.x - m.x, dz = t.z - m.z, d = Math.hypot(dx, dz) || 1, reach = m.range + t.r * 0.7;
      if (d > reach) { sp = m.ms * msm; m.vx = dx / d * sp; m.vz = dz / d * sp; m.x += m.vx * dt; m.z += m.vz * dt; m.faceTo(dx, dz); }
      else { m.faceTo(dx, dz); m.vx = m.vz = 0; if (m.atkCd <= 0) this.game.combat.attack(m, t); }
    } else {
      const dx = m.hx - m.x, dz = m.hz - m.z, d = Math.hypot(dx, dz);
      if (d > 0.3) { sp = m.ms * 1.3; const k = Math.min(1, sp * dt / d); m.vx = dx / d * sp; m.vz = dz / d * sp; m.x += dx * k; m.z += dz * k; m.faceTo(dx, dz); m.hp = Math.min(m.maxhp, m.hp + m.maxhp * 0.2 * dt); }
      else { m.vx = m.vz = 0; m.hp = Math.min(m.maxhp, m.hp + m.maxhp * 0.1 * dt); }
    }
    m.spd += (sp - m.spd) * Math.min(1, dt * 10);
  }
  /* 사망: 처치 보상, 캠프 전멸 시 리스폰 예약 + 버프 */
  onDeath(killer) {
    const u = this, G = this.game.state, C = this.game.combat, c = u.camp;
    const kh = killer && killer.type === 'hero' ? killer : (u.lastHeroHitBy && G.t - u.lastDmgT < 6 ? u.lastHeroHitBy : null);
    if (G.stats.jg) G.stats.jg[kh ? kh.team : 2] += u.gold;
    if (kh) {
      C.giveGold(kh, u.gold); floater(u.x, u.h + 0.8, u.z, '+' + u.gold, '#ffd24a', false); C.xpFor(kh.team, u.x, u.xp, u.z); if (kh.fxN) itemKill(kh); jungleKill(kh, u);
      if (u.boss) G.heroes.filter((h) => h.team === kh.team).forEach((h) => C.giveGold(h, 100));
    }
    burst(u.x, 1, u.z, 0x9be06a, 8, 3, 0.5);
    if (c.members.every((m) => m.dead)) {
      c.alive = false; c.respawnAt = G.t + c.respawn;
      if (kh && c.buff) {
        const who = c.buff === 'team' ? G.heroes.filter((h) => h.team === kh.team) : [kh];
        for (const h of who) { if (c.buff !== 'power') h.bfMana = G.t + BUFF_T; if (c.buff !== 'mana') h.bfPow = G.t + BUFF_T; }
        if (G.player && who.includes(G.player)) this.game.hud.banner(c.buff === 'mana' ? '마나 버프 획득! (마나 재생 ↑)' : c.buff === 'power' ? '화염 버프 획득! (피해 +10%)' : '나무정령 처치! 팀 버프 + 골드', '#ffe27a');
      }
    }
  }
}
/* 캠프 하나 생성 (몬스터는 죽은 상태로 만들고 첫 등장 시각에 ObjectiveSystem 이 살린다) */
export function makeCamp(game, def, idx) {
  const cd = CAMP[def.kind], camp = { id: idx, kind: def.kind, name: cd.name, x: def.x, z: def.z, side: Math.sign(def.x) || 0, lane: Math.sign(def.z), members: [], respawnAt: cd.first, respawn: cd.respawn, buff: cd.buff, ic: cd.ic, alive: false };
  for (const [mk, ox, oz] of cd.members) new Monster(game, camp, mk, ox, oz);
  return camp;
}
/* 시각: 위아래 출렁임 + 공격 시 앞으로 쏠림 + 사망 시 가라앉기 */
export function animMonster(u, dt, t) {
  const o = u.obj, tf = u.faceT !== undefined ? u.faceT : u.face;
  let dd = (tf - u.face) % (Math.PI * 2); if (dd > Math.PI) dd -= Math.PI * 2; if (dd < -Math.PI) dd += Math.PI * 2;
  u.face += dd * Math.min(1, dt * 12);
  if (u.dead) { const k = Math.min(1, u.deadT / 0.9); o.position.set(u.x, -k * 1.2, u.z); o.scale.setScalar(Math.max(0.01, 1 - k)); if (u.deadT > 0.9) o.visible = false; o.rotation.y = u.face; return; }
  const w = Math.sin(t * (u.spd > 0.4 ? 11 : 2.2) + u.id) * (u.spd > 0.4 ? 0.14 : 0.04), lunge = u.act * 0.5;
  o.position.set(u.x + Math.sin(u.face) * lunge, Math.abs(w), u.z + Math.cos(u.face) * lunge); o.rotation.y = u.face;
  o.scale.set(1, 1 + (u.kind === 'slime' ? w * 1.5 : w * 0.3), 1);
}
