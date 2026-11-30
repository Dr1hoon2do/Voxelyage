import { describe, expect, it } from 'vitest';
import { Item } from '../src/shared/gameplay/items';
import { itemSources, itemUses } from '../src/shared/gameplay/itemSources';

describe('아이템 정보 자동 설명', () => {
  it('제작, 채집, 상점, 전리품을 알려 준다', () => {
    expect(itemSources(Item.GrassRope).join()).toContain('제작: 로프 꼬기');
    expect(itemSources(Item.Plank).join()).toContain('판자 켜기');
    expect(itemSources(Item.Stone).join()).toContain('채집');
    expect(itemSources(Item.Cutlass).join()).toContain('상점: 항구 상인');
    expect(itemSources(Item.Cutlass).join()).toContain('대장간');
    expect(itemSources(Item.PirateMark).join()).toContain('적대 해적선');
    expect(itemSources(Item.IronIngot).join()).toContain('대형 해적선');
  });

  it('바이옴 특산은 어느 바다인지 알려 준다', () => {
    expect(itemSources(Item.CopperOre).join()).toContain('북쪽 침엽 해역');
    expect(itemSources(Item.Sulfur).join()).toContain('화산 해역');
    expect(itemSources(Item.Pearl).join()).toContain('열대 군도');
    expect(itemSources(Item.Spice).join()).toContain('열대 군도');
  });

  it('도구는 도구 만들기를, 탄약과 재료는 쓰임을 알려 준다', () => {
    expect(itemSources(Item.Axe).join()).toContain('도구 만들기');
    expect(itemUses(Item.Bullet).join()).toContain('부싯돌 권총');
    expect(itemUses(Item.Flint).join()).toContain('도구 부품');
    expect(itemUses(Item.IronIngot).join()).toContain('재료');
  });
});
