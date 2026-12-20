/* ------------------------------ 아이템 (레시피 시스템) ------------------------------
   tier: start(시작 아이템) / basic(기본) / epic(서사) / legend(전설) / boots1(조잡한 장화) / boots2(장화 업그레이드)
   cost = 완성품의 총 가격. 구매 시 보유한 하위 재료(재귀)를 소모하고 (cost − 소모 재료 가격)만 지불. 판매가 = floor(70%).
   stats 키: hp mp ad ap as(분율) armor ms(고정값, 25 = +0.25) hpRegen mpRegen lifesteal omni(모든 피해 흡혈) armorPen(분율) hsp(보호막·회복 효과)
             mr(마법저항) magicPen(마법관통, 분율) cdr(쿨감 가속 수치: 쿨타임×100/(100+cdr), 상한 없음)
             slowRes onHit(평타 추가 피해) onHitSlow(평타 둔화율) thorns(피해 반사) apMul(주문력 배율 보너스) oocMs(비전투 이속 비율) lowShield(저체력 보호막)
             jgDmg(몬스터에게 주는 피해 분율) jgBoss(보스 추가 피해 분율) jgHeal/jgMana(몬스터 처치 시 체력/마나 회복) jgGold(몬스터 처치 시 추가 골드). 정글 아이템: meta.evolve={to,n} = 몬스터 n 마리(강타 포함) 처치 시 to 로 자동 진화(items/JungleFx.js), meta.jline = 정글 업그레이드 라인 */
export const ITEM_VAL = { hp: 1.7, mp: 0.9, ad: 24, ap: 13, as: 1900, armor: 18, ms: 8, hpRegen: 70, mpRegen: 60, lifesteal: 2800, omni: 3200, armorPen: 3000, hsp: 1500, slowRes: 1000, onHit: 15, onHitSlow: 800, thorns: 2500, apMul: 3000, oocMs: 3000, lowShield: 400, mr: 18, magicPen: 3000, cdr: 20, jgDmg: 1500, jgBoss: 800, jgHeal: 2, jgMana: 2, jgGold: 12 };
export const ITEMS = [];
(function buildItems() {
  const M = {};
  // meta: { pos: 주 포지션, sub: 부 포지션, sit: 상황(라인/전투/생존) }. 최상위 stats = 재료 합산 + 지정값 덮어쓰기. 가격 미지정 시 재료 합 x1.2 (상위 450~700) / x1.35 (최상위 1400~2000)
  const I = (id, name, ic, tier, from, stats, passive, cost, meta) => {
    if (tier === 'legend') { const s = {}; for (const f of from) for (const k in M[f].stats) s[k] = (s[k] || 0) + M[f].stats[k]; stats = Object.assign(s, stats); }
    if (cost == null) {
      cost = Math.round(from.reduce((a, f) => a + M[f].cost, 0) * (tier === 'legend' ? 1.35 : 1.2) / 10) * 10;
      cost = tier === 'legend' ? Math.min(2000, Math.max(1400, cost)) : Math.min(700, Math.max(450, cost));
    }
    const it = { id, name, ic, tier, cost, from, stats, uniq: tier === 'boots1' || tier === 'boots2' ? 'boots' : null, passive: passive || null, ...(meta || {}) };
    M[id] = it; ITEMS.push(it);
  };
  // --- 시작 아이템 ---
  I('dsword', '도란의 검', '🗡', 'start', [], { hp: 70, ad: 8, lifesteal: 0.03 }, null, 350);
  I('dring', '도란의 반지', '💍', 'start', [], { hp: 60, ap: 15, mpRegen: 1 }, null, 350);
  I('dshield', '도란의 방패', '🛡', 'start', [], { hp: 100, armor: 6, hpRegen: 1.5 }, null, 350);
  // 정글 시작 아이템: 몬스터 피해 +25%, 처치 시 체력 40·마나 25 회복, 몬스터 처치 골드 +4. 몬스터(강타 포함) 12마리 처치 시 발톱, 발톱은 36마리 처치 시 '숲의 지배자'로 자동 진화
  I('jtooth', '야생 사냥꾼의 이빨', '🐾', 'start', [], { hp: 70, ad: 6, ap: 10, hpRegen: 1.5, jgDmg: 0.25, jgHeal: 40, jgMana: 25, jgGold: 4 }, '몬스터 12마리(강타 포함) 처치 시 야생 사냥꾼의 발톱으로 자동 진화', 350, { pos: '정글', sit: '라인', jline: 1, evolve: { to: 'jclaw', n: 12 } });
  // --- 기본 (10) ---
  I('ingot', '철괴', '🔩', 'basic', [], { ad: 10 }, null, 200);
  I('feather', '매의 깃', '🪶', 'basic', [], { as: 0.15 }, null, 240);
  I('vest', '가죽 조끼', '🦺', 'basic', [], { armor: 15 }, null, 230);
  I('cloak', '마법 망토', '🧣', 'basic', [], { mr: 15 }, null, 230);
  I('fruit', '생명의 열매', '🍎', 'basic', [], { hp: 150 }, null, 220);
  I('shard', '룬 조각', '🔮', 'basic', [], { ap: 20 }, null, 220);
  I('orb', '푸른 구슬', '🔵', 'basic', [], { mp: 200 }, null, 150);
  I('moss', '이끼돌', '🪨', 'basic', [], { hpRegen: 2 }, null, 120);
  I('spring', '샘물 병', '🧴', 'basic', [], { mpRegen: 1.5 }, null, 80);
  I('glass', '모래시계', '⏳', 'basic', [], { cdr: 10 }, null, 200);
  // --- 장화 ---
  I('boots1', '조잡한 장화', '👢', 'boots1', [], { ms: 25 }, null, 250);
  I('bArm', '강철 장화', '🥾', 'boots2', ['boots1'], { armor: 18, ms: 25 }, null, 550);
  I('bMag', '마법사의 신발', '🧙', 'boots2', ['boots1'], { ap: 28, ms: 25 }, null, 600);
  I('bAs', '광전사의 군화', '⚡', 'boots2', ['boots1'], { as: 0.25, ms: 25 }, null, 650);
  I('bSwift', '신속의 장화', '💨', 'boots2', ['boots1'], { ms: 45, slowRes: 0.2 }, null, 600);
  I('bMana', '마나 장화', '🔮', 'boots2', ['boots1'], { mp: 250, mpRegen: 2, ms: 25 }, null, 550);
  I('bRegen', '회복 장화', '🍃', 'boots2', ['boots1'], { hp: 120, hpRegen: 2.5, ms: 25 }, null, 550);
  I('bMerc', '수은 장화', '🧪', 'boots2', ['boots1'], { hp: 100, slowRes: 0.4, ms: 25 }, null, 600);
  // --- 상위 (13) ---
  I('ironsword', '철검', '⚔', 'epic', ['ingot', 'ingot'], { ad: 24 });
  I('twinfeather', '쌍깃', '🕊', 'epic', ['feather', 'feather'], { as: 0.32 });
  I('fang', '피맛 송곳니', '🦷', 'epic', ['ingot', 'feather'], { ad: 10, as: 0.12, lifesteal: 0.08 });
  I('wedge', '철갑 쐐기', '📌', 'epic', ['ingot', 'vest'], { ad: 10, armor: 12, armorPen: 0.12 });
  I('hide', '두꺼운 가죽', '🐗', 'epic', ['vest', 'vest'], { armor: 32 });
  I('mantle', '마력 외투', '🧥', 'epic', ['cloak', 'cloak'], { mr: 32 });
  I('heart', '거목 심장', '🌳', 'epic', ['fruit', 'fruit'], { hp: 380 });
  I('sage', '현자의 서', '📘', 'epic', ['shard', 'shard'], { ap: 44 });
  I('herbal', '약초 성서', '🌿', 'epic', ['shard', 'moss'], { ap: 28, hpRegen: 2, hsp: 0.15 });
  I('clockglove', '시계 장갑', '🧤', 'epic', ['glass', 'glass'], { cdr: 20 });
  I('sigil', '야수의 인장', '🐺', 'epic', ['dsword', 'ingot'], { ad: 18, hp: 150 });
  I('thornshield', '가시 방패', '🔰', 'epic', ['dshield', 'vest'], { hp: 190, armor: 20, hpRegen: 2.5 });
  I('witchring', '마녀의 반지', '📿', 'epic', ['dring', 'shard'], { ap: 38, hp: 130 });
  I('jclaw', '야생 사냥꾼의 발톱', '🦅', 'epic', ['jtooth'], { hp: 150, ad: 12, ap: 20, hpRegen: 2.5, jgDmg: 0.35, jgHeal: 60, jgMana: 35, jgGold: 6 }, '몬스터 36마리(강타 포함) 처치 시 숲의 지배자로 자동 진화', 700, { pos: '정글', sit: '라인', jline: 1, evolve: { to: 'l_jking', n: 36 } });
  // --- 최상위 (22) ---
  const T = '탱커', W = '마법사', R = '원딜', F = '전사';
  I('l_banner', '성벽 깃발', '🚩', 'legend', ['heart', 'clockglove'], {}, '주변(반경 6) 아군 미니언이 받는 피해 20% 감소, 이동 속도 15% 증가', null, { pos: T, sit: '라인' });
  I('l_ember', '잿불 갑옷', '🔥', 'legend', ['hide', 'heart'], {}, '반경 3.5 안의 적에게 초당 (대상 최대 체력의 1% + 내 방어력의 3%) 마법 피해 (미니언 2배)', null, { pos: T, sit: '전투' });
  I('l_citadel', '서리 성채', '🏰', 'legend', ['hide', 'mantle'], {}, '주변(반경 3.5) 적의 이동 속도 15%, 공격 속도 10% 감소', null, { pos: T, sit: '전투' });
  I('l_undying', '불굴의 인장', '🛡', 'legend', ['heart', 'mantle'], {}, '잃은 체력에 비례해 방어력·마법 저항이 최대 40%까지 증가합니다 (선형)', null, { pos: T, sit: '생존' });
  I('l_fuse', '화염 도화선', '🧨', 'legend', ['sage', 'spring'], {}, '스킬 사용 시 주변(반경 5) 적 미니언을 3초간 불태웁니다 (초당 6 + 주문력의 25% 마법 피해)', null, { pos: W, sit: '라인' });
  I('l_thunder', '벼락 지팡이', '⚡', 'legend', ['sage', 'orb'], {}, '스킬이 3번 적중할 때마다 대상 주변(반경 3)에 마법 폭발 (40 + 주문력의 60%) 과 1초간 둔화 25% (재사용 3초)', null, { pos: W, sit: '전투' });
  I('l_hat', '마녀의 모자', '🎩', 'legend', ['witchring', 'sage'], { apMul: 0.2 }, '주문력이 추가로 20% 증가합니다', null, { pos: W, sit: '전투' });
  I('l_moon', '달빛 부적', '🌙', 'legend', ['herbal', 'witchring'], {}, '체력이 30% 이하가 되면 보호막(80 + 주문력의 120%)을 얻습니다 (재사용 60초)', null, { pos: W, sit: '생존' });
  I('l_pioneer', '개척 활', '🏹', 'legend', ['twinfeather', 'clockglove'], {}, '미니언을 처치하면 3초간 공격 속도 +20%', null, { pos: R, sit: '라인' });
  I('l_storm', '폭풍 시위', '🌩', 'legend', ['twinfeather', 'ironsword'], {}, '같은 대상을 연속 공격하면 공격 속도가 5%씩 최대 +30%까지 증가 (3초 동안 공격이 없거나 대상이 바뀌면 초기화)', null, { pos: R, sit: '전투' });
  I('l_pierce', '관통 파쇄창', '🔱', 'legend', ['wedge', 'ironsword'], { armorPen: 0.3 }, '방어 관통 30% (다른 방어 관통 효과와 합산 최대 60%)', null, { pos: R, sit: '전투' });
  I('l_quiver', '피의 화살통', '🎯', 'legend', ['fang', 'twinfeather'], {}, '체력이 40% 이하이면 이동 속도 +15%', null, { pos: R, sit: '생존' });
  I('l_scythe', '수확의 낫', '🌾', 'legend', ['fang', 'ingot'], {}, '미니언을 처치하면 체력 (20 + 최대 체력의 1.5%)와 마나 12 회복', null, { pos: F, sit: '라인' });
  I('l_axe', '쐐기 도끼', '🪓', 'legend', ['ironsword', 'sigil'], {}, '기본 공격 3회마다 대상 방어력 10% 감소 (최대 3중첩, 6초)', null, { pos: F, sit: '전투' });
  I('l_clock', '태엽 대검', '⚙', 'legend', ['clockglove', 'ironsword'], {}, '스킬 사용 후 3초간 공격 속도 +25%, 이동 속도 +15%', null, { pos: F, sit: '전투' });
  I('l_blood', '철혈 갑주', '🩸', 'legend', ['fang', 'hide'], {}, '체력이 50% 이하이면 생명력 흡수 효과가 2배가 됩니다', null, { pos: F, sit: '생존' });
  I('l_runeshield', '서리 룬 방패', '❄', 'legend', ['hide', 'sage'], {}, '스킬 적중 시 대상 이동 속도 20% 감소 1.5초 (주문력 100당 +5%, 최대 35%)', null, { pos: T, sub: W, sit: '전투' });
  I('l_guardrune', '수호 룬 갑옷', '🪬', 'legend', ['heart', 'herbal'], {}, '피해를 받으면 보호막(40 + 주문력의 50% + 최대 체력의 3%)을 얻습니다 (재사용 14초). 보호막을 얻을 때 그 30%만큼 체력도 회복', null, { pos: T, sub: W, sit: '생존' });
  I('l_thornaxe', '가시 도끼', '🌵', 'legend', ['thornshield', 'sigil'], {}, '피격 시 공격 속도가 4%씩 최대 +32% 중첩 (4초), 받은 물리 피해의 15%를 되돌려줍니다', null, { pos: T, sub: F, sit: '전투' });
  I('l_champion', '투사의 갑주', '🥋', 'legend', ['sigil', 'hide'], {}, '기본 공격 적중마다 방어력 +3% (최대 5중첩, 5초)', null, { pos: F, sub: T, sit: '전투' });
  I('l_oath', '서약의 부적', '📜', 'legend', ['mantle', 'sage'], {}, '마법 피해를 받으면 3초간 주문력 +15%', null, { pos: W, sub: T, sit: '생존' });
  I('l_jking', '숲의 지배자', '🌲', 'legend', ['jclaw'], { hp: 250, ad: 20, ap: 35, hpRegen: 3.5, jgDmg: 0.5, jgBoss: 0.2, jgHeal: 80, jgMana: 45, jgGold: 8 }, '몬스터를 처치하면 2.5초간 이동 속도 +25%', 1500, { pos: '정글', sub: '전사', sit: '라인', jline: 1 });
  I('l_jwarden', '정글 수호자', '🗿', 'legend', ['jclaw', 'hide'], { jgDmg: 0.2, jgBoss: 0.3 }, '몬스터를 처치하면 4초간 보호막 (60 + 최대 체력의 6%). 보스(오브젝트)에게 주는 피해 +30%', 1900, { pos: '정글', sub: '탱커', sit: '생존' });
  I('l_magicblade', '마검', '🗡', 'legend', ['sigil', 'sage'], {}, '기본 공격 적중 시 마법 피해 (25 + 주문력의 50%) (재사용 2초). 스킬 사용 후 다음 기본 공격은 재사용 시간 없이 2번 발동', null, { pos: F, sub: W, sit: '전투' });
})();
export const ITEM = {}; ITEMS.forEach((it) => { ITEM[it.id] = it; });
export const itemUpgrades = (id) => ITEMS.filter((it) => it.from.includes(id)).map((it) => it.id);
export const itemFull = (id) => ({ ...ITEM[id], fullCost: ITEM[id].cost });
export const sellValue = (id) => Math.floor(0.7 * ITEM[id].cost);
export function itemDesc(id) {
  const it = ITEM[id], s = it.stats, L = [], pc = (v) => Math.round(v * 100) + '%', n1 = (v) => (Math.round(v * 10) / 10);
  const boots = it.uniq === 'boots';
  if (s.ad) L.push('공격력 +' + s.ad); if (s.ap) L.push('주문력 +' + s.ap); if (s.as) L.push('공격 속도 +' + pc(s.as));
  if (s.hp) L.push('최대 체력 +' + s.hp); if (s.armor) L.push('방어력 +' + s.armor); if (s.mp) L.push('최대 마나 +' + s.mp);
  if (s.hpRegen) L.push('체력 재생 +' + n1(s.hpRegen)); if (s.mpRegen) L.push('마나 재생 +' + n1(s.mpRegen));
  if (s.lifesteal) L.push('생명력 흡수 +' + pc(s.lifesteal)); if (s.omni) L.push('모든 피해 흡혈 +' + pc(s.omni));
  if (s.mr) L.push('마법 저항 +' + s.mr); if (s.cdr) L.push('쿨감 +' + s.cdr); if (s.magicPen) L.push('마법 관통 +' + pc(s.magicPen));
  if (s.armorPen) L.push('방어 관통 +' + pc(s.armorPen)); if (s.hsp) L.push('보호막·회복 효과 +' + pc(s.hsp)); if (s.slowRes) L.push('둔화 저항 +' + pc(s.slowRes));
  if (s.jgDmg) L.push('몬스터에게 주는 피해 +' + pc(s.jgDmg)); if (s.jgBoss) L.push('보스에게 주는 피해 +' + pc(s.jgBoss)); if (s.jgHeal) L.push('몬스터 처치 시 체력 ' + s.jgHeal + ' / 마나 ' + (s.jgMana || 0) + ' 회복'); if (s.jgGold) L.push('몬스터 처치 골드 +' + s.jgGold);
  if (s.ms && !boots) L.push('이동 속도 +' + s.ms);
  if (it.passive) L.push('고유 효과 : ' + it.passive);
  if (boots) L.push('중복 불가 : 이동속도 +' + s.ms);
  return L;
}
