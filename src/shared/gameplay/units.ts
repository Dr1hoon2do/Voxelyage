/**
 * 수량 표시: 개수로 세는 아이템은 "×3", 무게 단위(g) 아이템은 "250g", "1.25kg".
 * 무게 단위 아이템은 인벤토리에 1개가 1g 인 개수로 저장된다 (수백 개씩 들고 있다).
 */
import { baseOf } from './batch';
import { ITEMS } from './itemRegistry';

/** 이 키가 무게(g) 단위로 세는 아이템인가 */
export const isWeightUnit = (key: number): boolean => ITEMS[baseOf(key)]?.unit === 'g';

/** 수량 문자열: g 아이템은 1000g 부터 kg 로 보인다 */
export function formatAmount(key: number, n: number): string {
  if (!isWeightUnit(key)) return `×${n}`;
  if (n < 1000) return `${n}g`;
  const kg = n / 1000;
  return `${Number.isInteger(kg) ? kg : kg.toFixed(2).replace(/0$/, '')}kg`;
}
