import { DEFAULT_SPELLS, SPELL_DEFS } from './defs.js';

/* 스펠 하나(영웅 슬롯의 인스턴스): 정의(def) + 쿨타임. 쿨감(cdr)은 적용하지 않는다. h.spells = [Spell, Spell] (D, F) */
export class Spell {
  constructor(id) { this.id = id; this.def = SPELL_DEFS[id]; this.cd = 0; this.cdMax = this.def.cd; this.n = 0; }
  get name() { return this.def.name; }
  get ic() { return this.def.ic; }
  tick(dt) { if (this.cd > 0) this.cd = Math.max(0, this.cd - dt); }
  /** 시전: 살아 있고 쿨타임이 없고 효과가 났을 때만 쿨타임 시작 */
  cast(h, dx, dz) {
    if (h.dead || this.cd > 0 || !this.def.fire(h, dx ?? null, dz ?? null)) return false;
    this.cd = this.cdMax = this.def.cd; this.n++; return true;
  }
}
/** 슬롯 2개 만들기: keys(없으면 영웅 기본값, 서로 달라야 함). role === 'jungle' 이면 강타 필수 (없으면 두 번째 슬롯을 강타로) */
export function makeSpells(defKey, keys, role) {
  let k = (keys && keys.length ? keys : DEFAULT_SPELLS[defKey] || ['flash', 'ignite']).filter((x) => SPELL_DEFS[x]).slice(0, 2);
  if (k.length < 2) k = [k[0] || 'flash', k[0] === 'ignite' ? 'exhaust' : 'ignite'];
  if (k[0] === k[1]) k[1] = k[0] === 'flash' ? 'ignite' : 'flash';
  if (role === 'jungle' && !k.includes('smite')) k[1] = 'smite';
  return k.map((x) => new Spell(x));
}
export const castSpell = (h, i, dx, dz) => { const s = h.spells[i]; return !!s && s.cast(h, dx, dz); };
