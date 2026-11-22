export const Block = {
  Air: 0,
  Grass: 1,
  Dirt: 2,
  Stone: 3,
  Sand: 4,
  Planks: 5,
  Log: 6,
  Leaves: 7,
  Water: 8,
  Sail: 9,
  Helm: 10,
  Lamp: 11,
  // 조타륜은 방향마다 id 가 다르다 (Helm = 북). 방향 변형은 blockmodels.ts 의 withFacing/facingOf 로 다룬다
  HelmE: 12,
  HelmS: 13,
  HelmW: 14,
  Rudder: 15,
  Vane: 16,
  Keel: 17,
  Anchor: 18,
  Oar: 19,
  Stove: 20,
  Cannon: 21,
} as const;

export interface BlockInfo {
  name: string;
  /** sRGB 색 */
  hex: number;
  /** 충돌하는 고체인가 (물은 false) */
  solid: boolean;
  /** 선박으로 조립(assemble)될 수 있는 블록인가 */
  craft: boolean;
  /** 선박 질량 계산에 쓰는 블록 하나의 질량 (물 = 1) */
  mass: number;
  /** 캐는 데 걸리는 시간(초) */
  hardness: number;
  emissive?: boolean;
}

export const BLOCK_INFO: BlockInfo[] = [
  { name: '공기', hex: 0x000000, solid: false, craft: false, mass: 0, hardness: 0 },
  { name: '풀', hex: 0x5da130, solid: true, craft: false, mass: 1.5, hardness: 0.25 },
  { name: '흙', hex: 0x8b5a2b, solid: true, craft: false, mass: 1.6, hardness: 0.25 },
  { name: '돌', hex: 0x7d7d80, solid: true, craft: false, mass: 2.4, hardness: 0.55 },
  { name: '모래', hex: 0xe0d08a, solid: true, craft: false, mass: 1.6, hardness: 0.2 },
  { name: '판자', hex: 0xb8854a, solid: true, craft: true, mass: 0.55, hardness: 0.3 },
  { name: '통나무', hex: 0x6b4a2a, solid: true, craft: true, mass: 0.6, hardness: 0.35 },
  { name: '나뭇잎', hex: 0x3f8a2e, solid: true, craft: false, mass: 0.2, hardness: 0.1 },
  { name: '물', hex: 0x2a6fb3, solid: false, craft: false, mass: 0, hardness: 0 },
  { name: '돛', hex: 0xece4cf, solid: true, craft: true, mass: 0.12, hardness: 0.15 },
  { name: '조타륜', hex: 0x8a5a2e, solid: true, craft: true, mass: 0.7, hardness: 0.3 },
  { name: '등불', hex: 0xffd36a, solid: true, craft: true, mass: 0.3, hardness: 0.15, emissive: true },
  { name: '조타륜', hex: 0x8a5a2e, solid: true, craft: true, mass: 0.7, hardness: 0.3 }, // 동
  { name: '조타륜', hex: 0x8a5a2e, solid: true, craft: true, mass: 0.7, hardness: 0.3 }, // 남
  { name: '조타륜', hex: 0x8a5a2e, solid: true, craft: true, mass: 0.7, hardness: 0.3 }, // 서
  { name: '방향타', hex: 0x6a4a2c, solid: true, craft: true, mass: 0.5, hardness: 0.3 },
  { name: '풍향계', hex: 0xd9534f, solid: true, craft: true, mass: 0.05, hardness: 0.1 },
  { name: '용골', hex: 0x3b2a18, solid: true, craft: true, mass: 1.2, hardness: 0.4 },
  { name: '닻', hex: 0x4a5560, solid: true, craft: true, mass: 1.4, hardness: 0.5 },
  { name: '노', hex: 0xb8854a, solid: true, craft: true, mass: 0.15, hardness: 0.2 },
  { name: '화덕', hex: 0x5b4a44, solid: true, craft: true, mass: 1.1, hardness: 0.4 },
  { name: '대포', hex: 0x2a2d33, solid: true, craft: true, mass: 3.2, hardness: 0.6 },
];

/** 배 위에서는 칸이 아니라 따로(엔티티로) 그리는 블록: 돛(천), 풍향계(깃발), 노. 충돌도 없다 */
export const BLOCK_ENTITY = new Uint8Array(256);
BLOCK_ENTITY[Block.Sail] = BLOCK_ENTITY[Block.Vane] = BLOCK_ENTITY[Block.Oar] = 1;

/** 방향 변형 블록의 기준(북) 블록. 변형이 아니면 자기 자신 */
export const BLOCK_BASE = new Uint8Array(256);
for (let i = 0; i < 256; i++) BLOCK_BASE[i] = i;
BLOCK_BASE[Block.HelmE] = BLOCK_BASE[Block.HelmS] = BLOCK_BASE[Block.HelmW] = Block.Helm;

/** 핫바 순서 (크리에이티브: 무한) */
export const HOTBAR: number[] = [
  Block.Planks,
  Block.Log,
  Block.Sail,
  Block.Helm,
  Block.Lamp,
  Block.Stone,
  Block.Sand,
  Block.Dirt,
];

export const BLOCK_SOLID = new Uint8Array(256);
export const BLOCK_CRAFT = new Uint8Array(256);
export const BLOCK_MASS = new Float32Array(256);
/** 선형 색공간 RGB (정점 컬러용) */
export const BLOCK_LINEAR = new Float32Array(256 * 3);

export const srgbToLinear = (c: number): number => {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};
export const hexToLinear = (hex: number): [number, number, number] => [
  srgbToLinear((hex >> 16) & 255),
  srgbToLinear((hex >> 8) & 255),
  srgbToLinear(hex & 255),
];

BLOCK_INFO.forEach((b, i) => {
  BLOCK_SOLID[i] = b.solid ? 1 : 0;
  BLOCK_CRAFT[i] = b.craft ? 1 : 0;
  BLOCK_MASS[i] = b.mass;
  const [r, g, bl] = hexToLinear(b.hex);
  BLOCK_LINEAR[i * 3] = r;
  BLOCK_LINEAR[i * 3 + 1] = g;
  BLOCK_LINEAR[i * 3 + 2] = bl;
});
