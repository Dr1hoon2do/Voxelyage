export const Block = {
  Air: 0,
  Grass: 1,
  Dirt: 2,
  Stone: 3,
  Sand: 4,
  Planks: 5,
  Log: 6,
} as const;

export interface BlockInfo {
  name: string;
  /** sRGB 색 (HUD / 임시 텍스처 대용) */
  hex: number;
  solid: boolean;
}

export const BLOCK_INFO: BlockInfo[] = [
  { name: 'Air', hex: 0x000000, solid: false },
  { name: 'Grass', hex: 0x5da130, solid: true },
  { name: 'Dirt', hex: 0x8b5a2b, solid: true },
  { name: 'Stone', hex: 0x7d7d80, solid: true },
  { name: 'Sand', hex: 0xe0d08a, solid: true },
  { name: 'Planks', hex: 0xb8854a, solid: true },
  { name: 'Log', hex: 0x6b4a2a, solid: true },
];

/** 플레이어가 설치할 수 있는 블록 (핫바 순서) */
export const PLACEABLE: number[] = [Block.Grass, Block.Dirt, Block.Stone, Block.Sand, Block.Planks, Block.Log];

export const BLOCK_SOLID = new Uint8Array(256);
/** 선형 색공간 RGB (정점 컬러용) */
export const BLOCK_LINEAR = new Float32Array(256 * 3);

const srgbToLinear = (c: number): number => {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};

BLOCK_INFO.forEach((b, i) => {
  BLOCK_SOLID[i] = b.solid ? 1 : 0;
  BLOCK_LINEAR[i * 3] = srgbToLinear((b.hex >> 16) & 255);
  BLOCK_LINEAR[i * 3 + 1] = srgbToLinear((b.hex >> 8) & 255);
  BLOCK_LINEAR[i * 3 + 2] = srgbToLinear(b.hex & 255);
});
