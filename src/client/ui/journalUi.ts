/** 항해일지 화면: 탐험 지도, 진행 중인 의뢰, 평판, 항해일지 기록 */
import { FACTION_NAME, repTitle } from '../../shared/systems/reputation';
import { ITEMS } from '../../shared/gameplay/items';
import type { PlayerState } from '../../shared/player';
import type { Sim } from '../../shared/sim';
import { MapView } from './mapView';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

export interface JournalHandlers {
  abandon(questId: string): void;
  close(): void;
}

export class JournalUi {
  private readonly map: MapView;

  constructor(private readonly h: JournalHandlers) {
    this.map = new MapView($('mapCanvas') as HTMLCanvasElement);
    $('btnJournalClose').addEventListener('click', () => this.h.close());
    $('mapZoomIn').addEventListener('click', () => this.map.zoom(1));
    $('mapZoomOut').addEventListener('click', () => this.map.zoom(-1));
    $('jQuests').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button[data-quest]') as HTMLButtonElement | null;
      if (b) this.h.abandon(b.dataset.quest!);
    });
  }

  render(sim: Sim, p: PlayerState): void {
    this.map.draw(sim, p);
    const pr = sim.progress.of(p.id);
    $('jQuests').innerHTML = pr.quests.length
      ? pr.quests
          .map((q) => {
            const prog = q.kills ? ` · ${q.kills.done}/${q.kills.need}` : '';
            const cargo = q.cargo ? ` · 화물 ${ITEMS[q.cargo.item].name} ${q.cargo.n}개` : '';
            return `<div class="irow"><span class="nm"><b>${q.title}</b><small>${q.desc}${prog}${cargo} · 보상 ${q.reward.coins}냥</small></span><button class="mini warn" data-quest="${q.id}">포기</button></div>`;
          })
          .join('')
      : '<div class="iempty">받은 의뢰가 없다. 항구 상인에게서 받을 수 있다</div>';
    $('jRep').innerHTML = Object.entries(pr.rep)
      .map(([f, v]) => `<div class="irow"><span class="nm">${FACTION_NAME[f] ?? f}</span><span class="ms">${Math.round(v)} · ${repTitle(v)}</span></div>`)
      .join('');
    const day = (t: number) => `${Math.floor(t / sim.clock.dayLength) + 1}일차 ${String(Math.floor(((t % sim.clock.dayLength) / sim.clock.dayLength) * 24)).padStart(2, '0')}시`;
    $('jLog').innerHTML = pr.log.length ? [...pr.log].reverse().slice(0, 25).map((l) => `<div class="irow"><span class="nm"><small>${day(l.t)}</small> ${l.text}</span></div>`).join('') : '<div class="iempty">아직 기록이 없다</div>';
    $('jDone').textContent = `완료한 의뢰 ${pr.doneQuests}건 · 발견한 항구 ${Object.keys(pr.harbors).length}곳${pr.treasure ? ` · 보물: ${pr.treasure.hint}` : ''}`;
  }
}
