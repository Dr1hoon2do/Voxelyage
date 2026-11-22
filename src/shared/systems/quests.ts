/**
 * QuestSystem — 의뢰: 상인이 내놓는 의뢰 만들기, 수락, 진행(배달·현상금·탐험), 완료와 보상.
 * 의뢰는 상인(NPC)과 날짜로 결정되므로 같은 날 같은 상인은 같은 의뢰를 내놓는다.
 */
import { hash2 } from '../core/noise';
import { Item } from '../gameplay/content/itemIds';
import { ITEMS } from '../gameplay/items';
import { CrewMember } from '../entity/crewMember';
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

  accept(p: PlayerState, npcId: number, offerId: string): QuestResult {
    const npc = this.sim.entities.get(npcId);
    if (!(npc instanceof Npc) || !npc.merchant) return { ok: false, text: '의뢰를 받을 수 없다' };
    if (Math.hypot(npc.x - p.x, npc.z - p.z) > 6) return { ok: false, text: '너무 멀다' };
    const pr = this.sim.progress.of(p.id);
    if (pr.quests.length >= MAX_ACTIVE_QUESTS) return { ok: false, text: `의뢰는 ${MAX_ACTIVE_QUESTS}개까지만 받을 수 있다` };
    if (this.sim.reputation.refuses(p)) return { ok: false, text: '상인 길드가 당신을 믿지 않는다' };
    const q = this.offers(npc, p).find((o) => o.id === offerId);
    if (!q) return { ok: false, text: '그 의뢰는 이미 받았거나 없어졌다' };
    if (q.cargo) {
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
    const list = pr.quests.filter((q) => q.kind === 'delivery' && q.dest?.key === npc.key);
    if (!list.length) return { ok: false, text: '이 항구로 가는 배달이 없다' };
    let done = 0;
    for (const q of list) {
      if (!q.cargo || inv.count(q.cargo.item) < q.cargo.n) continue;
      inv.remove(q.cargo.item, q.cargo.n);
      this.complete(p, q);
      done++;
    }
    return done ? { ok: true, text: `배달 완료 ${done}건` } : { ok: false, text: '화물이 모자라다' };
  }

  /** 의뢰를 마친다: 보상 지급, 평판, 일지 */
  private complete(p: PlayerState, q: QuestData): void {
    const pr = this.sim.progress.of(p.id);
    pr.quests = pr.quests.filter((x) => x.id !== q.id);
    pr.doneQuests++;
    this.pay(p, q.reward.coins);
    this.sim.reputation.add(p.id, 'merchants', q.reward.rep, '의뢰 완료');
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
    if (!byPlayer || !(victim instanceof CrewMember) || victim.team !== 'pirate') return;
    const p = this.sim.players.find((q) => q.id === byPlayer);
    if (!p) return;
    const pr = this.sim.progress.of(byPlayer);
    for (const q of [...pr.quests]) {
      if (q.kind !== 'bounty' || !q.kills) continue;
      q.kills.done++;
      if (q.kills.done >= q.kills.need) this.complete(p, q);
      else this.sim.events.push(byPlayer, `${q.title}: ${q.kills.done}/${q.kills.need}`);
    }
  }
}
