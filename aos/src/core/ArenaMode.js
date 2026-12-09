import * as THREE from 'three';
import { G } from './state.js';
import { scene } from '../render/Renderer.js';
import { BLUE, COL, MAX_LV, RED, TEAM_NAME } from '../util/constants.js';
import { clamp } from '../util/math.js';
import { $ } from '../util/dom.js';
import { fmtT } from '../combat/Combat.js';
import { SND } from '../util/audio.js';

export const ARENA_R = 24, ARENA_SPAWN = 12.5, SUDDEN_T = 60;   // 경기장 반경 / 양쪽 출발 x (두 영웅 사이 25)
/** 아레나 기본 설정: 만렙 양쪽, 상대는 봇(보통). bot: false(사람) | 'd0'|'d1'|'d2'(봇 난이도) | 'dummy'(제자리 허수아비) */
export const arenaDefault = () => ({ blue: { def: 'vanguard', level: MAX_LV, items: [], bot: false }, red: { def: 'beta', level: MAX_LV, items: [], bot: 'd1', invuln: false } });

/* ------------------------------ 아레나(테스트 전투) ------------------------------
   라인/타워/정글/미니언이 없는 빈 원형 바닥에서 두 영웅이 1:1로 싸우는 모드. cfg = { mode:'arena', blue:{def,level,items,bot}, red:{...}, seed? }.
   Game.newGame 이 cfg 를 normalize 해서 일반 경로를 재사용한다 (구조물/캠프 생성만 건너뜀). G.arena = { R, dealt, taken, result } 가 켜져 있는 동안
   WaveSystem/TeamIntel/Strategist/botBuy/Hero.onDeath/clampMap 이 아레나용으로 동작한다. 한쪽이 죽으면 라운드 종료(부활 없음).
   프레임 시스템으로도 등록되어 아레나 HUD 패널을 갱신한다. */
export class ArenaMode {
  constructor(game) { this.game = game; this.on = false; this.grp = null; this.saved = null; this.busy = false; }
  /** 아레나 cfg → newGame 이 쓰는 일반 cfg (영웅 배열 + 각 영웅의 arena 옵션) */
  normalize(cfg) {
    const side = (o, team) => {
      const bot = o.bot || (team === BLUE ? false : 'dummy');
      return { def: o.def, player: bot === false, arena: { level: clamp(o.level ?? MAX_LV, 1, MAX_LV), items: (o.items || []).slice(), bot, invuln: !!o.invuln } };
    };
    const b = side(cfg.blue, BLUE), r = side(cfg.red, RED), d = [r, b].map((x) => /^d[0-2]$/.test(x.arena.bot) ? +x.arena.bot[1] : null).find((x) => x !== null);
    return { mode: 'arena', blue: [b], red: [r], diff: d ?? cfg.diff ?? G.diff, seed: cfg.seed };
  }
  /* ---- 장면 ---- */
  build() {
    if (this.grp) return;
    const g = this.grp = new THREE.Group(), R = ARENA_R;
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.fillStyle = '#26324d'; x.fillRect(0, 0, 128, 128); x.strokeStyle = '#34446a'; x.lineWidth = 3; x.strokeRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(R * 2 / 4, R * 2 / 4); tex.colorSpace = THREE.SRGBColorSpace;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 3, 72), new THREE.MeshLambertMaterial({ map: tex })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; g.add(floor);
    const mk = (geo, color, op, px, pz, y = 0.04) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(px, y, pz); g.add(m); return m; };
    mk(new THREE.RingGeometry(R - 2.3, R - 2.0, 96), 0x8fc4ff, 0.55, 0, 0);   // 경계 표시 (영웅은 R-2.5 안쪽에 머문다)
    mk(new THREE.RingGeometry(R - 2.0, R + 3, 96), 0x0e1526, 0.45, 0, 0, 0.03);   // 경계 바깥을 살짝 어둡게
    for (const t of [BLUE, RED]) { const sx = (t === BLUE ? -1 : 1) * ARENA_SPAWN; mk(new THREE.RingGeometry(1.5, 1.8, 40), COL[t], 0.6, sx, 0); mk(new THREE.CircleGeometry(1.5, 40), COL[t], 0.14, sx, 0); }
    scene.add(g);
  }
  enter() {
    const first = !this.on; this.on = true;
    G.arena = { R: ARENA_R, dealt: 0, taken: 0, result: null };
    if (!first) return;
    const w = this.game.worldGrp; if (w) w.visible = false;
    this.build(); this.grp.visible = true;
    this.saved = { bg: scene.background.clone(), fog: scene.fog.color.clone(), obs: G.obstacles };
    scene.background.setHex(0x0e1526); scene.fog.color.setHex(0x0e1526); G.obstacles = [];
    $('hud').classList.add('arena'); $('pause').classList.add('arena');
  }
  /** 일반 게임/메뉴로 돌아갈 때 월드·색·HUD 를 원래대로 (아레나가 아니면 거의 아무것도 안 한다) */
  leave() {
    G.arena = null; $('aend').classList.remove('show');
    if (!this.on) return; this.on = false;
    const w = this.game.worldGrp; if (w) w.visible = true;
    if (this.grp) this.grp.visible = false;
    scene.background.copy(this.saved.bg); scene.fog.color.copy(this.saved.fog); G.obstacles = this.saved.obs;
    $('hud').classList.remove('arena'); $('pause').classList.remove('arena');
  }
  /* ---- 영웅 준비 (Game.newGame 이 영웅 생성 직후 호출) ---- */
  setupHero(h, ao, team) {
    h.setLevel(ao.level);
    h.gold = 1e9; for (const id of ao.items) h.inventory.give(id);   // 골드 없이 (구매와 같은 슬롯/재료 규칙)
    h.gold = 0; h.recalc(); h.hp = h.maxhp; h.mp = h.maxmp;
    h.x = (team === BLUE ? -1 : 1) * ARENA_SPAWN; h.z = 0; h.face = h.faceT = team === BLUE ? Math.PI / 2 : -Math.PI / 2;
    h.arenaOpt = ao; h.invuln = !!ao.invuln;
    if (ao.bot === 'dummy') { h.bot = null; h.dummy = true; h.anchor = { x: h.x, z: h.z }; h.name += ' (허수아비)'; }
  }
  /* ---- 전투 훅 ---- */
  onDamage(src, tgt, d) {
    const A = G.arena;
    if (src && src.type === 'hero') { if (src.team === BLUE && tgt.team === RED) A.dealt += d; else if (src.team === RED && tgt.team === BLUE) A.taken += d; }
    if (tgt.invuln) tgt.hp = Math.min(tgt.maxhp, tgt.hp + d);   // 무적 허수아비: 맞은 만큼 즉시 회복
  }
  onDeath(u, killer) {
    const A = G.arena; if (A.result) return;   // 동시 사망은 먼저 처리된 쪽이 진다
    const k = killer && killer.type === 'hero' ? killer : u.lastHeroAtk; if (k) k.kills++;
    const t = Math.max(0.1, G.t), winner = 1 - u.team;
    A.result = { winner, t, dealt: A.dealt, taken: A.taken, dps: A.dealt / Math.max(1, t) };
    G.over = true; G.winner = winner;
    this.game.hud.banner(`${TEAM_NAME[winner]} 승리`, winner === BLUE ? '#7cc4ff' : '#ff8a8a');
    setTimeout(() => { if (G.arena === A && A.result) this.showResult(A.result); }, 1300);
  }
  showResult(r) {
    const mine = G.player ? G.player.team : BLUE, win = r.winner === mine;
    $('aendt').textContent = G.player ? (win ? '승리!' : '패배…') : `${TEAM_NAME[r.winner]} 승리`; $('aendt').style.color = win || !G.player ? '#ffe27a' : '#ff8a8a';
    $('aendsub').textContent = `${TEAM_NAME[1 - r.winner]} 영웅이 쓰러졌습니다.`;
    $('aendstats').innerHTML = `<div><b>${fmtT(r.t)}</b>전투 시간</div><div><b>${Math.round(r.dealt)}</b>입힌 피해</div><div><b>${Math.round(r.taken)}</b>받은 피해</div><div><b>${Math.round(r.dps)}</b>초당 피해(DPS)</div>`;
    $('aend').classList.add('show'); if (G.player) { if (win) SND.win(); else SND.lose(); }
  }
  /** 같은 설정(같은 시드)으로 즉시 다시 시작: 위치/체력/쿨타임/상태/아이템이 전부 처음과 같다 */
  async reset() {
    if (this.busy || !G.arena) return; this.busy = true;
    try { $('aend').classList.remove('show'); $('pause').classList.remove('show'); await this.game.newGame(G.lastCfg); } finally { this.busy = false; }
  }
  /** 시뮬레이션 틱(= sim 시스템 어댑터): 봇 대 봇 전투만 60초 뒤 서든 데스 — 회복/흡혈로 승부가 안 나는 거울전을 끝낸다 (사람/허수아비가 있으면 없음) */
  tick(dt) {
    const A = G.arena; if (!A || A.result || G.t < SUDDEN_T || !G.heroes.every((h) => h.bot)) return;
    if (!A.sudden) { A.sudden = true; this.game.hud.banner('서든 데스: 체력이 점점 줄어듭니다', '#ff8a8a'); }
    const k = (0.006 + 0.001 * (G.t - SUDDEN_T)) * dt;
    for (const h of G.heroes) if (!h.dead) this.game.combat.damage(null, h, h.maxhp * k, { pure: true, quiet: true });
  }
  /* ---- 프레임: HUD 패널 ---- */
  update() {
    const A = G.arena; if (!A) return;
    const r = A.result, t = r ? r.t : G.t, dealt = r ? r.dealt : A.dealt, taken = r ? r.taken : A.taken;
    let kb = 0, kr = 0; for (const h of G.heroes) { if (h.team === BLUE) kb += h.kills; else kr += h.kills; }
    const a = `⏱ ${fmtT(t)} · 처치 ${kb} : ${kr}`, b = `입힘 ${Math.round(dealt)} · 받음 ${Math.round(taken)} · DPS ${Math.round(dealt / Math.max(1, t))}`;
    if (a !== this.ka) { this.ka = a; $('ar1').textContent = a; } if (b !== this.kb) { this.kb = b; $('ar2').textContent = b; }
  }
}
