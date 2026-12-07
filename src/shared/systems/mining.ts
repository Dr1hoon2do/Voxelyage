/**
 * 블록 캐기: 도구와 재질에 따른 일(피해)을 가하고, 부서지면 재료를 떨어뜨리고 구조 붕괴를 일으킨다.
 */
import { Block, isLogBlock } from '../world/blocks';
import { CONFIG } from '../core/config';
import { reduceDamage } from '../world/damage';
import { MATERIAL, SWING_TIME, damagePerSwing, toolDamage, type BlockTag } from '../world/materials';
import type { SkillId } from '../skills/skillDefs';
import { ITEMS } from '../gameplay/items';
import type { PlayerState } from '../player';
import type { Sim, Target } from '../sim';

/** 블록 분류별로 쌓이는 숙련 분야 */
const WORK_SKILL: Partial<Record<BlockTag, SkillId>> = { wood: 'woodcutting', stone: 'mining', soil: 'digging', plant: 'gathering' };

export class MiningSystem {
  constructor(private readonly sim: Sim) {}

  /**
   * 조준한 블록을 한 번 내려친다 (공격 모션의 타격 순간에 호출). 피해는 도구 머리 피해 → 강도 → 경도 → 체력 순서로 계산한다 (damage.ts).
   * 쿨다운 중이면 아무 일도 일어나지 않는다. 피해는 블록에 저장되어 중간에 멈춰도 사라지지 않는다.
   * 1 이 되면 부서져 재료가 바닥에 떨어진다. 경도 이하의 피해라 상처도 못 내면 blocked 로 알린다.
   */
  swingHit(p: PlayerState, t: Target, strength = 1): { ok: boolean; damage: number; perSwing: number; broken: boolean; blocked: boolean } {
    const inv = this.sim.inventoryOf(p);
    const tool = inv.tool();
    const dur = SWING_TIME[tool.cls];
    if (p.swingCd > 0.05) return { ok: false, damage: 0, perSwing: 0, broken: false, blocked: false };
    p.swingCd = dur;
    if (t.kind === 'entity') return { ok: false, damage: 0, perSwing: 0, broken: false, blocked: false }; // 엔티티를 치는 것은 전투 시스템이 맡는다
    const r = this.applyWork(p, t, strength);
    return { ok: true, damage: r.damage, perSwing: r.perSwing, broken: r.broken, blocked: r.blocked };
  }

  /**
   * 접속자 화면용: 이 타격으로 쌓일 피해를 복제 세계에 미리 보여 준다 (균열과 진행 막대). 부수는 것은 호스트가 하므로 0.95 에서 멈춘다.
   */
  previewSwing(p: PlayerState, t: Target): void {
    if (t.kind === 'entity') return;
    const body = t.kind === 'ship' ? t.ship!.body : this.sim.world;
    const id = body.getBlock(t.x, t.y, t.z);
    if (!MATERIAL[id]) return;
    const tool = this.sim.inventoryOf(p).tool();
    const per = this.sim.creative ? 1 : damagePerSwing(id, tool.cls, tool.quality, t.kind === 'ship', tool.damage);
    if (per <= 0) return;
    const cur = body.getDamage(t.x, t.y, t.z);
    const add = Math.min(0.95, cur + per) - cur;
    if (add > 0) body.addDamage(t.x, t.y, t.z, add);
  }

  /** 연속으로 dt 초 동안 일을 하는 방식 (스윙이 없는 곳에서 쓴다: 테스트, 자동화). 타격 한 번을 휘두르는 시간으로 나눠 비례시킨다 */
  workTarget(p: PlayerState, t: Target, dt: number): { damage: number; rate: number; broken: boolean; blocked: boolean } {
    const tool = this.sim.inventoryOf(p).tool();
    const r = this.applyWork(p, t, Math.min(dt, 0.1) / SWING_TIME[tool.cls]);
    return { damage: r.damage, rate: r.perSwing / SWING_TIME[tool.cls], broken: r.broken, blocked: r.blocked };
  }

  /** 도구가 주는 피해를 hits 번 분량(보통 1) 가한다 */
  private applyWork(p: PlayerState, t: Target, hits: number): { damage: number; perSwing: number; broken: boolean; blocked: boolean } {
    const inv = this.sim.inventoryOf(p);
    const body = t.kind === 'ship' ? t.ship!.body : this.sim.world;
    const id = body.getBlock(t.x, t.y, t.z);
    if (!MATERIAL[id]) return { damage: 0, perSwing: 0, broken: false, blocked: false };
    if (this.sim.creative) {
      // 크리에이티브: 한 번에 캐지고 도구는 닳지 않는다
      const r = this.hurt(t, 1, p);
      return { damage: 0, perSwing: 1, broken: r.broken, blocked: false };
    }
    const tool = inv.tool();
    const skill = WORK_SKILL[MATERIAL[id]!.tag];
    const per = damagePerSwing(id, tool.cls, tool.quality, t.kind === 'ship', tool.damage) * (skill ? this.sim.skills.mul(p, skill) : 1); // 구조물(선박·잔해)은 강도가 낮다
    // 도구도 같은 피해를 받는다: 계산 전 피해가 도구의 강도와 경도로 줄어든 만큼 닳는다 (상처도 못 낸 타격도 마찬가지)
    if (tool.instance) this.wearTool(p, tool.instance, toolDamage(tool.cls, MATERIAL[id]!.tag, tool.quality, tool.damage) * hits);
    if (per <= 0) return { damage: body.getDamage(t.x, t.y, t.z), perSwing: 0, broken: false, blocked: true };
    const r = this.hurt(t, per * hits, p);
    if (skill) this.sim.skills.gain(p, skill, hits);
    return { damage: r.damage, perSwing: per, broken: r.broken, blocked: false };
  }

  /** 도구가 닳는다. 내구도가 다하면 부서져 사라진다 */
  wearTool(p: PlayerState, inst: { key: number; durability: number; strength: number; hardness: number }, raw: number): void {
    const wear = reduceDamage(raw, inst.strength, inst.hardness) * CONFIG.tools.wearScale;
    if (wear <= 0) return;
    inst.durability -= wear;
    if (inst.durability > 0) return;
    const inv = this.sim.inventoryOf(p);
    const name = ITEMS[inst.key]?.name ?? '도구';
    inv.destroy(inst.key);
    this.sim.events.push(p.id, `${name}이(가) 부서졌다`, 'bad');
  }

  /**
   * 블록에 피해 비율(0~1)을 더한다. 누적 피해 단계마다 나오는 아이템(stepDrops)을 떨어뜨리고, 1 이 되면 부순다.
   * 채굴, 폭발처럼 피해를 주는 곳이 모두 이 함수를 지난다.
   */
  hurt(t: Target, fraction: number, by?: PlayerState): { damage: number; broken: boolean } {
    const body = t.kind === 'ship' ? t.ship!.body : this.sim.world;
    const id = body.getBlock(t.x, t.y, t.z);
    const m = MATERIAL[id];
    if (!m || fraction <= 0) return { damage: body.getDamage(t.x, t.y, t.z), broken: false };
    const before = body.getDamage(t.x, t.y, t.z);
    const after = body.addDamage(t.x, t.y, t.z, fraction);
    for (const s of m.stepDrops ?? []) {
      if (s.natural && (t.kind === 'ship' || this.sim.world.placed.has(`${t.x},${t.y},${t.z}`))) continue; // 놓은 블록에서는 안 나온다
      const n = Math.floor(Math.min(after, 1) / s.step + 1e-6) - Math.floor(before / s.step + 1e-6);
      if (n > 0) this.sim.dropSystem.spawnItemAt(s.item, s.n * n, t.kind === 'ship' ? t.ship : undefined, t.x, t.y, t.z);
    }
    if (after < 1) return { damage: after, broken: false };
    this.breakTarget(t, by); // 재료는 부서진 자리에 더미로 떨어진다
    return { damage: 0, broken: true };
  }

  /**
   * 블록을 캔다. 캔 블록 id 를 돌려준다 (실패하면 0).
   * 월드의 구조 블록이면 지탱을 잃은 부분이 떨어져 나가고(맞은 면이 향한 쪽으로 쓰러진다. 위·아래 면이면 by 반대쪽),
   * 선박 블록이면 몸체가 둘로 갈라질 수 있다.
   */
  breakTarget(t: Target, by?: PlayerState): number {
    const w = t.kind === 'ship' ? t.ship!.body : this.sim.world;
    const id = w.getBlock(t.x, t.y, t.z);
    if (id <= 0) return 0;
    if (!w.setBlock(t.x, t.y, t.z, Block.Air)) return 0;
    this.sim.dropSystem.spawnYield(id, t.kind === 'ship' ? t.ship : undefined, t.x, t.y, t.z);
    if (by && MATERIAL[id]?.tag === 'plant' && this.sim.skills.roll(by, 'gathering', 0.05)) this.sim.dropSystem.spawnYield(id, undefined, t.x, t.y, t.z); // 채집 숙련: 두 배
    // 겹쳐 자란 풀은 아래 칸을 자르면 위 칸도 함께 부서진다 (사탕수수처럼)
    if (id === Block.TallGrass && w.getBlock(t.x, t.y + 1, t.z) === Block.TallGrass) this.breakTarget({ ...t, y: t.y + 1 }, by);
    if (t.kind === 'ship') this.sim.collapse.splitShip(t.ship!);
    else {
      if (by) this.sim.treasure.onDig(by, t.x, t.y, t.z);
      // 도끼로 낸 쪽(맞은 면이 향한 쪽)으로 쓰러진다. 위·아래 면이면 플레이어 반대쪽
      const side = t.nx !== 0 || t.nz !== 0 ? { x: t.nx !== 0 ? Math.sign(t.nx) : 0, z: t.nx !== 0 ? 0 : Math.sign(t.nz) } : null;
      this.sim.collapse.afterWorldRemoval(t.x, t.y, t.z, side ?? (by ? this.sim.collapse.cardinal(t.x + 0.5 - by.x, t.z + 0.5 - by.z) : this.sim.collapse.cardinal(1, 0)));
      if (isLogBlock(id)) this.sim.collapse.reactivateLying(t.x, t.y, t.z);
    }
    return id;
  }
}
