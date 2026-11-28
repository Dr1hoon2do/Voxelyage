/** 아이템 id. 저장 데이터에 들어가므로 한 번 정한 번호는 바꾸지 않는다. 새 아이템은 빈 번호를 쓴다. */
export const Item = {
  Dirt: 1,
  Sand: 2,
  Stone: 3,
  Plank: 4,
  Log: 5,
  Leaves: 6,
  Cloth: 7,
  Helm: 8,
  Lamp: 9,
  Rudder: 10,
  Vane: 11,
  Keel: 12,
  Anchor: 13,
  Oar: 14,
  Stove: 15,
  Cannon: 16,
  Shovel: 20,
  Axe: 21,
  Pickaxe: 22,
  FishingRod: 23,
  /** 무기 */
  Cutlass: 24,
  Pistol: 25,
  Knife: 26,
  Backpack: 30,
  Barrel: 31,
  /** 음식과 소금 */
  Rotten: 40,
  Fruit: 41,
  RawFish: 42,
  CookedFish: 43,
  SmokedFish: 44,
  SaltedFish: 45,
  DriedFruit: 46,
  Salt: 47,
  /** 탄약 */
  Bullet: 50,
  Gunpowder: 51,
  Cannonball: 52,
  /** 보물 지도 */
  TreasureMap: 53,
  /** 금화 */
  Coin: 48,
  /** 도구 부품: 머리, 손잡이, 로프 */
  Flint: 60,
  Branch: 61,
  GrassRope: 62,
} as const;

