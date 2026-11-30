import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';
import { Block } from '../src/shared/world/blocks';
import { applyCommand } from '../src/shared/protocol';
import { CONFIG } from '../src/shared/core/config';
import { TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';

function world(creative: boolean) {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 2, creative });
  const p = sim.startNewGame();
  return { sim, p };
}

describe('크리에이티브 모드', () => {
  it('서바이벌에서는 크리에이티브 명령이 거절된다', () => {
    const { sim, p } = world(false);
    expect(applyCommand(sim, p, { type: 'creative', action: 'give', item: Item.Plank, n: 5 }).ok).toBe(false);
    expect(sim.inventoryOf(p).count(Item.Plank)).toBe(0);
  });

  it('아이템을 받을 수 있고, 무게 제한이 없다', () => {
    const { sim, p } = world(true);
    const inv = sim.inventoryOf(p);
    expect(applyCommand(sim, p, { type: 'creative', action: 'give', item: Item.Stone, n: 999 }).ok).toBe(true);
    expect(inv.count(Item.Stone)).toBe(999);
    expect(inv.overloadTier()).toBe(0);
    expect(applyCommand(sim, p, { type: 'creative', action: 'give', item: Item.Axe, n: 1 }).ok).toBe(true);
    expect(inv.count(Item.Axe)).toBe(1); // 도구는 기본 부품으로 만들어 준다
  });

  it('다치지 않고 허기, 갈증, 기력이 줄지 않는다', () => {
    const { sim, p } = world(true);
    sim.vitals.damage(p, 50, '시험');
    expect(p.health).toBe(CONFIG.vitals.maxHealth);
    p.hunger = 0.2;
    p.stamina = 1;
    sim.tick(TICK_DT, [emptyInput()]);
    expect(p.hunger).toBe(1);
    expect(p.stamina).toBe(CONFIG.vitals.maxStamina);
  });

  it('블록을 한 번에 캐고 아이템이 떨어지지 않으며, 놓아도 아이템이 줄지 않는다', () => {
    const { sim, p } = world(true);
    const x = Math.floor(p.x) + 2, y = Math.floor(p.y), z = Math.floor(p.z);
    sim.world.setBlock(x, y, z, Block.Stone);
    const t = { kind: 'world' as const, id: Block.Stone, x, y, z, nx: -1, ny: 0, nz: 0, dist: 1 };
    sim.swingHit(p, t);
    expect(sim.world.getBlock(x, y, z)).toBe(Block.Air);
    expect(sim.drops.length).toBe(0);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Plank, 1);
    inv.held = Item.Plank;
    const target = { kind: 'world' as const, id: Block.Grass, x, y: y - 1, z, nx: 0, ny: 1, nz: 0, dist: 1 };
    expect(sim.placeHeld(p, target)).toBe('ok');
    expect(inv.count(Item.Plank)).toBe(1);
  });

  it('시간과 날씨를 바꿀 수 있다', () => {
    const { sim, p } = world(true);
    applyCommand(sim, p, { type: 'creative', action: 'time', hour: 22 });
    expect(Math.floor(sim.clock.hour)).toBe(22);
    applyCommand(sim, p, { type: 'creative', action: 'weather', kind: 'storm' });
    expect(sim.weather.kind()).toBe('storm');
    applyCommand(sim, p, { type: 'creative', action: 'weather', kind: 'auto' });
    expect(sim.weatherOverride).toBeNull();
  });

  it('저장하고 불러와도 크리에이티브 세계다', () => {
    const { sim } = world(true);
    const back = Sim.restore(structuredClone(sim.snapshot()), { autoGenerate: true });
    expect(back.creative).toBe(true);
    expect(world(false).sim.snapshot().creative).toBeUndefined();
  });

  it('처음부터 날아서 시작한다', () => {
    expect(world(true).p.fly).toBe(true);
    expect(world(false).p.fly).toBe(false);
  });
});
