import { clamp } from '../util/math.js';
import { HALF_W } from '../util/constants.js';
import { clampMap, projectToLane } from '../world/Lane.js';
import { StatusEffects } from './StatusEffects.js';

/* ------------------------------ 유닛 기반 클래스 ------------------------------
   Hero / Minion / Monster / Structure 가 상속한다. 필드 이름은 예전 평범한 객체 시절 그대로(시나리오/툴/훅이 직접 읽는다).
   game(주입된 Game)과 status(StatusEffects 컴포넌트)는 열거되지 않는 속성이라 JSON/스냅샷에 섞이지 않는다.
   update(dt) = 한 틱 행동, onDeath(killer) = 사망 보상/연출 (Combat.die 가 호출). */
export class Unit {
  constructor(game, o) {
    Object.defineProperty(this, 'game', { value: game });
    Object.defineProperty(this, 'status', { value: new StatusEffects(this) });
    Object.assign(this, {
      id: game.nextId(), x: 0, z: 0, vx: 0, vz: 0, r: 0.6, hp: 1, maxhp: 1, armor: 0, mr: 0, dead: false, deadT: 0, face: 0, atkCd: 0, act: 0, shield: 0, shieldT: 0,
      slows: [], msb: [], rootT: 0, sl: 0, slT: -99, slDec: 0, slSrc: null, fslow: 0, fslowT: 0, fsrc: null, silT: 0, att: null, link: null, stunT: 0, airDur: 0, airY: 0, pull: null, dr: 0, drT: 0, asbT: 0, asbAmt: 0, adMul: 1, lastDealT: -99, spd: 0, lastDmgT: -99, lastHeroHitT: -99, lastHeroAtk: null, protected: false, obj: null, h: 1.5,
    }, o);
  }
  get state() { return this.game.state; }
  update(dt) { }
  onDeath(killer) { }
  /* 피해를 입는다 (Combat 의 피해 파이프라인으로 위임) */
  takeDamage(src, raw, opt) { return this.game.combat.damage(src, this, raw, opt); }
  faceTo(dx, dz) { this.faceT = Math.atan2(dx, dz); }
  /* 생성 직후 월드(state.units)에 등록 */
  spawn() { this.game.state.units.push(this); return this; }
}

/* 영웅/몬스터: 마름모 플레이 영역(정글 포함) 안 어디든 이동. 미니언은 라인 폭 안으로만 */
export function boundsClamp(u) { clampMap(u); }
/* 미니언은 자기 라인(u.li) 폭 안으로만: 라인 중심선에서 HALF_W 를 넘으면 안쪽으로 당긴다 */
export function clampUnit(u) {
  if (u.type !== 'minion' || Math.abs(u.x) > 52) return clampMap(u);   // 기지 앞(|x|>52)은 라인 폭 제한 없음: 쌍둥이 포탑/넥서스가 라인 끝에서 HALF_W 밖이라 예전엔 닿지 못했다
  const p = projectToLane(u, u.li), o = Math.abs(p.off);
  if (o > HALF_W) { const k = HALF_W / o; u.x = p.x + (u.x - p.x) * k; u.z = p.z + (u.z - p.z) * k; }
}
