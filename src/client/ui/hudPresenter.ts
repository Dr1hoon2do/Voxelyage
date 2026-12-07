/**
 * HUD 에 보여 줄 값을 게임 상태에서 만들어 Hud 에 넘긴다 (상태, 배 패널, 액션바).
 * Hud 는 화면 요소만 다루고, 무엇을 보일지는 여기서 정한다.
 */
import { CONFIG } from '../../shared/core/config';
import { headingOf } from '../../shared/core/math3d';
import { ITEMS, Item, type Inventory } from '../../shared/gameplay/items';
import { formatAmount } from '../../shared/gameplay/units';
import { bearingOf } from '../../shared/systems/compass';
import { sailForce } from '../../shared/ships/sail';
import { restTrim } from '../../shared/ships/sailRig';
import type { PlayerState } from '../../shared/player';
import type { Sim } from '../../shared/sim';
import type { Hud } from './hud';
import { hotbarCells } from './hotbarUi';
import { toolIconOpts } from './itemIconUi';

const SAIL_TMP = new Float64Array(2);

export class HudPresenter {
  private hotSig = '';
  private t = 0;
  private hasCompass = false;

  constructor(private readonly hud: Hud) {}

  /** 슬롯을 다음 갱신 때 다시 그린다 */
  invalidateHotbar(): void {
    this.hotSig = '';
  }

  /** 아래 가운데 액션바 8칸과 왼손 칸 */
  syncHotbar(sim: Sim, inv: Inventory): void {
    const { main, off } = hotbarCells(inv, 'hot', undefined, (k) => toolIconOpts(sim, k));
    const sig = `${main}|${off}`;
    if (sig === this.hotSig) return;
    this.hotSig = sig;
    this.hud.setHotbar(main, off);
  }

  /** 가까운 바닥 아이템 목록 (눌러서 줍는다) */
  updatePickHint(sim: Sim, p: PlayerState, playing: boolean, _touch: boolean): void {
    if (!playing || p.mounted) {
      this.hud.setPickList([]);
      return;
    }
    const inv = sim.inventoryOf(p);
    const list = sim.dropSystem.nearby(p).map(({ drop }) => ({ id: drop.id, item: drop.item, name: ITEMS[drop.item]?.name ?? '아이템', amount: formatAmount(drop.item, drop.n), hex: ITEMS[drop.item]?.hex ?? 0x888888 }));
    void inv;
    this.hud.setPickList(list);
    this.hud.setPick('', _touch);
  }

  /** 상태줄·가방 무게·핫바·배 패널 (0.1초에 한 번) */
  update(now: number, sim: Sim, p: PlayerState, showHeel: boolean): void {
    this.hud.setCompass(this.hasCompass ? bearingOf(p.yaw) : null); // 방향은 매 프레임 따라간다
    if (now - this.t < 100) return;
    this.t = now;
    const mounted = p.mounted ? sim.getShip(p.mounted) : undefined;
    const cship = sim.crew.shipOf(p);
    const ncrew = cship ? sim.crew.crewOf(cship.id).length : 0;
    if (cship && ncrew) {
      const o = sim.crew.ordersOf(cship.id);
      this.hud.setCrewBar(ncrew, cship.sailGroups.some((g) => g.set > 0.3), !!sim.anchorSystem.anchorOf(cship.id), o.rowing !== 'off', !!o.goto, o.fire);
    } else this.hud.setCrewBar(0, false, false, false, false);
    this.hud.setVitals(p.health / CONFIG.vitals.maxHealth, p.stamina / CONFIG.vitals.maxStamina, p.breath, p.exhausted, p.headUnder);
    this.hud.setNeeds(p.hunger, p.thirst);
    const regen = p.hunger > 0.3 && p.thirst > 0.3 && p.stamina > 10 && p.health < CONFIG.vitals.maxHealth ? (p.hunger > 0.8 ? 2 : 1) : 0; // 시스템의 회복 조건과 같다 (vitals)
    this.hud.setEffects(p.saltStage, p.exhausted, regen, p.wetT > 0 ? (p.inWater ? 2 : 1) : 0);
    this.hud.setJumpMode(!!mounted || !!p.rope || !!p.oar);
    const inv = sim.inventoryOf(p);
    this.hud.setLoad(inv.overloadTier());
    this.hasCompass = inv.count(Item.Compass) > 0;
    this.syncHotbar(sim, inv);
    const rigged = mounted ?? (p.rope ? sim.getShip(p.rope) : undefined);
    if (!rigged) {
      this.hud.setShip(false);
      return;
    }
    const w = sim.wind();
    const h = headingOf(rigged.q);
    const fx = -Math.sin(h), fz = -Math.cos(h);
    const rx = Math.cos(h), rz = -Math.sin(h);
    // 화살표: 플레이어가 바라보는 방향 기준으로 바람이 '오는 쪽'을 가리킨다 (위 = 정면에서 불어옴)
    const vx = -Math.sin(p.yaw), vz = -Math.cos(p.yaw);
    const wr = Math.atan2(-(w.x * Math.cos(p.yaw) - w.z * Math.sin(p.yaw)), -(w.x * vx + w.z * vz));
    const grp = p.rope ? rigged.sailGroupById(p.ropeGroup) : undefined; // 줄을 잡았으면 그 돛, 아니면 배 전체 값
    // 지금 돛 각도로 받는 앞쪽 힘을, 가장 잘 받는 경우(약 0.8·k·V²)에 견준 효율
    const sp = sim.windSpeed();
    sailForce(CONFIG.ship.sail, 1, 1, grp?.trim ?? rigged.sailTrim, w.x * sp, w.z * sp, rigged.vx, rigged.vz, fx, fz, rx, rz, SAIL_TMP);
    const eff = Math.max(0, Math.min(1, (SAIL_TMP[0] * fx + SAIL_TMP[1] * fz) / (CONFIG.ship.sail.k * sp * sp * 0.8)));
    const heel = showHeel ? (Math.acos(Math.max(-1, Math.min(1, rigged.R[4]))) * 180) / Math.PI : null;
    const anchor = sim.anchorSystem.anchorOf(rigged.id);
    const anchorText = anchor ? (anchor.hoisting ? '닻 감는 중' : '닻 내림') : null;
    this.hud.setShip(true, grp?.set ?? rigged.sailSet, eff, wr, ((grp ?? rigged.sailGroups[0]) ? (grp?.trim ?? rigged.sailTrim) - restTrim((grp ?? rigged.sailGroups[0]).axis) : 0), rigged.steer, rigged.rudders.length > 0, heel, anchorText);
  }
}
