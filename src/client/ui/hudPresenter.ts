/**
 * HUD 에 보여 줄 값을 게임 상태에서 만들어 Hud 에 넘긴다 (조준 설명, 상태, 배 패널, 핫바).
 * Hud 는 화면 요소만 다루고, 무엇을 보일지는 여기서 정한다.
 */
import { BLOCK_INFO } from '../../shared/world/blocks';
import { CONFIG } from '../../shared/core/config';
import { headingOf } from '../../shared/core/math3d';
import { ITEMS, type Inventory } from '../../shared/gameplay/items';
import { shortLabel } from '../../shared/gameplay/freshness';
import { formatAmount, isWeightUnit } from '../../shared/gameplay/units';
import { MATERIAL, SWING_TIME, damagePerSwing, type BlockTag } from '../../shared/world/materials';
import { sailForce } from '../../shared/ships/sail';
import { restTrim } from '../../shared/ships/sailRig';
import type { PlayerState } from '../../shared/player';
import type { Sim, Target } from '../../shared/sim';
import { fmtTime } from '../util';
import { WEATHER_NAME } from '../../shared/systems/weather';
import type { Hud } from './hud';

const KNOTS = 1.944;
const TAG_NAME: Record<BlockTag, string> = { wood: '목재', stone: '돌', soil: '흙', plant: '식물', cloth: '천', misc: '기타' };
const SAIL_TMP = new Float64Array(2);

/** 조준한 블록 설명: 이름, 누적 피해, 분류와 지금 도구로 남은 타격 횟수 (경도 이하라 상처도 못 내면 못 부순다고 알린다) */
export function describeTarget(sim: Sim, p: PlayerState, t: Target, inv: Inventory, dmg: number, touch: boolean): string {
  const hint = sim.useHint(p, t);
  if (hint) return hint.replace('{사용}', touch ? '놓기' : '우클릭');
  if (t.kind === 'entity') return sim.entities.get(t.entity!)?.describe(sim) ?? '';
  const m = MATERIAL[t.id];
  const name = BLOCK_INFO[t.id].name;
  if (!m) return name;
  const tool = inv.tool();
  const per = damagePerSwing(t.id, tool.cls, tool.quality, t.kind === 'ship');
  const hurt = dmg > 0.005 ? ` · 피해 ${Math.round(dmg * 100)}%` : '';
  if (per <= 0) return `${name}${hurt}\n${TAG_NAME[m.tag]} · 이 도구로는 상처도 못 낸다`;
  const swings = Math.ceil((1 - Math.min(1, dmg)) / per - 1e-6);
  const left = swings * SWING_TIME[tool.cls];
  return `${name}${hurt}\n${TAG_NAME[m.tag]} · ${left < 36000 ? `남은 타격 ${swings}회 (약 ${fmtTime(left)})` : '사실상 불가능'}`;
}

export class HudPresenter {
  private hotSig = '';
  private t = 0;

  constructor(private readonly hud: Hud) {}

  /** 슬롯을 다음 갱신 때 다시 그린다 */
  invalidateHotbar(): void {
    this.hotSig = '';
  }

  /** 오른쪽 세로 3칸 */
  syncHotbar(inv: Inventory): void {
    const S = inv.slots;
    const two = inv.twoHandSlot();
    const hour = inv.clock?.hourStamp ?? null;
    const info = (key: number) => {
      if (key <= 0) return { name: '', hex: 0, item: 0, amount: '', bar: null as number | null };
      const d = ITEMS[key];
      const ml = inv.store.get(key)?.fluid?.ml;
      return { name: shortLabel(key, hour), hex: d.hex, item: key, amount: ml && ml >= 1 ? `${Math.round(ml)}ml` : inv.count(key) > 1 || isWeightUnit(key) ? formatAmount(key, inv.count(key)) : '', bar: inv.store.durabilityRatio(key) };
    };
    // 화면에는 등에 건 도구 칸만 둔다 (손에 든 것은 가방 화면에서 바꾼다)
    const slots: { slot: 'left' | 'right' | 'back'; label: string }[] = [{ slot: 'back', label: '등' }];
    const entries = slots.map(({ slot, label }) => {
      const raw = S[slot];
      const key = raw === -1 ? S[slot === 'left' ? 'right' : 'left'] : raw;
      return { slot, label, ...info(key), on: slot !== 'back' && (two ? raw > 0 : inv.active === slot), two: raw === -1 };
    });
    const sig = entries.map((e) => `${e.slot}|${e.name}|${e.amount}|${e.on}|${e.two}|${Math.round((e.bar ?? 0) * 100)}`).join(';') + `|${hour}`;
    if (sig === this.hotSig) return;
    this.hotSig = sig;
    this.hud.setSlots(entries);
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
    if (now - this.t < 100) return;
    this.t = now;
    const onShip = sim.getShip(p.mounted || p.groundShip);
    const mounted = p.mounted ? sim.getShip(p.mounted) : undefined;
    const speed = onShip ? onShip.speed : Math.hypot(p.vx, p.vz);
    this.hud.setStatus(speed * KNOTS, p.yaw, p.x, p.y, p.z);
    const cship = sim.crew.shipOf(p);
    const ncrew = cship ? sim.crew.crewOf(cship.id).length : 0;
    if (cship && ncrew) {
      const o = sim.crew.ordersOf(cship.id);
      this.hud.setCrewBar(ncrew, cship.sailGroups.some((g) => g.set > 0.3), !!sim.anchorSystem.anchorOf(cship.id), o.rowing !== 'off', !!o.goto, o.fire);
    } else this.hud.setCrewBar(0, false, false, false, false);
    this.hud.setVitals(p.health / CONFIG.vitals.maxHealth, p.stamina / CONFIG.vitals.maxStamina, p.breath, p.exhausted, p.headUnder);
    this.hud.setNeeds(p.hunger, p.thirst);
    this.hud.setClock(`${sim.clock.label()} · ${WEATHER_NAME[sim.weather.kind()]}${p.saltStage > 0 ? ` · 바닷물 갈증 ${p.saltStage}단계` : ''}`);
    this.hud.setJumpMode(!!mounted || !!p.rope || !!p.oar);
    const inv = sim.inventoryOf(p);
    const wgt = inv.effectiveWeight();
    this.hud.setWeight(`짐 ${wgt.toFixed(1)} / ${inv.carryLimit()} kg · 속도 ${Math.round(inv.speedMul() * 100)}%`, inv.overloadTier() > 0);
    const job = sim.crafting.jobOf(p);
    this.hud.setCraft(job ? job.name : null, job ? job.t / job.total : 0);
    this.syncHotbar(inv);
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
