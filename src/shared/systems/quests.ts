/**
 * QuestSystem — 의뢰: 상인이 내놓는 의뢰 만들기, 수락, 진행(배달·현상금·탐험), 완료와 보상.
 * 의뢰는 상인(NPC)과 날짜로 결정되므로 같은 날 같은 상인은 같은 의뢰를 내놓는다.
 */
import { hash2 } from '../core/noise';
import { Item } from '../gameplay/content/itemIds';
import { ITEMS } from '../gameplay/items';
import { CrewMember } from '../entity/crewMember';
import { Monster } from '../entity/monster';
import { BOSS_OF, MONSTERS, monstersOf } from '../entity/monsterDefs';
import { landBiomeAt } from '../world/landBiomes';
import type { LivingEntity } from '../entity/livingEntity';
import { Npc } from '../npc/npc';
import type { PlayerState } from '../player';
import type { QuestData } from '../quests/quest';
import type { Sim } from '../sim';
import { harborName } from '../world/harborNames';

export const MAX_ACTIVE_QUESTS = 4;
const CARGOS: [number, number][] = [[Item.Salt, 10], [Item.Cloth, 4], [Item.Gunpowder, 10], [Item.DriedFruit, 10], [Item.Lamp, 3]];

export interface QuestResult {
  ok: boolean;
  text: string;
}

export class QuestSystem {
  constructor(private readonly sim: Sim) {}

  /** 이 상인이 오늘 내놓는 의뢰들 (이미 받은 것은 뺀다) */
  offers(npc: Npc, p: PlayerState): QuestData[] {
    const sim = this.sim;
    if (npc.kind === 'guildmaster') return this.guildOffers(npc, p);
    const day = sim.clock.day;
    const mine = sim.progress.of(p.id);
    const out: QuestData[] = [];
    const harbors = sim.gen
      .harborSites(npc.x - 1800, npc.z - 1800, npc.x + 1800, npc.z + 1800)
      .filter((h) => h.key !== npc.key && Math.hypot(h.x - npc.x, h.z - npc.z) > 200)
      .sort((a, b) => Math.hypot(a.x - npc.x, a.z - npc.z) - Math.hypot(b.x - npc.x, b.z - npc.z));
    const seed = sim.seed + npc.id * 17 + day * 131;
    const pick = (n: number) => (harbors.length ? harbors[Math.floor(hash2(n, seed, 3) * harbors.length)] : null);
    // 배달
    const d = pick(1);
    if (d) {
      const [item, n] = CARGOS[Math.floor(hash2(2, seed, 4) * CARGOS.length)];
      const dist = Math.hypot(d.x - npc.x, d.z - npc.z);
      const name = harborName(d.key);
      out.push({
        id: `q:${npc.id}:${day}:delivery`,
        kind: 'delivery',
        title: `${name}에 ${ITEMS[item].name} 배달`,
        desc: `${ITEMS[item].name} ${n}개를 ${name}의 상인에게 전해 주세요. (약 ${Math.round(dist)}m)`,
        reward: { coins: Math.round(45 + dist * 0.12), rep: 6 },
        cargo: { item, n },
        dest: { key: d.key, x: d.x, z: d.z, name },
      });
    }
    // 현상금
    const need = 2 + Math.floor(hash2(3, seed, 5) * 3);
    out.push({
      id: `q:${npc.id}:${day}:bounty`,
      kind: 'bounty',
      title: `해적 ${need}명 소탕`,
      desc: `바다를 어지럽히는 해적 선원을 ${need}명 쓰러뜨려 주세요.`,
      reward: { coins: 90 + need * 35, rep: 4 },
      kills: { need, done: 0 },
    });
    // 탐험
    const e = pick(4);
    if (e && (!d || e.key !== d.key || harbors.length < 2)) {
      const name = harborName(e.key);
      const dist = Math.hypot(e.x - npc.x, e.z - npc.z);
      out.push({
        id: `q:${npc.id}:${day}:explore`,
        kind: 'explore',
        title: `${name} 탐험`,
        desc: `${name}까지 가서 그곳이 어떤 곳인지 확인해 주세요. (약 ${Math.round(dist)}m)`,
        reward: { coins: Math.round(60 + dist * 0.09), rep: 3 },
        dest: { key: e.key, x: e.x, z: e.z, name },
      });
    }
    return out.filter((q) => !mine.quests.some((a) => a.id === q.id));
  }

  /** 길드 접수원이 오늘 내놓는 의뢰: 사냥, 재료 납품, 보스 토벌, 던전 탐험 (그 마을 바이옴에 맞춰) */
  private guildOffers(npc: Npc, p: PlayerState): QuestData[] {
    const sim = this.sim;
    const day = sim.clock.day;
    const mine = sim.progress.of(p.id);
    const biome = landBiomeAt(sim.seed, npc.x, npc.z);
    const seed = sim.seed + npc.id * 17 + day * 131;
    const out: QuestData[] = [];
    const mobs = monstersOf(biome);
    const m = mobs.length ? mobs[Math.floor(hash2(1, seed, 3) * mobs.length)] : null;
    if (m) {
      const need = 4 + Math.floor(hash2(2, seed, 3) * 5);
      out.push({
        id: `q:${npc.id}:${day}:hunt`, kind: 'hunt', faction: 'guild',
        title: `${m.name} ${need}마리 사냥`,
        desc: `마을 둘레를 어지럽히는 ${m.name}을(를) ${need}마리 쓰러뜨려 주세요.`,
        reward: { coins: Math.round(25 + m.hp * need * 0.45), rep: 3 },
        kills: { need, done: 0, kind: m.id },
      });
      const item = m.drops[0][0];
      const n = 3 + Math.floor(hash2(3, seed, 3) * 4);
      out.push({
        id: `q:${npc.id}:${day}:gather`, kind: 'gather', faction: 'guild',
        title: `${ITEMS[item].name} ${n}개 납품`,
        desc: `${ITEMS[item].name} ${n}개를 길드에 가져다 주세요.`,
        reward: { coins: Math.round(20 + (ITEMS[item].value ?? 1) * n * 1.8), rep: 2 },
        cargo: { item, n },
      });
    }
    const boss = MONSTERS[BOSS_OF[biome]];
    out.push({
      id: `q:${npc.id}:${day}:slay`, kind: 'slay', faction: 'guild',
      title: `${boss.name} 토벌`,
      desc: `이 지역 어딘가 둥지에 사는 ${boss.name}을(를) 쓰러뜨려 주세요. 단단히 준비하고 가세요.`,
      reward: { coins: Math.round(boss.hp * 0.8), rep: 12 },
      kills: { need: 1, done: 0, kind: boss.id },
    });
    const d = sim.gen
      .sites('dungeon', npc.x - 1500, npc.z - 1500, npc.x + 1500, npc.z + 1500)
      .sort((a, b) => Math.hypot(a.x - npc.x, a.z - npc.z) - Math.hypot(b.x - npc.x, b.z - npc.z))[0];
    if (d) {
      const dist = Math.hypot(d.x - npc.x, d.z - npc.z);
      out.push({
        id: `q:${npc.id}:${day}:explore`, kind: 'explore', faction: 'guild',
        title: '폐허 탐험',
        desc: `가까운 폐허를 찾아가 안을 살펴봐 주세요. (약 ${Math.round(dist)}m)`,
        reward: { coins: Math.round(50 + dist * 0.15), rep: 4 },
        dest: { key: d.key, x: d.x, z: d.z, name: '폐허' },
      });
    }
    return out.filter((q) => !mine.quests.some((a) => a.id === q.id));
  }

  accept(p: PlayerState, npcId: number, offerId: string): QuestResult {
    const npc = this.sim.entities.get(npcId);
    if (!(npc instanceof Npc) || !npc.merchant) return { ok: false, text: '의뢰를 받을 수 없다' };
    if (Math.hypot(npc.x - p.x, npc.z - p.z) > 6) return { ok: false, text: '너무 멀다' };
    const pr = this.sim.progress.of(p.id);
    if (pr.quests.length >= MAX_ACTIVE_QUESTS) return { ok: false, text: `의뢰는 ${MAX_ACTIVE_QUESTS}개까지만 받을 수 있다` };
    if (this.sim.reputation.refuses(p, npc.def.faction)) return { ok: false, text: '길드가 당신을 믿지 않는다' };
    const q = this.offers(npc, p).find((o) => o.id === offerId);
    if (!q) return { ok: false, text: '그 의뢰는 이미 받았거나 없어졌다' };
    if (q.kind === 'delivery' && q.cargo) {
      const inv = this.sim.inventoryOf(p);
      if (!inv.addAll([[q.cargo.item, q.cargo.n]])) return { ok: false, text: '화물을 실을 자리가 없다' };
    }
    pr.quests.push(q);
    this.sim.progress.log(p.id, `의뢰를 받았다: ${q.title}`);
    return { ok: true, text: `의뢰 수락: ${q.title}` };
  }

  abandon(p: PlayerState, questId: string): QuestResult {
    const pr = this.sim.progress.of(p.id);
    const i = pr.quests.findIndex((q) => q.id === questId);
    if (i < 0) return { ok: false, text: '그런 의뢰가 없다' };
    const [q] = pr.quests.splice(i, 1);
    this.sim.progress.log(p.id, `의뢰를 포기했다: ${q.title}`);
    return { ok: true, text: '의뢰를 포기했다' };
  }

  /** 이 항구의 상인에게 배달할 화물이 있으면 전하고 보상을 받는다 */
  turnIn(p: PlayerState, npcId: number): QuestResult {
    const npc = this.sim.entities.get(npcId);
    if (!(npc instanceof Npc)) return { ok: false, text: '전할 상대가 없다' };
    const pr = this.sim.progress.of(p.id);
    const inv = this.sim.inventoryOf(p);
    const guild = npc.kind === 'guildmaster';
    const list = pr.quests.filter((q) => (guild ? q.kind === 'gather' : q.kind === 'delivery' && q.dest?.key === npc.key));
    if (!list.length) return { ok: false, text: guild ? '납품할 의뢰가 없다' : '이 항구로 가는 배달이 없다' };
    let done = 0;
    for (const q of list) {
      if (!q.cargo || inv.count(q.cargo.item) < q.cargo.n) continue;
      inv.remove(q.cargo.item, q.cargo.n);
      this.complete(p, q);
      done++;
    }
    return done ? { ok: true, text: `${guild ? '납품' : '배달'} 완료 ${done}건` } : { ok: false, text: guild ? '재료가 모자라다' : '화물이 모자라다' };
  }

  /** 의뢰를 마친다: 보상 지급, 평판, 일지 */
  private complete(p: PlayerState, q: QuestData): void {
    const pr = this.sim.progress.of(p.id);
    pr.quests = pr.quests.filter((x) => x.id !== q.id);
    pr.doneQuests++;
    this.pay(p, q.reward.coins);
    this.sim.reputation.add(p.id, q.faction ?? 'merchants', q.reward.rep, '의뢰 완료');
    this.sim.progress.log(p.id, `의뢰 완료: ${q.title} (+${q.reward.coins}냥)`);
    this.sim.events.push(p.id, `의뢰 완료: ${q.title} (+${q.reward.coins}냥)`, 'good');
  }

  private pay(p: PlayerState, coins: number): void {
    const inv = this.sim.inventoryOf(p);
    const got = inv.add(Item.Coin, coins);
    if (got < coins) this.sim.spawnDrop(Item.Coin, coins - got, p.x, p.y + 1, p.z, 0.2, 1.5, 0.2);
  }

  /** 가까이 가서 확인한 곳이 탐험 의뢰의 목적지면 완료 */
  checkExplore(p: PlayerState): void {
    const pr = this.sim.progress.of(p.id);
    for (const q of [...pr.quests]) {
      if (q.kind !== 'explore' || !q.dest) continue;
      if (Math.hypot(q.dest.x - p.x, q.dest.z - p.z) < 75) this.complete(p, q);
    }
  }

  /** 누가 죽었을 때: 현상금 의뢰의 진행 */
  onKill(victim: LivingEntity, byPlayer: number): void {
    if (!byPlayer) return;
    const pirate = victim instanceof CrewMember && victim.team === 'pirate';
    const mob = victim instanceof Monster ? victim.def.id : '';
    if (!pirate && !mob) return;
    const p = this.sim.players.find((q) => q.id === byPlayer);
    if (!p) return;
    const pr = this.sim.progress.of(byPlayer);
    for (const q of [...pr.quests]) {
      if (!q.kills || (pirate ? q.kind !== 'bounty' : (q.kind !== 'hunt' && q.kind !== 'slay') || q.kills.kind !== mob)) continue;
      q.kills.done++;
      if (q.kills.done >= q.kills.need) this.complete(p, q);
      else this.sim.events.push(byPlayer, `${q.title}: ${q.kills.done}/${q.kills.need}`);
    }
  }
}
