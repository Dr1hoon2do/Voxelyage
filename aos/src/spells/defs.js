import { burst, decal } from '../render/Fx.js';
import { SND } from '../util/audio.js';
import { damage } from '../combat/Combat.js';
import { applySlow } from '../units/StatusEffects.js';
import { healU } from '../items/ItemFx.js';
import { jungleCharge } from '../items/JungleFx.js';
import { blinkPoint, cleanseCC } from './kit.js';

/* ------------------------------ 소환사 스펠 정의 ------------------------------
   영웅마다 슬롯 2개(D, F). 스킬 쿨감(cdr)은 적용하지 않는다. fire(h, dx, dz) = 효과를 냈으면 true (조건 불충족이면 false → 쿨타임 시작 안 함).
   dx,dz = 조준 방향(null 이면 이동 입력 → 바라보는 방향). 수치는 영웅 레벨 h.level 비례.
   한계: 순간이동(귀환 채널 후 아군 구조물/미니언으로 이동)은 이번 범위에서 제외. */
const lv = (h) => h.level - 1;
const aimDir = (h, dx, dz) => {
  if (dx === null || dx === undefined) { const m = Math.hypot(h.in.mx, h.in.mz); if (m > 0.2) { dx = h.in.mx; dz = h.in.mz; } else { dx = Math.sin(h.face); dz = Math.cos(h.face); } }
  const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l];
};
const heroFoeNear = (h, r) => h.game.world.nearestFoe(h, r, (u) => u.type === 'hero');
export const FLASH_DIST = 4.5, IGNITE_RANGE = 6, EXHAUST_RANGE = 6, SMITE_RANGE = 5, HEAL_RANGE = 6;
export const igniteTotal = (h) => 70 + 25 * lv(h);
export const smiteDmg = (h, tgt) => (tgt && tgt.type === 'monster' ? 450 + 60 * lv(h) : 120 + 12 * lv(h));
const ring = (u, col, r = 2.2) => { decal('ring', u.x, u.z, 0.5, r, col, 0.55, 0.6); burst(u.x, 1.1, u.z, col, 10, 4, 0.5); };

export const SPELL_DEFS = {
  flash: { id: 'flash', name: '점멸', ic: '⚡', cd: 240, desc: '조준(없으면 이동·바라보는) 방향으로 4.5 순간이동. 벽·구조물은 통과할 수 없고 맵 밖으로 나가지 않는다.',
    fire(h, dx, dz) {
      [dx, dz] = aimDir(h, dx, dz); ring(h, 0xbfe9ff, 2); const p = blinkPoint(h, dx, dz, FLASH_DIST);
      h.x = p.x; h.z = p.z; h.vx = h.vz = 0; h.cast = null; h.aw = null; h.dash = null; h.pull = null; h.faceTo(dx, dz); ring(h, 0xbfe9ff, 2); SND.dash(h.x); return true;
    } },
  ignite: { id: 'ignite', name: '점화', ic: '🔥', cd: 90, desc: '가장 가까운 적 영웅(사거리 6)에게 5초간 고정 피해(70 + 25×레벨, 12레벨 345)와 치유 감소 40%.',
    fire(h) {
      const t = heroFoeNear(h, IGNITE_RANGE); if (!t) return false;
      t.igT = 5; t.igDps = igniteTotal(h) / 5; t.igSrc = h; t.grvT = h.game.state.t + 5; t.grvAmt = 0.4; ring(t, 0xff7a3a, 1.8); SND.hit(t.x); return true;
    } },
  heal: { id: 'heal', name: '회복', ic: '💚', cd: 240, desc: '자신(90 + 15×레벨)과 반경 6의 가장 체력 비율이 낮은 아군 1명(절반)을 회복하고 둘 다 1.5초간 이동 속도 +30%.',
    fire(h) {
      const G = h.game.state; let ally = null, bp = 2;
      for (const a of G.heroes) if (a !== h && a.team === h.team && !a.dead && Math.hypot(a.x - h.x, a.z - h.z) < HEAL_RANGE && a.hp / a.maxhp < bp) { bp = a.hp / a.maxhp; ally = a; }
      for (const [u, k] of [[h, 1], [ally, 0.5]]) { if (!u) continue; healU(u, (90 + 15 * lv(h)) * k); u.msb.push({ amt: 0.3, t: 1.5, tag: 'sp' }); ring(u, 0x6fe8b0, 2); }
      SND.shield(h.x); return true;
    } },
  barrier: { id: 'barrier', name: '방어막', ic: '🛡', cd: 180, desc: '2초간 자신에게 보호막 (100 + 22×레벨).',
    fire(h) { h.shield += 100 + 22 * lv(h); h.shieldT = Math.max(h.shieldT, 2); ring(h, 0xbfe9ff, 2); SND.shield(h.x); return true; } },
  exhaust: { id: 'exhaust', name: '탈진', ic: '😫', cd: 210, desc: '가장 가까운 적 영웅(사거리 6)을 2.5초간 30% 둔화시키고 그가 주는 피해를 35% 줄인다.',
    fire(h) {
      const t = heroFoeNear(h, EXHAUST_RANGE); if (!t) return false;
      applySlow(t, 0.3, 2.5, h); t.exhT = h.game.state.t + 2.5; ring(t, 0xb0a0ff, 1.8); SND.hit(t.x); return true;
    } },
  ghost: { id: 'ghost', name: '유체화', ic: '👻', cd: 180, desc: '6초간 이동 속도 +40%, 유닛(영웅·미니언·몬스터)과 충돌하지 않는다.',
    fire(h) { h.msb.push({ amt: 0.4, t: 6, tag: 'ghost' }); h.ghostT = h.game.state.t + 6; ring(h, 0xd0e0ff, 2); return true; } },
  cleanse: { id: 'cleanse', name: '정화', ic: '✨', cd: 210, desc: '기절·속박·둔화·침묵 등 군중 제어를 제거하고 1.5초간 군중 제어에 걸리지 않는다.',
    fire(h) { cleanseCC(h); h.cleanT = h.game.state.t + 1.5; ring(h, 0xffffff, 2); SND.shield(h.x); return true; } },
  smite: { id: 'smite', name: '강타', ic: '🪓', cd: 15, desc: '사거리 5의 가장 가까운 몬스터(없으면 적 미니언)에게 고정 피해 (몬스터 450 + 60×레벨, 미니언 120 + 12×레벨). 챔피언에게는 쓸 수 없다. 몬스터에 쓰면 정글 아이템이 충전된다.',
    fire(h) {
      const w = h.game.world, t = w.nearestFoe(h, SMITE_RANGE, (u) => u.type === 'monster') || w.nearestFoe(h, SMITE_RANGE, (u) => u.type === 'minion'); if (!t) return false;
      ring(t, 0xffb44a, 1.6); damage(h, t, smiteDmg(h, t), { pure: true }); if (t.type === 'monster' && !t.dead) jungleCharge(h);   // 처치했다면 처치 보상(jungleKill)이 이미 충전했다
      SND.hit(t.x); return true;
    } },
};
export const SPELL_KEYS = Object.keys(SPELL_DEFS);
/** 영웅별 기본 스펠 (영웅 정의에 role 필드가 없어 여기서 정한다) */
export const DEFAULT_SPELLS = { vanguard: ['flash', 'ignite'], beta: ['flash', 'ignite'], harin: ['flash', 'exhaust'], lumina: ['flash', 'heal'], azure: ['flash', 'barrier'] };
