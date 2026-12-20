import * as THREE from 'three';
import { SND } from '../util/audio.js';
import { burst, decal, floater } from '../render/Fx.js';
import { Inventory, invSum } from '../items/Inventory.js';
import { HERO_DEFS } from '../heroes/registry.js';
import { Unit, boundsClamp } from './Unit.js';
import { BLUE, COL, MAX_LV, R_LEVELS, TEAM_NAME, baseX, teamDir, xpNeed } from '../util/constants.js';
import { scene } from '../render/Renderer.js';
import { angDiff, clamp, dist } from '../util/math.js';
import { botBuy } from '../ai/BotActions.js';
import { BotController } from '../ai/BotController.js';
import { MODELS } from '../render/assets.js';
import { clearStatus, isRooted, msMul } from './StatusEffects.js';
import { cancelRecall, inFountain } from '../heroes/Skills.js';
import { SL_MAX, isSilenced } from '../heroes/harinKit.js';
import { dashPush } from '../heroes/beta.js';
import { lowAlly } from '../heroes/luminaKit.js';
import { ease } from '../render/Poses.js';
import { itemCast, itemTick } from '../items/ItemFx.js';
import { ITEM } from '../items/items.js';
import { clampMap } from '../world/Lane.js';
import { healMul } from '../spells/heal.js';
import { makeSpells } from '../spells/Spell.js';

export { MAX_LV, R_LEVELS, xpNeed };

/* ------------------------------ 영웅 ------------------------------
   Hero = Unit + 영웅 전용 상태: 레벨/스킬 랭크/쿨타임, Inventory(h.inventory, 슬롯 배열은 h.inv), 봇 컨트롤러(h.bot).
   메서드: recalc(스탯), skCd/skMana/skRange/canLearn/learnSkill, canCast/castSkill(스킬), startRecall/cancelRecall(귀환),
   pickAttackTarget/acquireTarget/validLock(평타 대상), update(봇 판단 → 틱), onDeath(사망 처리). */
export class Hero extends Unit {
  constructor(game, team, defKey, isPlayer, idx, n, rig, li = 1, role = null) {
    const def = HERO_DEFS[defKey] || HERO_DEFS.vanguard;
    const spawnZ = n > 1 ? (idx - (n - 1) / 2) * 3 : 0;
    super(game, {
      type: 'hero', team, def, defKey, isPlayer, li, role, level: 1, sp: 1, rank: [0, 0, 0, 0], cdMax: [1, 1, 1, 1], xp: 0, gold: 400, kills: 0, deaths: 0, cs: 0, r: 0.7, h: 2.25,
      x: baseX(team) + teamDir(team) * 7, z: spawnZ, cd: [0, 0, 0, 0], respawn: 0, rig, obj: rig.grp, in: { mx: 0, mz: 0, atk: false, prefer: null },
      recall: null, dash: null, swamps: [], slRegen: 0, goldEarned: 0, aimT: 0, name: def.name, missile: null, pst: { n: 0, t: 0, last: -9 },
    });
    this.inventory = new Inventory(this); this.spells = makeSpells(defKey);   // 소환사 스펠 D/F (Game.newGame 이 고른 스펠로 setSpells)
    this.recalc();
    this.face = team === BLUE ? Math.PI / 2 : -Math.PI / 2;
    // 발밑 링
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 32), new THREE.MeshBasicMaterial({ color: isPlayer ? 0xffffff : COL[team], transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; rig.grp.add(ring);
    if (isPlayer) { const r2 = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.25, 32), new THREE.MeshBasicMaterial({ color: COL[team], transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })); r2.rotation.x = -Math.PI / 2; r2.position.y = 0.05; rig.grp.add(r2); }
    // 귀환/보호막 이펙트
    const aura = new THREE.Mesh(new THREE.SphereGeometry(1.35, 16, 12), new THREE.MeshBasicMaterial({ color: 0x8fe0ff, transparent: true, opacity: 0.0, depthWrite: false }));
    aura.position.y = 1.1; rig.grp.add(aura); this.aura = aura;
    scene.add(rig.grp);
    const G = game.state; G.units.push(this); G.heroes.push(this);
    if (!isPlayer) this.bot = new BotController(this);   // 봇 영웅마다 컨트롤러 하나 (ai/BotController.js)
    if (!isPlayer) botBuy(this);   // 봇은 시작 골드로 시작 아이템을 즉시 구매
  }
  setSpells(keys, role) { this.spells = makeSpells(this.defKey, keys, role); }
  /* 인벤토리 슬롯 배열 (시나리오가 h.inv = [...] 로 대입하기도 한다) */
  get inv() { return this.inventory.items; }
  set inv(a) { this.inventory.items = a; }

  /* ---- 스킬 수치 ---- */
  skS(i) { return this.def.sk[i]; }
  /** 쿨감(cdr=가속 수치): 쿨타임*100/(100+cdr), 상한 없음. 쿨타임 시작 시 적용 */
  skCd(i) { return this.def.sk[i].cdAt(this.rank[i]) * 100 / (100 + (this.cdr || 0)); }
  skMana(i) { return this.def.sk[i].manaAt(this.rank[i]); }
  skRange(i) { return this.def.sk[i].rangeAt(this.rank[i]); }
  canLearn(i) {
    if (this.dead || this.sp <= 0 || this.rank[i] >= this.skS(i).max) return false;
    if (i === 3) return this.level >= R_LEVELS[this.rank[3]];
    return this.rank[i] + 1 <= Math.ceil(this.level / 2);
  }
  learnSkill(i) {
    if (!this.canLearn(i)) return false;
    this.rank[i]++; this.sp--; if (this === this.game.state.player) { SND.buy(); }
    burst(this.x, 1.6, this.z, 0xffe27a, 8, 3, 0.5); return true;
  }
  /** 레벨을 n(1..MAX_LV)으로 맞추고 스킬 포인트를 전부 배운다 (R 먼저, 나머지는 def.lw 가중치 순). 체력/마나/쿨타임 초기화 — 아레나/테스트용 */
  setLevel(n) {
    this.level = clamp(Math.round(n), 1, MAX_LV); this.sp = this.level; this.rank = [0, 0, 0, 0]; this.xp = 0;
    for (let g = 0; g < 60 && this.sp > 0; g++) {
      let k = -1, bs = 1e9;
      if (this.canLearn(3)) k = 3; else this.def.lw.forEach((w, i) => { if (w > 0 && this.canLearn(i) && this.rank[i] / w < bs) { bs = this.rank[i] / w; k = i; } });
      if (k < 0) break; this.rank[k]++; this.sp--;
    }
    this.recalc(); this.hp = this.maxhp; this.mp = this.maxmp; this.cd = [0, 0, 0, 0];
  }
  recalc() {
    const h = this;
    const L = h.level - 1, S = invSum(h.inv), om = h.maxhp || 0, omp = h.maxmp || 0, B = h.def.base;
    h.maxhp = Math.round(B.hp + B.hpg * L + S.hp);
    h.maxmp = Math.round(B.mp + B.mpg * L + S.mp);
    h.ad = B.ad + B.adg * L + S.ad;
    h.ap = (B.ap + B.apg * L + S.ap) * (1 + S.apMul);
    h.armor = B.armor + B.armorg * L + S.armor;
    h.mr = B.mr + B.mrg * L + S.mr;   // 마법저항력 (아이템 stats.mr 합산)
    h.baseMs = B.ms / 100 + S.ms / 100;
    h.asBase = B.as * (1 + B.asg * L); h.asItem = S.as;
    h.as = Math.min(2.5, h.asBase * (1 + h.asItem));
    h.hpRegen = B.hr + 0.3 * L + S.hpRegen; h.mpRegen = 2.2 + 0.45 * L + S.mpRegen;
    h.range = B.range;
    // ITEM-HOOK: 고유 효과 값 (damage / msMul / applySlow / gainShield에서 읽음)
    h.ls = S.lifesteal; h.omni = S.omni; h.armorPen = Math.min(0.6, S.armorPen); h.magicPen = Math.min(0.6, S.magicPen); h.onHit = S.onHit; h.onHitSlow = S.onHitSlow; h.thorns = S.thorns;
    h.cdr = S.cdr;
    h.fx = {}; h.fxN = 0; for (const id of h.inv) if (ITEM[id] && ITEM[id].tier === 'legend') { h.fx[id] = 1; h.fxN++; }   // ITEM-HOOK: 최상위 아이템 고유 효과 플래그
    h.fxAs = 0; h.armorB = h.armor; h.mrB = h.mr; h.apB = h.ap; h.lsDbl = !!h.fx.l_blood;
    h.jgDmg = S.jgDmg; h.jgBoss = S.jgBoss; h.jgHeal = S.jgHeal; h.jgMana = S.jgMana; h.jgGold = S.jgGold;   // 정글 아이템 (items/JungleFx.js)
    h.oocMs = S.oocMs; h.hsp = S.hsp; h.slowRes = Math.min(0.6, S.slowRes); h.lowShield = S.lowShield;
    if (om) h.hp = Math.max(1, Math.min(h.maxhp, h.hp + h.maxhp - om)); else h.hp = h.maxhp;
    if (omp) h.mp = Math.max(0, Math.min(h.maxmp, h.mp + h.maxmp - omp)); else h.mp = h.maxmp;
  }

  /* ---- 스킬 발동 ---- */
  canCast(i) {
    const h = this, S = this.skS(i);
    return !h.dead && h.rank[i] > 0 && h.cd[i] <= 0 && h.mp >= h.skMana(i) && !h.dash && !h.cast && h.stunT <= 0 && !isSilenced(h) && !(S.mv && (isRooted(h) || h.att || h.sl >= SL_MAX));
  }
  aimDir(S, dx, dz) {
    const h = this, world = this.game.world;
    if (dx === null || dx === undefined) {
      const rng = S.auto || (S.range || 10) + 1, t = world.nearestFoe(h, rng, (u) => u.type === 'hero') || world.nearestFoe(h, rng, (u) => !u.structure) || (S.aim === 'line' && S.range > 10 ? world.nearestFoe(h, rng) : null);
      if (t) { dx = t.x - h.x; dz = t.z - h.z; } else { dx = Math.sin(h.face); dz = Math.cos(h.face); }
    }
    const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l];
  }
  aimPoint(S, dx, dz, power) {
    const h = this, world = this.game.world;
    let tx, tz; const rng = S.range;
    if (dx === null || dx === undefined) {
      const t = S.ally ? lowAlly(h, rng) : world.nearestFoe(h, rng + 1.5, (u) => u.type === 'hero') || world.nearestFoe(h, rng, (u) => u.type === 'minion');
      if (t) { tx = t.x + (t.vx || 0) * 0.5; tz = t.z + (t.vz || 0) * 0.5; } else { tx = h.x + Math.sin(h.face) * rng * 0.7; tz = h.z + Math.cos(h.face) * rng * 0.7; }
    } else { const l = Math.hypot(dx, dz) || 1, dd = rng * clamp(power == null ? 0.7 : power, 0.15, 1); tx = h.x + dx / l * dd; tz = h.z + dz / l * dd; }
    const dd = Math.hypot(tx - h.x, tz - h.z); if (dd > rng) { tx = h.x + (tx - h.x) / dd * rng; tz = h.z + (tz - h.z) / dd * rng; }
    const p = clampMap({ x: tx, z: tz }, 1); return [p.x, p.z];
  }
  /** fire=false: 시전 시작(조건/마나/쿨타임 → h.cast 예약), fire=true: 시전 완료 시점에 실제 효과(def 의 fire) 발동 */
  castSkill(i, dx, dz, power, fire) {
    const h = this, S = this.skS(i), world = this.game.world;
    if (!fire) {
      if (S.recast && h.rank[i] > 0 && !h.dead && h.stunT <= 0 && !isSilenced(h) && S.recast(h)) return true;
      if (this.canCast(i)) {
        h.cd[i] = h.cdMax[i] = this.skCd(i); h.mp -= this.skMana(i); h.aw = null; h.rec = null; this.cancelRecall();
        let fx = null, fz = null;
        if (S.aim === 'line' || S.aim === 'ground') { const rng = S.auto || (S.range || 10) + 1; if (dx !== null && dx !== undefined) { fx = dx; fz = dz; } else { const t = world.nearestFoe(h, rng, (u) => u.type === 'hero') || world.nearestFoe(h, rng, (u) => !u.structure); if (t) { fx = t.x - h.x; fz = t.z - h.z; } } }
        else if (S.aim === 'dash') { if (dx !== null && dx !== undefined) { fx = dx; fz = dz; } else if (Math.abs(h.in.mx) + Math.abs(h.in.mz) > 0.2) { fx = h.in.mx; fz = h.in.mz; } }
        if (fx !== null) h.faceTo(fx, fz);
        h.cast = { i, dx, dz, power, t: 0, dur: S.cast, fx, fz };
        return true;
      }
      if (h === this.game.state.player && h.rank[i] === 0 && !h.dead) this.game.hud.banner(this.canLearn(i) ? '＋ 버튼으로 스킬을 배우세요' : '아직 배울 수 없는 스킬이에요', '#ffd0a0');
      return false;
    }
    const c = { r: h.rank[i], power, dx: 0, dz: 0, tx: h.x, tz: h.z, dist: 0 };
    if (S.aim === 'ground') { [c.tx, c.tz] = this.aimPoint(S, dx, dz, power); const l = Math.hypot(c.tx - h.x, c.tz - h.z) || 1; c.dx = (c.tx - h.x) / l; c.dz = (c.tz - h.z) / l; }
    else if (S.aim === 'line') { [c.dx, c.dz] = this.aimDir(S, dx, dz); }
    else if (S.aim === 'dash') {
      if (dx === null || dx === undefined) { dx = h.in.mx; dz = h.in.mz; if (Math.hypot(dx, dz) < 0.2) { dx = Math.sin(h.face); dz = Math.cos(h.face); } }
      const l = Math.hypot(dx, dz) || 1; c.dx = dx / l; c.dz = dz / l; c.dist = S.range * (power == null ? 1 : clamp(0.35 + power * 0.65, 0.35, 1));
    }
    if (S.aim !== 'self') { h.face = h.faceT = Math.atan2(c.dx, c.dz); }
    h.act = 1; if (h.fxN) itemCast(h, i); S.fire(h, c);
    this.cancelRecall();
    return true;
  }
  /* ---- 귀환 ---- */
  startRecall() {
    if (this.dead || this.recall || inFountain(this, this.team)) return;
    this.recall = { t: 0 }; SND.recall();
  }
  cancelRecall() { if (this.recall) { this.recall = null; } }

  /* ---- 평타 대상 ---- */
  pickAttackTarget() {
    const h = this, I = h.in, units = this.game.state.units, world = this.game.world;
    const inR = (u) => dist(h, u) - u.r * 0.6 <= h.range;
    if (I.prefer && world.targetable(I.prefer) && inR(I.prefer)) return I.prefer;
    if (h.isPlayer) {                                // 사람: 탭으로 고정한 대상 > 영웅 > 막타 가능한 미니언 > 가까운/약한 대상
      const lk = this.validLock(); if (lk && inR(lk)) return lk;
      let b = null, bs2 = 1e9;
      for (const u of units) { if (u.team === h.team || !world.targetable(u) || u.type !== 'hero' || !inR(u)) continue; if (u.hp < bs2) { bs2 = u.hp; b = u; } }
      if (b) return b;
      const hit = h.ad * (h.adMul || 1); bs2 = 1e9;
      for (const u of units) { if (u.team === h.team || !world.targetable(u) || u.type !== 'minion' || !inR(u) || u.hp > hit * 100 / (100 + (u.armor || 0))) continue; const d = dist(h, u); if (d < bs2) { bs2 = d; b = u; } }
      if (b) return b;
    }
    let best = null, bs = 1e9;
    for (const u of units) { if (u.team === h.team || !world.targetable(u) || u.type !== 'hero' || !inR(u)) continue; if (u.hp < bs) { bs = u.hp; best = u; } }
    if (best) return best;
    bs = 1e9;
    for (const u of units) { if (u.team === h.team || !world.targetable(u) || u.type !== 'minion' || !inR(u)) continue; const s = u.hp + dist(h, u) * 10; if (s < bs) { bs = s; best = u; } }
    if (best) return best;
    bs = 1e9;
    for (const u of units) { if (u.team === h.team || !world.targetable(u) || u.type !== 'monster' || !inR(u)) continue; const d = dist(h, u); if (d < bs) { bs = d; best = u; } }   // 정글 몬스터 (예전엔 빠져 평타가 안 맞았다)
    if (best) return best;
    bs = 1e9;
    for (const u of units) { if (u.team === h.team || !world.targetable(u) || !u.structure || !inR(u)) continue; const d = dist(h, u); if (d < bs) { bs = d; best = u; } }
    return best;
  }
  /* 사람 플레이어 평타 대상 고정(탭) / 자동 추적 */
  validLock() {
    const h = this, t = h.lock; if (!t) return null;
    if (!this.game.world.targetable(t) || dist(h, t) - t.r * 0.6 > h.range + 6) { h.lock = null; return null; }
    return t;
  }
  /* 사거리 밖: 고정 대상 > 시야 방향 가중 가장 가까운 적 (사거리+5 이내) */
  acquireTarget() {
    const h = this, world = this.game.world;
    const lk = this.validLock(); if (lk) return lk;
    const I = h.in, m = Math.hypot(I.mx, I.mz), fa = m > 0.08 ? Math.atan2(I.mx, I.mz) : h.face;
    let best = null, bs = 1e9;
    for (const u of this.game.state.units) {
      if (u.team === h.team || !world.targetable(u)) continue;
      const d = dist(h, u) - u.r * 0.6; if (d > h.range + 5) continue;
      const a = Math.abs(angDiff(fa, Math.atan2(u.x - h.x, u.z - h.z)));
      const sc = Math.max(d, 0.5) * (1 + 0.8 * a / Math.PI) * (u.type === 'hero' ? 0.85 : 1);
      if (sc < bs) { bs = sc; best = u; }
    }
    return best;
  }

  /* ---- 틱 ---- */
  /* 봇 판단(영웅별 BotController)을 갱신 직전에 호출한다: 순서 보존(별도 시스템으로 분리하면 결과가 달라진다) */
  update(dt) {
    const P = this.game.perf;
    if (!this.bot) { this.tick(dt); return; }
    if (!P.on) { this.bot.update(dt); this.tick(dt); return; }
    const t0 = performance.now(); this.bot.update(dt); const t1 = performance.now(); this.tick(dt); P.add('unit.bot', t1 - t0); P.add('unit.hero', performance.now() - t1);
  }
  tick(dt) {
    const h = this, G = this.game.state, C = this.game.combat, world = this.game.world;
    h.atkCd -= dt; h.act = Math.max(0, h.act - dt * 3.2);
    if (h.dead) {
      h.deadT += dt; h.respawn -= dt;
      if (h.respawn <= 0) {
        h.dead = false; h.hp = h.maxhp; h.mp = h.maxmp; h.x = baseX(h.team) + teamDir(h.team) * 7; h.z = 0; h.rig.grp.visible = true; h.rig.obj.rotation.x = 0; h.rig.obj.position.y = -MODELS[h.def.model].minY * h.rig.scale; h.dash = null; h.recall = null; clearStatus(h);
        burst(h.x, 1, h.z, COL[h.team], 16, 5, 0.7); h.deadT = 0;
      }
      return;
    }
    for (let i = 0; i < 4; i++) { if (i === 3 && h.link) continue; h.cd[i] = Math.max(0, h.cd[i] - dt); }   // R 연결 중에는 쿨타임 정지
    h.shieldT -= dt; if (h.shieldT <= 0) h.shield = 0;
    for (const s of h.spells) s.tick(dt);   // 스펠 쿨타임 (쿨감 미적용)
    if (h.fxN) itemTick(h, dt);
    h.as = Math.min(2.5, h.asBase * (1 + h.asItem + (h.asbT > 0 ? h.asbAmt : 0) + (h.fxAs || 0)) * (h.chillT > G.t ? 0.9 : 1));
    const PS = h.def.passive; if (PS.tick) PS.tick(h, dt);
    const inF = inFountain(h, h.team);
    if (inF) { h.hp = Math.min(h.maxhp, h.hp + h.maxhp * 0.16 * dt); h.mp = Math.min(h.maxmp, h.mp + h.maxmp * 0.16 * dt); }
    else { h.hp = Math.min(h.maxhp, h.hp + h.hpRegen * healMul(h) * dt); h.mp = Math.min(h.maxmp, h.mp + h.mpRegen * dt); }
    if (h.bfMana > G.t) h.mp = Math.min(h.maxmp, h.mp + (h.mpRegen * 1.5 + 2) * dt);   // 정글 마나 버프
    if (inFountain(h, 1 - h.team, 3.6)) C.damage(null, h, h.maxhp * 0.5 * dt, { pure: true });
    C.giveGold(h, (h.role === 'support' ? 3.2 : 1.6) * dt);   // 서포터는 CS를 양보하므로 기본 수입이 두 배 (역할 규칙, 시간/레벨 보정 아님)
    const I = h.in;
    if (h.isPlayer) h.validLock();
    let moved = 0;
    let mag = Math.min(1, Math.hypot(I.mx, I.mz));
    const rooted = isRooted(h) || !!h.att;   // 점액 포옹 중에는 이동 불가
    let mvx = I.mx, mvz = I.mz;
    if (h.cast && isSilenced(h)) h.cast = null;
    if (h.isPlayer && I.atk) {                       // 공격 유지 중: 약한 조이스틱은 무시, 사거리 밖이면 자동 추적
      if (mag < 0.3) {
        mag = 0; mvx = mvz = 0;
        if (!h.aw && !h.cast && !h.dash && h.stunT <= 0 && !rooted && !h.pickAttackTarget()) {
          const t = h.acquireTarget();
          if (t) { const dx = t.x - h.x, dz = t.z - h.z, l = Math.hypot(dx, dz) || 1; mvx = dx / l; mvz = dz / l; mag = 1; }
        }
      }
    }
    const wantsMove = mag > 0.08;
    if (h.stunT > 0) {                              // 기절/공중: 모든 행동 불가
      h.aw = null; h.cast = null; h.dash = null; h.rec = null; h.vx = h.vz = 0;
    } else if (h.cast) {                            // 시전 중: 이동·평타 불가, 취소 불가
      const c = h.cast; c.t += dt; h.vx = h.vz = 0;
      if (c.fx !== null && c.fx !== undefined) h.faceTo(c.fx, c.fz);
      if (c.t >= c.dur) { const S = h.skS(c.i); h.cast = null; h.castSkill(c.i, c.dx, c.dz, c.power, true); if (!h.dead) h.rec = { type: S.pose, t: 0, dur: S.rec }; }
    } else if (h.dash) {
      const d = h.dash; d.t += dt; const mx = d.dx * d.sp * dt, mz = d.dz * d.sp * dt; h.x += mx; h.z += mz; moved = d.sp; boundsClamp(h);
      if (d.push || d.onHit) dashPush(h, d, mx, mz);
      if (d.t >= d.dur) { h.dash = null; if (d.land) d.land(h); }
    } else {
      // 평타 선딜: 사람 플레이어는 이동하면 취소(발사 안 됨, 쿨타임 소모 없음). 봇은 끝까지 쏜다.
      if (h.aw) {
        const a = h.aw;
        if (!h.bot && wantsMove && !rooted) { h.aw = null; }
        else {
          a.t += dt; const tg = a.tgt;
          if (!world.targetable(tg) || dist(h, tg) - tg.r * 0.6 > h.range + 1.2) h.aw = null;
          else { h.faceTo(tg.x - h.x, tg.z - h.z); if (a.t >= a.dur) { C.attack(h, tg); h.atkCd = Math.max(0.05, 1 / h.as - a.dur); h.rec = { type: 'atk', t: 0, dur: 0.28 }; h.aw = null; } }
        }
      }
      if (wantsMove && !rooted && !(h.aw && h.bot)) {
        h.cancelRecall(); if (h.rec) h.rec.t = Math.max(h.rec.t, h.rec.dur - 0.1);   // 이동으로 후딜 취소
        const sp = h.baseMs * msMul(h) * mag;
        const nx = mvx / Math.hypot(mvx, mvz), nz = mvz / Math.hypot(mvx, mvz);
        h.vx = nx * sp; h.vz = nz * sp; h.x += h.vx * dt; h.z += h.vz * dt; moved = sp; boundsClamp(h);
        h.faceTo(nx, nz);
      } else { h.vx = h.vz = 0; if (wantsMove && rooted && !h.aw) h.faceTo(mvx, mvz); }
      if (!h.aw && I.atk && h.atkCd <= 0 && (h.bot || !wantsMove || rooted)) {
        const t = h.pickAttackTarget();
        if (t) { h.aw = { t: 0, dur: clamp(0.26 * (0.78 / h.as), 0.12, 0.28), tgt: t }; h.rec = null; h.faceTo(t.x - h.x, t.z - h.z); }
      }
    }
    // 모션 상태(시각용)
    h.pose = null;
    if (h.cast) { const p = h.cast.t / h.cast.dur; h.pose = { type: h.skS(h.cast.i).pose, p, e: ease(p * 1.7) }; }
    else if (h.aw) { const p = h.aw.t / h.aw.dur; h.pose = { type: 'atk', p, e: ease(p * 1.7) }; }
    else if (h.rec) { h.rec.t += dt; if (h.rec.t >= h.rec.dur) h.rec = null; else h.pose = { type: h.rec.type, p: 1, e: 1 - ease(h.rec.t / h.rec.dur) }; }
    h.spd += (moved - h.spd) * Math.min(1, dt * 12);
    // 귀환 진행
    if (h.recall) {
      h.recall.t += dt;
      if (h.recall.t >= 4) { burst(h.x, 1, h.z, 0x8fe0ff, 24, 7, 0.8); decal('beam', h.x, h.z, 1, 1.4, 0x8fe0ff, 0.6, 0.6); h.x = baseX(h.team) + teamDir(h.team) * 7; h.z = 0; h.recall = null; burst(h.x, 1, h.z, 0x8fe0ff, 24, 7, 0.8); decal('beam', h.x, h.z, 1, 1.4, 0x8fe0ff, 0.6, 0.6); SND.recall(); }
    }
    h.aura.material.opacity = h.recall ? 0.25 + 0.15 * Math.sin(G.t * 12) : h.shield > 0 ? 0.28 : 0;
    h.aura.material.color.setHex(h.recall ? 0x8fe0ff : 0xbfe9ff);
    h.aura.scale.setScalar(h.recall ? 1.1 + 0.2 * Math.sin(G.t * 6) : 1);
  }
  /* 사망: 리스폰 타이머, 킬 보상(어시스트 포함), 배너 */
  onDeath(killer) {
    const u = this, G = this.game.state, C = this.game.combat, hud = this.game.hud;
    u.deaths++; u.respawn = (8 + u.level * 2.6) * (1 + Math.min(1, Math.max(0, G.t - 600) / 1200));   // 롤식: 시간이 지날수록 죽은 시간이 길어진다 (30분 x2)
    u.cancelRecall(); u.dash = null; u.cast = null; u.aw = null; u.rec = null; u.pose = null; clearStatus(u);
    if (G.arena) { u.respawn = 1e9; SND.kill(u.x); burst(u.x, 1, u.z, 0xffffff, 18, 6, 0.8); this.game.arena.onDeath(u, killer); return; }   // 아레나: 부활 없음, 라운드 종료
    const k2 = u.lastHeroAtk && G.t - u.lastHeroHitT < 6 ? u.lastHeroAtk : (killer && killer.type === 'hero' ? killer : null);
    if (k2) {
      k2.kills++; C.giveGold(k2, 300 + 20 * u.level); C.xpFor(k2.team, u.x, 100 + 30 * u.level, u.z);
      for (const [a, at] of u.assisters || []) if (a !== k2 && a.team === k2.team && G.t - at < 10) { a.assists = (a.assists || 0) + 1; const ag = Math.round((300 + 20 * u.level) * 0.4); C.giveGold(a, ag); floater(a.x, a.h + 0.8, a.z, '어시 +' + ag, '#ffd24a', false); }   // 어시스트: 킬 현상금의 40% (영웅 처치에만; 미니언·몬스터는 막타만)
    }
    else { C.xpFor(1 - u.team, u.x, 60, u.z); }
    if (u.assisters) u.assisters.clear();
    const kn = k2 ? k2.name : (killer ? (killer.type === 'minion' ? '미니언' : killer.type === 'monster' ? '정글 몬스터' : '타워') : '?');
    hud.banner(`${TEAM_NAME[1 - u.team]} ${kn} → ${TEAM_NAME[u.team]} ${u.name}`, k2 && k2.team === BLUE ? '#7cc4ff' : '#ff8a8a');
    SND.kill(u.x); burst(u.x, 1, u.z, 0xffffff, 18, 6, 0.8);
    G.shake = Math.max(G.shake, 0.25);
  }
}

/* 호환 래퍼 (AI / 하린 킷 / UI / 툴이 함수형으로 호출) */
export const skS = (h, i) => h.def.sk[i];
export const skCd = (h, i) => h.skCd(i);
export const skMana = (h, i) => h.skMana(i);
export const skRange = (h, i) => h.skRange(i);
export const canLearn = (h, i) => h.canLearn(i);
export const learnSkill = (h, i) => h.learnSkill(i);
export const recalc = (h) => h.recalc();
export const validLock = (h) => h.validLock();
