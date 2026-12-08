import * as THREE from 'three';
import { rk } from '../heroes/common.js';
import { G } from '../core/state.js';
import { SND } from '../util/audio.js';
import { burst, decal } from '../render/Fx.js';
import { invSum } from '../items/Inventory.js';
import { HERO_DEFS } from '../heroes/registry.js';
import { boundsClamp, mkUnit } from './Unit.js';
import { BLUE, COL, baseX, teamDir } from '../util/constants.js';
import { scene } from '../render/Renderer.js';
import { angDiff, clamp, dist, rnd } from '../util/math.js';
import { botBuy } from '../ai/BotActions.js';
import { targetable } from '../world/Queries.js';
import { MODELS } from '../render/assets.js';
import { clearStatus, isRooted, msMul } from './StatusEffects.js';
import { cancelRecall, castSkill, inFountain } from '../heroes/Skills.js';
import { damage, faceTo, giveGold } from '../combat/Combat.js';
import { isSilenced } from '../heroes/harinKit.js';
import { dashPush } from '../heroes/beta.js';
import { doAttack } from '../combat/Attack.js';
import { ease } from '../render/Poses.js';
import { itemTick } from '../items/ItemFx.js';
import { ITEM } from '../items/items.js';

export const xpNeed = (lv) => 110 + 70 * lv;
export const MAX_LV = 12;
export const R_LEVELS = [4, 8, 12];
export const skS = (h, i) => h.def.sk[i];
export const skCd = (h, i) => rk(skS(h, i).cd, h.rank[i]) * 100 / (100 + (h.cdr || 0));   // 쿨감(cdr=가속 수치): 쿨타임*100/(100+cdr), 상한 없음. 쿨타임 시작 시 적용
export const skMana = (h, i) => rk(skS(h, i).mana, h.rank[i]);
export const skRange = (h, i) => { const r = skS(h, i).range; return Array.isArray(r) ? rk(r, h.rank[i]) : (r || 10); };
export function canLearn(h, i) {
  if (h.dead || h.sp <= 0 || h.rank[i] >= skS(h, i).max) return false;
  if (i === 3) return h.level >= R_LEVELS[h.rank[3]];
  return h.rank[i] + 1 <= Math.ceil(h.level / 2);
}
export function learnSkill(h, i) {
  if (!canLearn(h, i)) return false;
  h.rank[i]++; h.sp--; if (h === G.player) { SND.buy(); }
  burst(h.x, 1.6, h.z, 0xffe27a, 8, 3, 0.5); return true;
}
export function recalc(h) {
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
  h.hpRegen = B.hr + 0.3 * L + S.hpRegen; h.mpRegen = 2.2 + 0.25 * L + S.mpRegen;
  h.range = B.range;
  // ITEM-HOOK: 고유 효과 값 (damage / msMul / applySlow / gainShield에서 읽음)
  h.ls = S.lifesteal; h.omni = S.omni; h.armorPen = Math.min(0.6, S.armorPen); h.magicPen = Math.min(0.6, S.magicPen); h.onHit = S.onHit; h.onHitSlow = S.onHitSlow; h.thorns = S.thorns;
  h.cdr = S.cdr;
  h.fx = {}; h.fxN = 0; for (const id of h.inv) if (ITEM[id] && ITEM[id].tier === 'legend') { h.fx[id] = 1; h.fxN++; }   // ITEM-HOOK: 최상위 아이템 고유 효과 플래그
  h.fxAs = 0; h.armorB = h.armor; h.mrB = h.mr; h.apB = h.ap; h.lsDbl = !!h.fx.l_blood;
  h.oocMs = S.oocMs; h.hsp = S.hsp; h.slowRes = Math.min(0.6, S.slowRes); h.lowShield = S.lowShield;
  if (om) h.hp = Math.max(1, Math.min(h.maxhp, h.hp + h.maxhp - om)); else h.hp = h.maxhp;
  if (omp) h.mp = Math.max(0, Math.min(h.maxmp, h.mp + h.maxmp - omp)); else h.mp = h.maxmp;
}
export function makeHero(team, defKey, isPlayer, idx, n, rig) {
  const def = HERO_DEFS[defKey] || HERO_DEFS.vanguard;
  const spawnZ = n > 1 ? (idx - (n - 1) / 2) * 3 : 0;
  const h = mkUnit({
    type: 'hero', team, def, defKey, isPlayer, level: 1, sp: 1, rank: [0, 0, 0, 0], cdMax: [1, 1, 1, 1], xp: 0, gold: 400, kills: 0, deaths: 0, cs: 0, inv: [], r: 0.7, h: 2.25,
    x: baseX(team) + teamDir(team) * 7, z: spawnZ, cd: [0, 0, 0, 0], respawn: 0, rig, obj: rig.grp, in: { mx: 0, mz: 0, atk: false, prefer: null },
    recall: null, dash: null, swamps: [], slRegen: 0, goldEarned: 0, aimT: 0, name: def.name, missile: null, pst: { n: 0, t: 0, last: -9 },
  });
  recalc(h);
  h.face = team === BLUE ? Math.PI / 2 : -Math.PI / 2;
  // 발밑 링
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 32), new THREE.MeshBasicMaterial({ color: isPlayer ? 0xffffff : COL[team], transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; rig.grp.add(ring);
  if (isPlayer) { const r2 = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.25, 32), new THREE.MeshBasicMaterial({ color: COL[team], transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })); r2.rotation.x = -Math.PI / 2; r2.position.y = 0.05; rig.grp.add(r2); }
  // 귀환/보호막 이펙트
  const aura = new THREE.Mesh(new THREE.SphereGeometry(1.35, 16, 12), new THREE.MeshBasicMaterial({ color: 0x8fe0ff, transparent: true, opacity: 0.0, depthWrite: false }));
  aura.position.y = 1.1; rig.grp.add(aura); h.aura = aura;
  scene.add(rig.grp);
  G.units.push(h); G.heroes.push(h);
  if (!isPlayer) h.bot = { state: 'lane', t: 0, think: 0, dodgeT: 0, dodgeDir: [0, 0], buyIdx: 0, queue: [], adaptN: 0, lastRecall: -99, skillT: 0, lane: rnd(-1.5, 1.5) };
  if (!isPlayer) botBuy(h);   // 봇은 시작 골드로 시작 아이템을 즉시 구매
  return h;
}

export function pickAttackTarget(h) {
  const I = h.in;
  const inR = (u) => dist(h, u) - u.r * 0.6 <= h.range;
  if (I.prefer && targetable(I.prefer) && inR(I.prefer)) return I.prefer;
  if (h.isPlayer) {                                // 사람: 탭으로 고정한 대상 > 영웅 > 막타 가능한 미니언 > 가까운/약한 대상
    const lk = validLock(h); if (lk && inR(lk)) return lk;
    let b = null, bs2 = 1e9;
    for (const u of G.units) { if (u.team === h.team || !targetable(u) || u.type !== 'hero' || !inR(u)) continue; if (u.hp < bs2) { bs2 = u.hp; b = u; } }
    if (b) return b;
    const hit = h.ad * (h.adMul || 1); bs2 = 1e9;
    for (const u of G.units) { if (u.team === h.team || !targetable(u) || u.type !== 'minion' || !inR(u) || u.hp > hit * 100 / (100 + (u.armor || 0))) continue; const d = dist(h, u); if (d < bs2) { bs2 = d; b = u; } }
    if (b) return b;
  }
  let best = null, bs = 1e9;
  for (const u of G.units) { if (u.team === h.team || !targetable(u) || u.type !== 'hero' || !inR(u)) continue; if (u.hp < bs) { bs = u.hp; best = u; } }
  if (best) return best;
  bs = 1e9;
  for (const u of G.units) { if (u.team === h.team || !targetable(u) || u.type !== 'minion' || !inR(u)) continue; const s = u.hp + dist(h, u) * 10; if (s < bs) { bs = s; best = u; } }
  if (best) return best;
  bs = 1e9;
  for (const u of G.units) { if (u.team === h.team || !targetable(u) || !u.structure || !inR(u)) continue; const d = dist(h, u); if (d < bs) { bs = d; best = u; } }
  return best;
}
// 사람 플레이어 평타 대상 고정(탭) / 자동 추적
export function validLock(h) {
  const t = h.lock; if (!t) return null;
  if (!targetable(t) || dist(h, t) - t.r * 0.6 > h.range + 6) { h.lock = null; return null; }
  return t;
}
export function acquireTarget(h) {                        // 사거리 밖: 고정 대상 > 시야 방향 가중 가장 가까운 적 (사거리+5 이내)
  const lk = validLock(h); if (lk) return lk;
  const I = h.in, m = Math.hypot(I.mx, I.mz), fa = m > 0.08 ? Math.atan2(I.mx, I.mz) : h.face;
  let best = null, bs = 1e9;
  for (const u of G.units) {
    if (u.team === h.team || !targetable(u)) continue;
    const d = dist(h, u) - u.r * 0.6; if (d > h.range + 5) continue;
    const a = Math.abs(angDiff(fa, Math.atan2(u.x - h.x, u.z - h.z)));
    const sc = Math.max(d, 0.5) * (1 + 0.8 * a / Math.PI) * (u.type === 'hero' ? 0.85 : 1);
    if (sc < bs) { bs = sc; best = u; }
  }
  return best;
}
export function updateHero(h, dt) {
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
  if (h.fxN) itemTick(h, dt);
  h.as = Math.min(2.5, h.asBase * (1 + h.asItem + (h.asbT > 0 ? h.asbAmt : 0) + (h.fxAs || 0)) * (h.chillT > G.t ? 0.9 : 1));
  const PS = h.def.passive; if (PS.tick) PS.tick(h, dt);
  const inF = inFountain(h, h.team);
  if (inF) { h.hp = Math.min(h.maxhp, h.hp + h.maxhp * 0.16 * dt); h.mp = Math.min(h.maxmp, h.mp + h.maxmp * 0.16 * dt); }
  else { h.hp = Math.min(h.maxhp, h.hp + h.hpRegen * dt); h.mp = Math.min(h.maxmp, h.mp + h.mpRegen * dt); }
  if (h.bfMana > G.t) h.mp = Math.min(h.maxmp, h.mp + (h.mpRegen * 1.5 + 2) * dt);   // 정글 마나 버프
  if (inFountain(h, 1 - h.team, 3.6)) damage(null, h, h.maxhp * 0.5 * dt, { pure: true });
  giveGold(h, 1.6 * dt);
  const I = h.in;
  if (h.isPlayer) validLock(h);
  let moved = 0;
  let mag = Math.min(1, Math.hypot(I.mx, I.mz));
  const rooted = isRooted(h) || !!h.att;   // 점액 포옹 중에는 이동 불가
  let mvx = I.mx, mvz = I.mz;
  if (h.cast && isSilenced(h)) h.cast = null;
  if (h.isPlayer && I.atk) {                       // 공격 유지 중: 약한 조이스틱은 무시, 사거리 밖이면 자동 추적
    if (mag < 0.3) {
      mag = 0; mvx = mvz = 0;
      if (!h.aw && !h.cast && !h.dash && h.stunT <= 0 && !rooted && !pickAttackTarget(h)) {
        const t = acquireTarget(h);
        if (t) { const dx = t.x - h.x, dz = t.z - h.z, l = Math.hypot(dx, dz) || 1; mvx = dx / l; mvz = dz / l; mag = 1; }
      }
    }
  }
  const wantsMove = mag > 0.08;
  if (h.stunT > 0) {                              // 기절/공중: 모든 행동 불가
    h.aw = null; h.cast = null; h.dash = null; h.rec = null; h.vx = h.vz = 0;
  } else if (h.cast) {                            // 시전 중: 이동·평타 불가, 취소 불가
    const c = h.cast; c.t += dt; h.vx = h.vz = 0;
    if (c.fx !== null && c.fx !== undefined) faceTo(h, c.fx, c.fz);
    if (c.t >= c.dur) { const S = skS(h, c.i); h.cast = null; castSkill(h, c.i, c.dx, c.dz, c.power, true); if (!h.dead) h.rec = { type: S.pose, t: 0, dur: S.rec }; }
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
        if (!targetable(tg) || dist(h, tg) - tg.r * 0.6 > h.range + 1.2) h.aw = null;
        else { faceTo(h, tg.x - h.x, tg.z - h.z); if (a.t >= a.dur) { doAttack(h, tg); h.atkCd = Math.max(0.05, 1 / h.as - a.dur); h.rec = { type: 'atk', t: 0, dur: 0.28 }; h.aw = null; } }
      }
    }
    if (wantsMove && !rooted && !(h.aw && h.bot)) {
      cancelRecall(h); if (h.rec) h.rec.t = Math.max(h.rec.t, h.rec.dur - 0.1);   // 이동으로 후딜 취소
      const sp = h.baseMs * msMul(h) * mag;
      const nx = mvx / Math.hypot(mvx, mvz), nz = mvz / Math.hypot(mvx, mvz);
      h.vx = nx * sp; h.vz = nz * sp; h.x += h.vx * dt; h.z += h.vz * dt; moved = sp; boundsClamp(h);
      faceTo(h, nx, nz);
    } else { h.vx = h.vz = 0; if (wantsMove && rooted && !h.aw) faceTo(h, mvx, mvz); }
    if (!h.aw && I.atk && h.atkCd <= 0 && (h.bot || !wantsMove || rooted)) {
      const t = pickAttackTarget(h);
      if (t) { h.aw = { t: 0, dur: clamp(0.26 * (0.78 / h.as), 0.12, 0.28), tgt: t }; h.rec = null; faceTo(h, t.x - h.x, t.z - h.z); }
    }
  }
  // 모션 상태(시각용)
  h.pose = null;
  if (h.cast) { const p = h.cast.t / h.cast.dur; h.pose = { type: skS(h, h.cast.i).pose, p, e: ease(p * 1.7) }; }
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
