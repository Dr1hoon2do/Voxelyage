import { describe, expect, it } from 'vitest';
import { Item } from '../src/shared/gameplay/items';
import { itemUses } from '../src/shared/gameplay/itemUses';

describe('아이템 쓰임 자동 설명', () => {
  it('탄약, 도구 부품, 재료로 쓰이는 곳을 알려 준다', () => {
    expect(itemUses(Item.Bullet).join()).toContain('부싯돌 권총');
    expect(itemUses(Item.Flint).join()).toContain('도구 부품');
    expect(itemUses(Item.IronIngot).join()).toContain('재료');
  });
});
