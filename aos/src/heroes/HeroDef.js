import { rk } from './common.js';

/* ------------------------------ 영웅 정의 클래스 ------------------------------
   Skill  = 스킬 하나: 데이터(name, ic, max, cd[], mana[], aim, range, cast, rec, pose, desc …) + 발동 훅(fire(h,c), recast(h)) + 랭크별 수치 조회.
   HeroDef = 영웅 하나: id/name/model/base 스탯/passive/sk(Skill 4개)/bot/tree/build 등. 필드 이름은 기존 딕셔너리와 같다. */
export class Skill {
  constructor(o, idx) { Object.assign(this, o); this.idx = idx; }
  /** 랭크 r(1..max) 의 쿨타임(초, 쿨감 적용 전) */
  cdAt(r) { return rk(this.cd, r); }
  manaAt(r) { return rk(this.mana, r); }
  /** 사거리: 배열이면 랭크별, 아니면 고정값(없으면 10) */
  rangeAt(r) { const x = this.range; return Array.isArray(x) ? rk(x, r) : (x || 10); }
  /** 시전 중 다시 눌러 쓰는 재시전 스킬인가 */
  get hasRecast() { return typeof this.recast === 'function'; }
}
export class HeroDef {
  constructor(o) {
    Object.assign(this, o);
    this.sk = o.sk.map((s, i) => new Skill(s, i));
  }
  skill(i) { return this.sk[i]; }
}
