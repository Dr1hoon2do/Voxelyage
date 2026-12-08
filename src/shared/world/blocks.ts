import { BLOCK_PARTS, ITEM_PART_NAME, WHEEL_SPEC, WOODS, cartBlockId, shade } from './woods';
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
  /** 자갈: 깨뜨리면 부싯돌이 단계별로 나온다 */
  Gravel: 22,
  /** 바닥에 놓인 부싯돌 (작은 모델 블록, 걸어서 지나갈 수 있다) */
  FlintStone: 23,
  Pyrite: 24,
  /** 키 큰 풀과 쐐기풀: 충돌 없는 식물 */
  TallGrass: 25,
  Nettle: 26,
  /** 목재 종류. 기존 Log / Planks / Leaves 는 야자수다 */
  PineLog: 27,
  PineLeaves: 28,
  OakLog: 29,
  OakLeaves: 30,
  Bamboo: 31,
  PinePlanks: 32,
  OakPlanks: 33,
  BambooPlanks: 34,
  /** 물 장치: 나무 물통, 빗물받이, 증류기 */
  WaterBarrel: 35,
  RainCatcher: 36,
  Distiller: 37,
  /** 수레: 짐 상자(칸당 50kg, 최대 3x3x1), 바퀴, 끌기 손잡이 */
  CartBox: 38,
  CartWheel: 39,
  CartHandle: 40,
  /** 경사 블록(판자로 만든 쐐기, 높아지는 쪽이 방향): 야자수 북향이 55 */
  Ramp: 55,
  /** 바다 바이옴 특산: 광석, 황, 흑요석, 화산 암석, 산호, 향신료 덤불, 대장간, 난파선 보물 상자 (목재 블록 번호 뒤) */
  CopperOre: 122,
  IronOre: 123,
  Sulfur: 124,
  Obsidian: 125,
  Basalt: 126,
  Coral: 127,
  SpiceBush: 128,
  Forge: 129,
  TreasureChest: 130,
  /** 던전 핵: 상호작용하면 시련(몬스터 습격)이 시작되고, 모두 쓰러뜨리면 보상이 나온다 */
  DungeonCore: 134,
  /** 묘목: 나무 종류마다 하나. 자라면 그 나무가 된다 */
  PalmSapling: 131,
  PineSapling: 132,
  OakSapling: 133,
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
  { name: '자갈', hex: 0x8c8c8e, solid: true, craft: false, mass: 1.5, hardness: 0.25 },
  { name: '부싯돌', hex: 0x1e1e22, solid: false, craft: false, mass: 0.1, hardness: 0 },
  { name: '황철석', hex: 0xc8a94a, solid: true, craft: false, mass: 2.6, hardness: 0.55 },
  { name: '풀', hex: 0x6dbb3a, solid: false, craft: false, mass: 0, hardness: 0 },
  { name: '쐐기풀', hex: 0x3f7a3a, solid: false, craft: false, mass: 0, hardness: 0 },
  { name: '소나무 통나무', hex: 0x5a4026, solid: true, craft: true, mass: 0.3, hardness: 0.35 },
  { name: '솔잎', hex: 0x2f6b3a, solid: true, craft: false, mass: 0.2, hardness: 0.1 },
  { name: '참나무 통나무', hex: 0x4f3b22, solid: true, craft: true, mass: 0.78, hardness: 0.35 },
  { name: '참나무 잎', hex: 0x6a8f2a, solid: true, craft: false, mass: 0.2, hardness: 0.1 },
  { name: '대나무', hex: 0x9bbd55, solid: true, craft: true, mass: 0.42, hardness: 0.3 },
  { name: '소나무 판자', hex: 0xd2a86a, solid: true, craft: true, mass: 0.275, hardness: 0.3 },
  { name: '참나무 판자', hex: 0x9a6b3a, solid: true, craft: true, mass: 0.715, hardness: 0.3 },
  { name: '대나무 판자', hex: 0xd8c47a, solid: true, craft: true, mass: 0.385, hardness: 0.3 },
  { name: '나무 물통', hex: 0x8a6035, solid: true, craft: true, mass: 0.7, hardness: 0.3 },
  { name: '빗물받이', hex: 0x9a7448, solid: true, craft: true, mass: 0.4, hardness: 0.25 },
  { name: '증류기', hex: 0x7a5a44, solid: true, craft: true, mass: 1.2, hardness: 0.4 },
];

/** 나무로 만드는 구조물 블록(상자, 바퀴, 손잡이, 경사 블록): 나무 종류마다 woods.ts 의 BLOCK_PARTS 표대로 만든다 */
const PART_MASS = { box: 0.35, handle: 0.1, ramp: 0.2 } as const;
const WHEEL_MASS = [0.1, 0.2, 0.5];
const PART_SHADE = { box: 1, wheel: 0.7, handle: 0.85, ramp: 0.95 } as const;
WOODS.forEach((wd, w) => {
  BLOCK_PARTS.forEach((part, i) => {
    const mass = (part.kind === 'wheel' ? WHEEL_MASS[part.size] : PART_MASS[part.kind]) * wd.weight;
    const name = part.kind === 'wheel' ? WHEEL_SPEC[part.size].name : ITEM_PART_NAME[part.item];
    // 경사 블록은 땅에 까는 길이라 구조물로 조립되지 않는다 (옆에 세운 수레가 경사를 끌고 가지 않게)
    BLOCK_INFO[cartBlockId(w, i)] = { name: `${wd.name} ${name}`, hex: shade(wd.color, PART_SHADE[part.kind]), solid: true, craft: part.kind !== 'ramp', mass, hardness: part.kind === 'box' ? 0.3 : 0.25 };
  });
});

/** 바다 바이옴 특산 블록과 대장간 */
BLOCK_INFO[Block.CopperOre] = { name: '구리 광석', hex: 0xb87333, solid: true, craft: false, mass: 2.6, hardness: 0.6 };
BLOCK_INFO[Block.IronOre] = { name: '철광석', hex: 0x8a5a4a, solid: true, craft: false, mass: 2.8, hardness: 0.7 };
BLOCK_INFO[Block.Sulfur] = { name: '황', hex: 0xe6d84a, solid: true, craft: false, mass: 1.8, hardness: 0.35 };
BLOCK_INFO[Block.Obsidian] = { name: '흑요석', hex: 0x1c1a28, solid: true, craft: false, mass: 2.6, hardness: 0.8 };
BLOCK_INFO[Block.Basalt] = { name: '현무암', hex: 0x3a3a42, solid: true, craft: false, mass: 2.6, hardness: 0.6 };
BLOCK_INFO[Block.Coral] = { name: '산호', hex: 0xe8706a, solid: true, craft: false, mass: 1.4, hardness: 0.3 };
BLOCK_INFO[Block.SpiceBush] = { name: '향신료 덤불', hex: 0xb0502a, solid: true, craft: false, mass: 0.2, hardness: 0.1 };
BLOCK_INFO[Block.Forge] = { name: '대장간', hex: 0x4a3f3a, solid: true, craft: true, mass: 1.4, hardness: 0.45 };
BLOCK_INFO[Block.DungeonCore] = { name: '던전 핵', hex: 0x6a3aa8, solid: true, craft: false, mass: 3, hardness: 99 };
BLOCK_INFO[Block.PalmSapling] = { name: '야자 묘목', hex: 0x4a9a34, solid: false, craft: false, mass: 0.05, hardness: 0 };
BLOCK_INFO[Block.PineSapling] = { name: '소나무 묘목', hex: 0x2f6b3a, solid: false, craft: false, mass: 0.05, hardness: 0 };
BLOCK_INFO[Block.OakSapling] = { name: '참나무 묘목', hex: 0x6a8f2a, solid: false, craft: false, mass: 0.05, hardness: 0 };
BLOCK_INFO[Block.TreasureChest] = { name: '난파선 보물 상자', hex: 0x8a5a1e, solid: true, craft: false, mass: 0.8, hardness: 0.3 };

/** 충돌은 없지만 조준해서 때리거나 주울 수 있는 블록 (식물, 바닥의 부싯돌) */
export const BLOCK_PICKABLE = new Uint8Array(256);
BLOCK_PICKABLE[Block.FlintStone] = BLOCK_PICKABLE[Block.TallGrass] = BLOCK_PICKABLE[Block.Nettle] = 1;
for (const id of [Block.PalmSapling, Block.PineSapling, Block.OakSapling]) BLOCK_PICKABLE[id] = 1;
/** 그 칸에 블록을 놓으면 대신 놓이는(덮어쓰는) 블록: 식물 */
export const BLOCK_REPLACEABLE = new Uint8Array(256);
BLOCK_REPLACEABLE[Block.TallGrass] = BLOCK_REPLACEABLE[Block.Nettle] = 1;

/** 목재 종류별 통나무 (기존 Log 는 야자수) */
export const WOOD_LOGS: number[] = [Block.Log, Block.PineLog, Block.OakLog, Block.Bamboo];
export const WOOD_LEAVES: number[] = [Block.Leaves, Block.PineLeaves, Block.OakLeaves];
/** 나무 종류별 묘목 (WOOD_LOGS, WOOD_LEAVES 와 같은 순서, 대나무는 묘목이 없다) */
export const WOOD_SAPLINGS: number[] = [Block.PalmSapling, Block.PineSapling, Block.OakSapling];
/** 그 묘목이 설 수 있는 땅인가 (야자는 모래도 된다) */
export const saplingGround = (sapling: number, below: number): boolean =>
  below === Block.Grass || below === Block.Dirt || (sapling === Block.PalmSapling && below === Block.Sand);
export const isSaplingBlock = (id: number): boolean => id === Block.PalmSapling || id === Block.PineSapling || id === Block.OakSapling;

const LOG_FLAG = new Uint8Array(256);
for (const id of WOOD_LOGS) LOG_FLAG[id] = 1;
const LEAF_FLAG = new Uint8Array(256);
for (const id of WOOD_LEAVES) LEAF_FLAG[id] = 1;
/** 어느 종류든 통나무인가 (대나무 포함) */
export const isLogBlock = (id: number): boolean => LOG_FLAG[id] === 1;
/** 어느 종류든 나뭇잎인가 */
export const isLeafBlock = (id: number): boolean => LEAF_FLAG[id] === 1;

/** 배 위에서는 칸이 아니라 따로(엔티티로) 그리는 블록: 돛(천), 풍향계(깃발), 노. 충돌도 없다 */
export const BLOCK_ENTITY = new Uint8Array(256);
BLOCK_ENTITY[Block.Sail] = BLOCK_ENTITY[Block.Vane] = BLOCK_ENTITY[Block.Oar] = 1;
/** 따로 그리는 엔티티 블록(돛, 풍향계, 노): 선박 메시에서 뺀다. 수레 손잡이는 걸리지 않고 지나갈 뿐 일반 블록처럼 그린다 */
export const BLOCK_HIDDEN = new Uint8Array(256);
BLOCK_HIDDEN[Block.Sail] = BLOCK_HIDDEN[Block.Vane] = BLOCK_HIDDEN[Block.Oar] = 1;
WOODS.forEach((_, w) => BLOCK_PARTS.forEach((part, i) => { if (part.kind === 'wheel') BLOCK_HIDDEN[cartBlockId(w, i)] = 1; })); // 바퀴는 따로 그려 돌린다 (client/render/wheelView.ts)
WOODS.forEach((_, w) => {
  BLOCK_PARTS.forEach((part, i) => {
    if (part.kind === 'handle') BLOCK_ENTITY[cartBlockId(w, i)] = 1; // 수레 손잡이는 걸리지 않고 지나갈 수 있다
  });
});

/** 방향 변형 블록의 기준(북) 블록. 변형이 아니면 자기 자신 */
export const BLOCK_BASE = new Uint8Array(256);
for (let i = 0; i < 256; i++) BLOCK_BASE[i] = i;
WOODS.forEach((_, w) => {
  const baseOfKind = { box: Block.CartBox, wheel: Block.CartWheel, handle: Block.CartHandle, ramp: Block.Ramp } as const;
  BLOCK_PARTS.forEach((part, i) => (BLOCK_BASE[cartBlockId(w, i)] = baseOfKind[part.kind]));
});
BLOCK_BASE[Block.HelmE] = BLOCK_BASE[Block.HelmS] = BLOCK_BASE[Block.HelmW] = Block.Helm;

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
