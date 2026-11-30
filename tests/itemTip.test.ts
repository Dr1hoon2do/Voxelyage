import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';
import { itemTip, cellWeight } from '../src/client/ui/itemInfo';

function setup() {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 2 });
  const p = sim.startNewGame();
  return { sim, inv: sim.inventoryOf(p) };
}

describe('아이템 설명(툴팁)', () => {
  it('블록과 재료는 이름, 개수, 무게 세 줄뿐이다 (가격, 얻는 곳, 쓰임 없음)', () => {
    const { sim } = setup();
    const lines = itemTip(sim, Item.Plank, 3).split('\n');
    expect(lines).toEqual(['판자', '개수 ×3', `무게 ${3 * 18}kg (개당 18kg)`]);
    expect(itemTip(sim, Item.Flint, 1).split('\n')).toHaveLength(3);
    expect(itemTip(sim, Item.Plank, 3)).not.toMatch(/냥|얻는 곳|쓰임/);
  });

  it('개수가 하나면 개당 무게를 따로 적지 않는다', () => {
    const { sim } = setup();
    expect(itemTip(sim, Item.Stone, 1).split('\n')[2]).toBe('무게 15kg');
  });

  it('도구는 내구도와 성능, 음식은 먹었을 때 효과, 무기는 수치를 보여 준다', () => {
    const { sim, inv } = setup();
    inv.add(Item.Axe, 1);
    const axe = inv.keysOf(Item.Axe)[0];
    const tool = itemTip(sim, axe).split('\n');
    expect(tool[1]).toMatch(/^내구도 \d+ \/ \d+$/);
    expect(tool.some((l) => l.startsWith('피해'))).toBe(true);
    expect(itemTip(sim, Item.Fruit, 2)).toContain('먹으면 허기 +');
    expect(itemTip(sim, Item.Cutlass, 1)).toMatch(/근접 피해 \d+/);
    expect(itemTip(sim, Item.Backpack, 1)).toContain('메면 들 수 있는 무게 +8kg');
  });

  it('칸 오른쪽 위 무게는 개수 x 개당 무게다', () => {
    const { sim } = setup();
    expect(cellWeight(sim, Item.Stone, 4)).toBe('60kg');
    expect(cellWeight(sim, Item.Coin, 55)).toBe('0.55kg');
  });
});
