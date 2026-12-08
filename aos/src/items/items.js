/* ------------------------------ 아이템 (레시피 시스템) ------------------------------
   tier: start(시작 아이템) / basic(기본) / epic(서사) / legend(전설) / boots1(조잡한 장화) / boots2(장화 업그레이드)
   cost = 완성품의 총 가격. 구매 시 보유한 하위 재료(재귀)를 소모하고 (cost − 소모 재료 가격)만 지불. 판매가 = floor(70%).
   stats 키: hp mp ad ap as(분율) armor ms(고정값, 25 = +0.25) hpRegen mpRegen lifesteal omni(모든 피해 흡혈) armorPen(분율) hsp(보호막·회복 효과)
             slowRes onHit(평타 추가 피해) onHitSlow(평타 둔화율) thorns(피해 반사) apMul(주문력 배율 보너스) oocMs(비전투 이속 비율) lowShield(저체력 보호막) */
export const ITEM_VAL = { hp: 1.7, mp: 0.9, ad: 24, ap: 13, as: 1900, armor: 18, ms: 8, hpRegen: 70, mpRegen: 60, lifesteal: 2800, omni: 3200, armorPen: 3000, hsp: 1500, slowRes: 1000, onHit: 15, onHitSlow: 800, thorns: 2500, apMul: 3000, oocMs: 3000, lowShield: 400 };
export const ITEMS = [];
(function buildItems() {
  const M = {};
  const I = (id, name, ic, tier, from, stats, passive, cost) => {
    if (cost == null) {
      let v = 0; for (const k in stats) v += (ITEM_VAL[k] || 0) * stats[k];
      cost = Math.round(v * 0.85 / 10) * 10;   // 0.85: 골드 수급량에 맞춘 가격 계수
      const cs = from.reduce((a, f) => a + M[f].cost, 0);
      if (from.length) cost = Math.max(cost, cs + 40);
    }
    const it = { id, name, ic, tier, cost, from, stats, uniq: tier === 'boots1' || tier === 'boots2' ? 'boots' : null, passive: passive || null };
    M[id] = it; ITEMS.push(it);
  };
  // --- 시작 아이템 ---
  I('dsword', '도란의 검', '🗡', 'start', [], { hp: 70, ad: 8, lifesteal: 0.03 }, null, 350);
  I('dring', '도란의 반지', '💍', 'start', [], { hp: 60, ap: 15, mpRegen: 1 }, null, 350);
  I('dshield', '도란의 방패', '🛡', 'start', [], { hp: 100, armor: 6, hpRegen: 1.5 }, null, 350);
  // --- 기본 ---
  I('ad1', '롱소드', '⚔', 'basic', [], { ad: 10 });
  I('as1', '단검', '🔪', 'basic', [], { as: 0.15 });
  I('hp1', '루비 수정', '🔴', 'basic', [], { hp: 150 });
  I('ar1', '천 갑옷', '🧥', 'basic', [], { armor: 15 });
  I('ap1', '증폭의 책', '📖', 'basic', [], { ap: 20 });
  I('mp1', '사파이어 수정', '💎', 'basic', [], { mp: 200 });
  I('hr1', '재생의 구슬', '🌿', 'basic', [], { hpRegen: 2 });
  I('mr1', '마나 구슬', '🔷', 'basic', [], { mpRegen: 1.5 });
  I('ls1', '흡혈의 낫', '🩸', 'basic', [], { ad: 6, lifesteal: 0.05 });
  I('hs1', '치유의 보주', '💚', 'basic', [], { ap: 12, hsp: 0.1 });
  // --- 장화 ---
  I('boots1', '조잡한 장화', '👢', 'boots1', [], { ms: 25 }, null, 250);
  I('bArm', '강철 장화', '🥾', 'boots2', ['boots1'], { armor: 22, ms: 25 }, null, 550);
  I('bMag', '마법사의 신발', '🧙', 'boots2', ['boots1'], { ap: 28, ms: 25 }, null, 600);
  I('bAs', '광전사의 군화', '⚡', 'boots2', ['boots1'], { as: 0.25, ms: 25 }, null, 650);
  I('bSwift', '신속의 장화', '💨', 'boots2', ['boots1'], { ms: 45, slowRes: 0.2 }, null, 600);
  I('bMana', '마나 장화', '🔮', 'boots2', ['boots1'], { mp: 250, mpRegen: 2, ms: 25 }, null, 550);
  I('bRegen', '회복 장화', '🍃', 'boots2', ['boots1'], { hp: 120, hpRegen: 2.5, ms: 25 }, null, 550);
  I('bMerc', '수은 장화', '🧪', 'boots2', ['boots1'], { hp: 100, slowRes: 0.4, ms: 25 }, null, 600);
  // --- 서사 ---
  I('bfs', '대검', '🗡', 'epic', ['ad1', 'ad1'], { ad: 26 });
  I('rapid', '속사포', '🔫', 'epic', ['as1', 'as1'], { as: 0.35 });
  I('recurve', '휘어진 활', '🏹', 'epic', ['as1', 'ad1'], { as: 0.2, ad: 12, onHit: 12 }, '기본 공격 적중 시 추가 피해 12');
  I('bloodblade', '흡혈검', '🩸', 'epic', ['ls1', 'ad1'], { ad: 20, lifesteal: 0.1 });
  I('lastwhisper', '속삭임의 단검', '🥷', 'epic', ['ad1', 'ar1'], { ad: 16, armor: 10, armorPen: 0.12 });
  I('hunter', '사냥꾼의 칼날', '🪓', 'epic', ['ad1', 'as1'], { ad: 18, as: 0.12, ms: 20 });
  I('bruiser', '투사의 검', '🏴', 'epic', ['dsword', 'ad1'], { ad: 22, hp: 200, lifesteal: 0.05 });
  I('apstaff', '마법 지팡이', '🔮', 'epic', ['ap1', 'ap1'], { ap: 48 });
  I('apdring', '지식의 반지', '📿', 'epic', ['dring', 'ap1'], { ap: 42, hp: 140, mpRegen: 1.5 });
  I('apmana', '마도서', '📚', 'epic', ['ap1', 'mp1'], { ap: 30, mp: 300, mpRegen: 1.5 });
  I('spirit', '정령의 지팡이', '✨', 'epic', ['hs1', 'ap1'], { ap: 34, hsp: 0.2, hpRegen: 2 });
  I('giant', '거인의 허리띠', '💪', 'epic', ['hp1', 'hp1'], { hp: 420 });
  I('chain', '사슬 갑옷', '⛓', 'epic', ['ar1', 'ar1'], { armor: 42 });
  I('regen', '재생의 갑주', '🌳', 'epic', ['hr1', 'hp1'], { hp: 260, hpRegen: 5 });
  I('dshield2', '강화 방패', '🔰', 'epic', ['dshield', 'ar1'], { hp: 200, armor: 22, hpRegen: 2.5 });
  I('frostshard', '서리 송곳니', '❄', 'epic', ['as1', 'hp1'], { as: 0.2, hp: 180, onHitSlow: 0.2 }, '기본 공격 적중 시 1.2초간 적의 이동 속도 20% 감소');
  I('tear', '마력의 눈물', '💧', 'epic', ['mp1', 'mr1'], { mp: 450, mpRegen: 3.5 });
  // --- 전설 ---
  I('l_rage', '폭풍의 총', '⛈', 'legend', ['rapid', 'recurve'], { as: 0.55, ad: 14, onHit: 20 }, '기본 공격 적중 시 추가 피해 20');
  I('l_edge', '파멸의 대검', '☠', 'legend', ['bfs', 'lastwhisper'], { ad: 48, armor: 10, armorPen: 0.3 }, '약점 노출: 대상 방어력의 30%를 무시하고 피해를 줍니다');
  I('l_vamp', '피의 갈망', '🧛', 'legend', ['bloodblade', 'bfs'], { ad: 42, hp: 150, lifesteal: 0.18 }, '체력이 50% 이하이면 생명력 흡수 효과가 2배가 됩니다');
  I('l_wiz', '파멸의 마법봉', '🪄', 'legend', ['apstaff', 'apmana'], { ap: 80, mp: 350, mpRegen: 2, apMul: 0.2 }, '주문력이 추가로 20% 증가합니다');
  I('l_soul', '영혼 약탈자', '👻', 'legend', ['apstaff', 'apdring'], { ap: 70, hp: 300, omni: 0.12 }, '모든 피해(스킬 포함)의 12%를 체력으로 회복합니다 (미니언 대상은 1/3)');
  I('l_guard', '수호 천사', '😇', 'legend', ['chain', 'giant'], { armor: 45, hp: 450, lowShield: 1 }, '체력이 30% 이하가 되면 보호막(200 + 최대 체력의 12%)을 얻습니다 (재사용 60초)');
  I('l_thorn', '가시 갑옷', '🌵', 'legend', ['chain', 'dshield2'], { armor: 60, hp: 350, hpRegen: 3, thorns: 0.2 }, '피격 시 받은 피해의 20%를 공격자에게 되돌려줍니다');
  I('l_titan', '거인 학살자', '🦣', 'legend', ['bruiser', 'giant'], { ad: 38, hp: 520, lifesteal: 0.05, oocMs: 0.1 }, '5초 동안 전투하지 않으면 이동 속도가 10% 증가합니다');
  I('l_frost', '서리여왕의 활', '🥶', 'legend', ['frostshard', 'rapid'], { as: 0.45, ad: 16, hp: 250, onHitSlow: 0.3 }, '기본 공격 적중 시 1.2초간 적의 이동 속도 30% 감소');
  I('l_font', '생명의 샘', '⛲', 'legend', ['apstaff', 'regen'], { ap: 60, hp: 380, hpRegen: 5, hsp: 0.3 }, '보호막·회복 효과가 추가로 30% 증가합니다');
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
  if (s.armorPen) L.push('방어 관통 +' + pc(s.armorPen)); if (s.hsp) L.push('보호막·회복 효과 +' + pc(s.hsp)); if (s.slowRes) L.push('둔화 저항 +' + pc(s.slowRes));
  if (s.ms && !boots) L.push('이동 속도 +' + s.ms);
  if (it.passive) L.push('고유 효과 : ' + it.passive);
  if (boots) L.push('중복 불가 : 이동속도 +' + s.ms);
  return L;
}
