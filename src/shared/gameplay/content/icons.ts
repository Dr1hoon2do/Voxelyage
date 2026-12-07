/**
 * 아이템 아이콘 그림 (16x16 도트). 블록 아이템은 블록 타일로 자동으로 만들고(itemIcons.ts), 여기는 블록이 아닌 아이템만 그린다.
 * 새 아이템을 더하면 SPRITES 에 painter 한 개를 더한다. 없으면 아이템 색의 덩어리로 대신한다.
 * 도구 아이콘은 머리, 손잡이, 로프의 재료 색을 받아서 직접 조립한 도구마다 다른 모양이 된다.
 */
import { Sprite, shadeColor as sh } from '../pixelArt';
import { Item } from './itemIds';

export interface IconOpts {
  head?: number;
  handle?: number;
  lash?: number;
}

type Painter = (s: Sprite, o: IconOpts) => void;

const OUT = 0x1b1a22;
const WOOD = 0x8a6a3a;
const IRON = 0x9aa6b0;
const STEEL = 0xc8d0d8;

/** 손잡이: 왼쪽 아래(2,14)에서 오른쪽 위(12,4)로 비스듬히 */
function handleDiag(s: Sprite, c: number, x0 = 2, y0 = 14, x1 = 11, y1 = 5): void {
  s.line(x0, y0, x1, y1, c);
  s.line(x0 + 1, y0, x1 + 1, y1, sh(c, 0.82));
}

/** 묘목 아이콘: 줄기 하나에 잎 덩이 */
function sapling(s: Sprite, leaf: number, stem: number): void {
  s.line(8, 14, 8, 8, stem).line(9, 14, 9, 9, sh(stem, 0.8));
  s.ellipse(8, 7, 4, 3, leaf).ellipse(7, 6, 2, 1, sh(leaf, 1.25)).ellipse(5, 10, 2, 1, leaf).ellipse(11, 10, 2, 1, leaf);
}


/** 몬스터 드랍과 보스 재료의 도트 */
function blob(s: Sprite, c: number): void {
  s.ellipse(8, 10, 5, 4, c).ellipse(8, 8, 4, 3, sh(c, 1.2)).pts(sh(c, 1.6), [6, 7], [7, 6]).pts(sh(c, 0.7), [5, 12], [10, 13], [11, 11]);
}
function fang(s: Sprite, c: number): void {
  s.line(5, 4, 9, 13, c).line(6, 4, 10, 13, c).line(7, 4, 10, 12, sh(c, 1.25)).line(4, 4, 8, 4, sh(c, 0.8)).pts(sh(c, 0.7), [9, 13], [10, 13]);
}
function gem(s: Sprite, c: number): void {
  s.rect(5, 5, 6, 7, c).rect(4, 6, 8, 5, c).rect(6, 3, 4, 2, sh(c, 1.3)).pts(sh(c, 1.7), [6, 6], [7, 5], [5, 7]).pts(sh(c, 0.65), [10, 10], [9, 11], [11, 9]);
}
function blade(s: Sprite, c: number, grip: number, long = false): void {
  s.line(3, 13, 12, 4, c).line(4, 13, 13, 4, sh(c, 1.25)).line(3, 12, 11, 4, sh(c, 0.75));
  if (long) s.line(2, 14, 13, 3, sh(c, 0.9));
  s.line(2, 11, 5, 14, grip).pts(sh(grip, 0.7), [1, 14], [2, 14]);
}

const PAINT: Record<number, Painter> = {
  [Item.Axe](s, o) {
    const head = o.head ?? 0x6a6a72, h = o.handle ?? WOOD;
    handleDiag(s, h);
    s.rect(9, 2, 5, 4, head).rect(12, 1, 2, 6, sh(head, 1.2)).pts(sh(head, 0.7), [9, 2], [9, 5], [10, 6]);
    s.pts(o.lash ?? 0x9bb05a, [9, 6], [10, 7], [8, 7]);
  },
  [Item.Pickaxe](s, o) {
    const head = o.head ?? 0x6a6a72, h = o.handle ?? WOOD;
    handleDiag(s, h);
    s.line(6, 2, 14, 10, head).line(7, 2, 14, 9, sh(head, 1.18)).pts(sh(head, 0.7), [5, 1], [14, 11]);
    s.pts(o.lash ?? 0x9bb05a, [10, 5], [11, 6]);
  },
  [Item.Shovel](s, o) {
    const head = o.head ?? 0x6a6a72, h = o.handle ?? WOOD;
    handleDiag(s, h, 2, 14, 10, 6);
    s.rect(10, 1, 4, 5, head).rect(11, 6, 2, 2, head).pts(sh(head, 1.2), [10, 1], [11, 1], [10, 2]).pts(sh(head, 0.7), [13, 5], [13, 4], [12, 7]);
    s.pts(h, [9, 6], [10, 7]);
  },
  [Item.Knife](s, o) {
    const head = o.head ?? STEEL, h = o.handle ?? WOOD;
    s.line(7, 9, 13, 3, head).line(8, 9, 13, 4, sh(head, 0.8)).line(6, 9, 12, 3, sh(head, 1.15));
    s.line(3, 13, 6, 10, h).line(4, 13, 6, 11, sh(h, 0.8));
    s.pts(sh(IRON, 0.8), [6, 8], [7, 10], [5, 9]);
  },
  [Item.Spear](s, o) {
    const head = o.head ?? STEEL, h = o.handle ?? WOOD;
    s.line(2, 14, 11, 5, h).line(3, 14, 12, 5, sh(h, 0.8));
    s.line(11, 5, 14, 1, head).line(12, 5, 14, 2, head).line(11, 4, 13, 2, sh(head, 1.2)).pts(head, [10, 4], [12, 6], [14, 1], [13, 1]);
  },
  [Item.FishingRod](s, o) {
    const h = o.handle ?? WOOD;
    s.line(2, 14, 12, 2, h).line(3, 14, 13, 2, sh(h, 0.8));
    s.line(13, 3, 14, 10, 0xd8d8d0);
    s.disc(14, 11, 1, 0xd9433a).pts(0xf4f4f0, [14, 12]);
    s.pts(0x8a8d92, [6, 10], [9, 7]); // 릴과 고리
  },
  [Item.Cutlass](s) {
    s.line(8, 9, 14, 3, STEEL).line(9, 9, 14, 4, 0x9aa6b0).line(9, 8, 15, 2, 0xe8eef4).pts(0xe8eef4, [14, 2], [15, 3]);
    s.line(4, 12, 7, 9, 0x6a4a2a).line(5, 12, 7, 10, 0x4a3320);
    s.line(5, 8, 9, 12, 0xd8b440).pts(0xd8b440, [4, 13], [3, 14]);
  },
  [Item.Pistol](s) {
    s.rect(3, 4, 11, 3, 0x4a4a52).rect(11, 4, 3, 2, 0x6a6a74).rect(2, 6, 4, 3, 0x3a3a42);
    s.rect(3, 7, 3, 6, 0x6a4a2a).rect(4, 8, 1, 4, 0x8a6a3a).pts(0x2a2a30, [5, 7], [6, 8]);
    s.pts(0xc8c8d0, [13, 4], [2, 5]).pts(0xd8b440, [7, 7], [8, 7]);
  },
  [Item.Bow](s) {
    const w = 0x8a5a2e;
    for (const [x, y] of [[5, 2], [4, 3], [3, 4], [3, 5], [3, 6], [2, 7], [2, 8], [3, 9], [3, 10], [3, 11], [4, 12], [5, 13]]) s.set(x, y, w).set(x + 1, y, sh(w, 0.8));
    s.line(6, 2, 6, 13, 0xe8e0c8);
    s.line(6, 8, 13, 8, 0xb8a070).pts(0xc8d0d8, [14, 8], [13, 7], [13, 9]).pts(0xd9433a, [7, 7], [7, 9]);
  },
  [Item.Arrow](s) {
    s.line(2, 13, 12, 3, 0xb8a070).line(3, 13, 12, 4, sh(0xb8a070, 0.8));
    s.pts(0xc8d0d8, [13, 2], [14, 1], [13, 3], [12, 2], [14, 2]);
    s.pts(0xd9433a, [2, 11], [3, 12], [1, 12], [4, 13], [3, 14]).pts(0xf4f4f0, [2, 12], [3, 13]);
  },
  [Item.Backpack](s) {
    const c = 0x4d6b4a;
    s.rect(3, 4, 10, 10, c).rect(4, 2, 8, 3, sh(c, 1.15)).rect(5, 8, 6, 5, sh(c, 0.82)).rect(4, 7, 8, 1, 0x3a2a1c);
    s.rect(7, 9, 2, 2, 0xd8b440).pts(0x3a2a1c, [3, 5], [12, 5], [3, 12], [12, 12]).rect(1, 6, 2, 6, sh(c, 0.7)).rect(13, 6, 2, 6, sh(c, 0.7));
  },
  [Item.Barrel](s) {
    const c = 0x7a5530;
    s.rect(3, 2, 10, 12, c).rect(2, 4, 12, 8, c).rect(3, 3, 1, 10, sh(c, 1.2)).rect(12, 3, 1, 10, sh(c, 0.7));
    s.rect(2, 4, 12, 1, 0x4a4a52).rect(2, 11, 12, 1, 0x4a4a52).rect(4, 2, 8, 1, sh(c, 1.3));
  },
  [Item.Rotten](s) {
    s.ellipse(8, 9, 5, 4, 0x4a5a2a).ellipse(7, 8, 3, 2, 0x5f7234).pts(0x2a3818, [9, 10], [11, 9], [6, 11]).pts(0x9aa84a, [5, 8], [10, 7]);
  },
  [Item.PalmSapling](s) {
    sapling(s, 0x4a9a34, 0x7a5a3a);
  },
  [Item.PineSapling](s) {
    sapling(s, 0x2f6b3a, 0x5a4026);
  },
  [Item.OakSapling](s) {
    sapling(s, 0x6a8f2a, 0x4f3b22);
  },
  [Item.Fruit](s) {
    s.disc(8, 9, 4, 0xd9533f).disc(7, 8, 2, 0xe8705a).pts(0xa83a2a, [10, 11], [9, 12], [6, 12]).line(8, 4, 9, 2, 0x5a4026).rect(9, 3, 3, 2, 0x4a9a34);
  },
  [Item.RawFish](s) {
    const c = 0x9db4c0;
    s.ellipse(7, 8, 5, 3, c).ellipse(7, 10, 4, 1.4, 0xf0efe6).pts(c, [12, 6], [13, 5], [13, 11], [12, 10], [13, 8], [12, 7], [12, 9]).pts(0x2a3a44, [4, 7]).pts(0x6f8fa0, [6, 5], [8, 5], [9, 6], [7, 6]);
    s.pts(sh(c, 0.7), [7, 8], [9, 8], [8, 9]);
  },
  [Item.CookedFish](s) {
    const c = 0xd9a066;
    s.ellipse(7, 8, 5, 3, c).ellipse(7, 10, 4, 1.4, 0xf0d098).pts(c, [12, 6], [13, 5], [13, 11], [12, 10], [13, 8], [12, 7], [12, 9]).pts(0x4a2a14, [4, 7]).pts(0xa86a30, [6, 5], [8, 5], [9, 6], [7, 6], [6, 9], [9, 9]);
  },
  [Item.SmokedFish](s) {
    const c = 0xa0693c;
    s.ellipse(7, 8, 5, 3, c).ellipse(7, 10, 4, 1.4, 0xc08a5a).pts(c, [12, 6], [13, 5], [13, 11], [12, 10], [13, 8], [12, 7], [12, 9]).pts(0x2a1a0c, [4, 7]).pts(0x6a4020, [6, 5], [8, 5], [9, 6], [7, 6], [5, 9], [8, 9], [10, 8]);
  },
  [Item.SaltedFish](s) {
    const c = 0xc9c2b0;
    s.ellipse(7, 8, 5, 3, c).ellipse(7, 10, 4, 1.4, 0xe8e4d8).pts(c, [12, 6], [13, 5], [13, 11], [12, 10], [13, 8], [12, 7], [12, 9]).pts(0x3a3a3a, [4, 7]).pts(0xf8f8f0, [6, 6], [8, 6], [10, 7], [7, 9], [9, 10], [5, 8]);
  },
  [Item.DriedFruit](s) {
    s.ellipse(8, 9, 4, 3, 0x8a3a2a).ellipse(7, 8, 2, 1.4, 0xa84a38).pts(0x5a2418, [9, 10], [6, 10], [10, 8], [8, 11]).line(8, 5, 9, 3, 0x5a4026);
  },
  [Item.Coconut](s) {
    s.disc(8, 8, 5, 0x7a5a3a).disc(7, 7, 3, 0x8a6a46).pts(0x3a2a1a, [6, 9], [8, 9], [7, 11]).pts(0xa88a60, [5, 5], [6, 4]).pts(0x5a4026, [11, 6], [11, 9], [10, 11]);
  },
  [Item.RawMeat](s) {
    s.ellipse(8, 9, 5, 4, 0xb8434a).ellipse(7, 8, 3, 2, 0xd8606a).pts(0xf0d8d0, [10, 7], [11, 8], [10, 9]).pts(0x8a2a30, [6, 11], [9, 12], [5, 9]);
  },
  [Item.CookedMeat](s) {
    s.ellipse(8, 9, 5, 4, 0x8a4a2a).ellipse(7, 8, 3, 2, 0xa85e34).pts(0xf0d8c0, [10, 7], [11, 8], [10, 9]).pts(0x5a2e16, [6, 11], [9, 12], [5, 9], [8, 6]);
  },
  [Item.CuredMeat](s) {
    s.ellipse(8, 9, 5, 4, 0x8a3a24).ellipse(7, 8, 3, 2, 0xa84e34).pts(0xf0d8c0, [10, 7], [11, 8], [10, 9]).pts(0xd8603a, [6, 6], [9, 11], [5, 10], [10, 6]).pts(0x5a2014, [6, 11], [8, 8]);
  },
  [Item.Salt](s) {
    s.rect(4, 9, 8, 4, 0xe8e8e4).rect(5, 7, 6, 3, 0xf4f4f0).rect(7, 5, 3, 3, 0xffffff).pts(0xb8b8b4, [4, 12], [11, 12], [6, 11], [9, 9]).pts(0xffffff, [3, 12], [12, 12]);
  },
  [Item.Coin](s) {
    s.disc(8, 8, 5, 0xf2c230).disc(8, 8, 3.4, 0xffe066).rect(7, 6, 2, 5, 0xc89a20).pts(0x9a7418, [4, 10], [5, 12], [11, 12], [12, 10]).pts(0xfff0a0, [5, 5], [6, 4]);
  },
  [Item.Bullet](s) {
    s.disc(5, 11, 1.6, 0x8a8d92).disc(10, 9, 1.6, 0x8a8d92).disc(7, 6, 1.6, 0x9aa0a6).pts(0xd0d4d8, [4, 10], [9, 8], [6, 5]);
  },
  [Item.Gunpowder](s) {
    s.rect(4, 7, 8, 6, 0x6a4a2a).rect(5, 6, 6, 2, 0x8a6a3a).rect(5, 9, 6, 2, 0x2d2d2f).pts(0x4a4a52, [6, 10], [9, 10], [7, 9]).rect(7, 4, 2, 3, 0xe8d8a0).pts(0xd9533f, [8, 3]);
  },
  [Item.Cannonball](s) {
    s.disc(8, 8, 5.5, 0x2a2d33).disc(7, 7, 3.2, 0x3b3f47).pts(0x6a6e78, [5, 5], [6, 4], [5, 6]).pts(0x14161a, [11, 10], [10, 12], [12, 8]);
  },
  [Item.TreasureMap](s) {
    s.rect(3, 3, 10, 10, 0xd9c08a).rect(3, 3, 10, 1, 0xb89a5a).rect(3, 12, 10, 1, 0xb89a5a).pts(0xa07a3a, [4, 5], [5, 6], [6, 5], [9, 9], [10, 8], [11, 9]);
    s.line(5, 10, 10, 6, 0xc83a2a).pts(0xc83a2a, [11, 5], [10, 5], [11, 6], [4, 11]).pts(0x6a4a2a, [3, 2], [12, 2], [3, 13], [12, 13]);
  },
  [Item.Compass](s) {
    s.disc(8, 8, 6.2, 0x5a4a2a).disc(8, 8, 5.2, 0xd8cfae).disc(8, 8, 4.4, 0xece4cf);
    s.pts(0x3a2e1a, [8, 3], [8, 13], [3, 8], [13, 8]).line(8, 8, 10, 5, 0xc83a2a).line(8, 8, 6, 11, 0x3a3a42).pts(0x14161a, [8, 8]);
  },
  [Item.Flint](s) {
    s.line(4, 12, 9, 3, 0x2b2b30).line(5, 12, 10, 4, 0x3a3a42).line(4, 11, 8, 4, 0x4a4a54).pts(0x2b2b30, [10, 5], [10, 6], [9, 8], [8, 10], [6, 11]).pts(0x6a6a74, [7, 5], [6, 8]);
  },
  [Item.Branch](s) {
    s.line(3, 13, 12, 4, 0x8a6a3a).line(4, 13, 13, 4, 0x6a4a28).line(8, 9, 11, 10, 0x8a6a3a).line(6, 11, 4, 9, 0x8a6a3a).pts(0xa88a56, [5, 11], [9, 7], [12, 4]);
  },
  [Item.GrassRope](s) {
    for (let i = 0; i < 4; i++) s.ellipse(8, 8, 5 - i, 4.4 - i * 0.9, i % 2 ? 0xb8cc6a : 0x9bb05a);
    s.disc(8, 8, 1.2, 0x6a7a34).pts(0x6a7a34, [5, 5], [11, 11]);
    s.line(11, 5, 14, 3, 0x9bb05a).line(12, 5, 14, 4, 0x7a8e3e);
  },
  [Item.NettleRope](s) {
    for (let i = 0; i < 4; i++) s.ellipse(8, 8, 5 - i, 4.4 - i * 0.9, i % 2 ? 0x7aa65a : 0x5f8a4a);
    s.disc(8, 8, 1.2, 0x3a5a2a).pts(0x3a5a2a, [5, 5], [11, 11]);
    s.line(11, 5, 14, 3, 0x7aa65a).line(12, 5, 14, 4, 0x4a7a3a);
  },
  [Item.GrassStalk](s) {
    s.line(5, 14, 4, 5, 0x6dbb3a).line(8, 14, 8, 3, 0x5aa52e).line(11, 14, 12, 6, 0x7bc84a).pts(0x4a8a24, [5, 10], [8, 9], [11, 10]).pts(0x9ae068, [4, 5], [8, 3], [12, 6]);
  },
  [Item.Nettle](s) {
    s.line(8, 14, 8, 5, 0x3f7a3a).line(8, 11, 4, 8, 0x4f8a42).line(8, 9, 12, 6, 0x4f8a42).line(8, 7, 5, 4, 0x2f6a30).line(8, 6, 11, 3, 0x2f6a30).pts(0x9a4fc4, [8, 4], [8, 3]);
  },
  [Item.Charcoal](s) {
    s.rect(4, 7, 8, 5, 0x2a2a2a).rect(5, 5, 5, 3, 0x38383a).rect(9, 9, 4, 3, 0x1e1e20).pts(0x5a5a60, [5, 6], [6, 8], [10, 10]).pts(0xd9533f, [8, 9]);
  },
  [Item.CharcoalPowder](s) {
    s.rect(3, 9, 10, 4, 0x1a1a1a).rect(5, 7, 6, 3, 0x24242a).rect(7, 5, 3, 3, 0x2e2e34).pts(0x4a4a52, [6, 9], [9, 8], [11, 11]);
  },
  [Item.Resin](s) {
    s.ellipse(8, 9, 4, 4, 0xe0a53a).ellipse(7, 8, 2, 2, 0xf4c860).pts(0xa87418, [10, 11], [9, 12], [11, 9]).pts(0xffe9a0, [6, 7]);
  },
  [Item.CompositeResin](s) {
    s.ellipse(8, 9, 4, 4, 0x6a4a2a).ellipse(7, 8, 2, 2, 0x8a6a3a).pts(0x3a2a14, [10, 11], [9, 12], [11, 9]).pts(0xc8a460, [6, 7]).pts(0xe0a53a, [9, 7], [10, 8]);
  },
  [Item.Hide](s) {
    s.rect(3, 4, 10, 8, 0x9a7448).rect(2, 5, 12, 6, 0x9a7448).pts(0x7a5a30, [4, 6], [7, 8], [11, 6], [9, 10], [5, 10]).pts(0xb88e5a, [4, 5], [8, 5], [12, 7]).pts(0x9a7448, [3, 3], [12, 3], [3, 12], [12, 12]);
  },
  [Item.Bone](s) {
    s.line(4, 12, 12, 4, 0xe8e2cf).line(5, 12, 12, 5, 0xc8c2af).disc(3.5, 12.5, 1.5, 0xe8e2cf).disc(5, 11, 1.2, 0xe8e2cf).disc(12.5, 3.5, 1.5, 0xe8e2cf).disc(11, 5, 1.2, 0xe8e2cf);
  },
  [Item.BoneRod](s) {
    s.line(3, 13, 13, 3, 0xe8e2cf).line(4, 13, 13, 4, 0xc8c2af).pts(0xf8f4e8, [6, 10], [10, 6]).pts(0xa8a28f, [4, 12], [12, 4]);
  },
  [Item.Pyrite](s) {
    s.rect(4, 8, 8, 4, 0xc8a94a).rect(5, 5, 6, 4, 0xe0c25a).rect(7, 3, 3, 3, 0xf0d86a).pts(0x8a7424, [5, 11], [11, 10], [8, 8]).pts(0xfff0a0, [8, 4], [6, 6]);
  },
  [Item.BambooCanteen](s) {
    s.rect(5, 4, 6, 10, 0x8fbd4a).rect(6, 5, 1, 8, 0xa8d062).rect(10, 5, 1, 8, 0x6a9a2e).rect(5, 8, 6, 1, 0x5a8a2a).rect(6, 2, 4, 2, 0x8a6a3a).pts(0x5a4026, [7, 2], [8, 2]);
  },
  [Item.LeatherFlask](s) {
    s.ellipse(8, 9, 4.4, 5, 0x9a7448).ellipse(7, 8, 2.4, 3, 0xb88e5a).rect(6, 2, 4, 3, 0x6a4a2a).rect(7, 1, 2, 2, 0x8a6a3a).pts(0x6a4a2a, [11, 9], [10, 12], [5, 12]).line(11, 5, 13, 8, 0x4a3320);
  },
  [Item.RawPot](s) {
    s.ellipse(8, 9, 5, 4.4, 0xb8805a).rect(4, 4, 8, 3, 0xb8805a).rect(5, 3, 6, 1, 0xa86e48).pts(0x8a5a3a, [10, 10], [9, 12], [11, 8]).pts(0xd8a070, [5, 8], [6, 7]);
  },
  [Item.Pot](s) {
    s.ellipse(8, 9, 5, 4.4, 0xa0522d).rect(4, 4, 8, 3, 0xa0522d).rect(5, 3, 6, 1, 0x7a3a1e).pts(0x6a2e14, [10, 10], [9, 12], [11, 8]).pts(0xc87a4a, [5, 8], [6, 7]).rect(5, 5, 6, 1, 0x1a0e08);
  },
  [Item.Cloth](s) {
    s.rect(3, 3, 10, 10, 0xece4cf);
    for (let i = 0; i < 10; i += 2) s.rect(3, 3 + i, 10, 1, 0xdcd4bf);
    s.pts(0xc8c0ab, [4, 4], [11, 5], [6, 9], [9, 11]).rect(3, 12, 10, 1, 0xc8c0ab).rect(12, 3, 1, 10, 0xd0c8b2);
  },
  [Item.Vane](s) {
    s.line(4, 14, 4, 2, 0x4a3a28).rect(5, 2, 8, 4, 0xd9534f).pts(0xf08a82, [5, 2], [6, 2], [7, 3]).pts(0xa83a38, [12, 5], [11, 5], [9, 5]).pts(0xffd36a, [4, 1]);
  },
  [Item.Oar](s) {
    s.line(2, 14, 11, 5, 0xb8854a).line(3, 14, 12, 5, 0x8a6a3a);
    s.rect(11, 1, 4, 5, 0xc89a5a).pts(0x8a6a3a, [14, 5], [14, 4], [14, 3], [13, 5]).pts(0xe8b878, [11, 1], [12, 1], [11, 2]);
  },
  [Item.CopperOre](s) {
    ore(s, 0xb87333, 0xd8905a, 0x8a4f22);
  },
  [Item.IronOre](s) {
    ore(s, 0xb9967a, 0xd8b898, 0x8a6a50);
  },
  [Item.CopperIngot](s) {
    ingot(s, 0xd08a4c);
  },
  [Item.IronIngot](s) {
    ingot(s, 0x9aa3ac);
  },
  [Item.Sulfur](s) {
    s.rect(4, 8, 8, 4, 0xd8c83a).rect(5, 5, 4, 4, 0xe0d044).rect(8, 3, 3, 4, 0xf0e670).pts(0xa89820, [5, 11], [11, 10], [7, 8]).pts(0xfff8a8, [9, 4], [6, 6]);
  },
  [Item.Obsidian](s) {
    s.line(4, 12, 8, 3, 0x1c1a28).line(5, 12, 9, 4, 0x2a2440).line(6, 12, 10, 5, 0x1c1a28).line(7, 12, 11, 7, 0x14121e).line(8, 12, 12, 9, 0x2a2440).pts(0x6a5cb2, [7, 5], [8, 7], [9, 9]).pts(0x14121e, [10, 11], [11, 10]);
  },
  [Item.Coral](s) {
    s.line(8, 14, 8, 6, 0xe8706a).line(8, 11, 4, 6, 0xf4948c).line(8, 9, 12, 4, 0xe8706a).line(4, 6, 3, 3, 0xe8706a).line(12, 4, 13, 2, 0xf4948c).line(8, 6, 7, 3, 0xc4504a).pts(0xffb4a4, [8, 12], [5, 7], [11, 5]).rect(5, 13, 6, 2, 0xc4504a);
  },
  [Item.Pearl](s) {
    s.disc(8, 8, 3.4, 0xf3efe6).disc(7, 7, 1.6, 0xffffff).pts(0xc8c4d8, [10, 10], [9, 11], [10, 8]).pts(0xe8d8f0, [6, 10]);
  },
  [Item.Spice](s) {
    s.disc(5, 10, 2, 0xb0502a).disc(10, 9, 2, 0xd0603a).disc(8, 5, 2, 0xa83e22).pts(0xf08a5a, [4, 9], [9, 8], [7, 4]).line(8, 3, 9, 1, 0x4a8a34).line(10, 7, 11, 5, 0x4a8a34);
  },
  [Item.Fur](s) {
    s.rect(3, 4, 10, 8, 0x7a5a3a).rect(2, 6, 12, 4, 0x7a5a3a).pts(0x9a7a52, [4, 5], [8, 4], [11, 6], [6, 9], [10, 10]).pts(0x5a3e24, [5, 7], [9, 8], [12, 9], [4, 11], [8, 11]).pts(0x7a5a3a, [2, 4], [13, 4], [2, 11], [13, 11], [7, 3], [8, 12]);
  },
  [Item.SlimeGel](s) { blob(s, 0x6fd08a); },
  [Item.GoblinTooth](s) { fang(s, 0xe8e0c0); },
  [Item.SpiderFang](s) { fang(s, 0x9a5ac0); },
  [Item.WolfFang](s) { fang(s, 0xdfe6ee); },
  [Item.MagmaShard](s) { gem(s, 0xe8602a); },
  [Item.SoulDust](s) { s.pts(0xb8c8f0, [5, 6], [9, 5], [7, 9], [11, 8], [6, 12], [10, 12]).pts(0xeef2ff, [7, 7], [10, 10], [5, 10]); },
  [Item.RoyalGel](s) { blob(s, 0x3fb86a); s.pts(0xf2c230, [6, 3], [8, 2], [10, 3], [6, 4], [8, 4], [10, 4]); },
  [Item.QueenFang](s) { fang(s, 0xb04ae0); s.pts(0xe9b0ff, [5, 5], [6, 6]); },
  [Item.FrostFang](s) { fang(s, 0x9fd8f0); s.pts(0xffffff, [5, 5], [6, 6], [8, 9]); },
  [Item.EmberCore](s) { gem(s, 0xff7a1a); s.pts(0xffe28a, [7, 7], [8, 8], [8, 7]); },
  [Item.WraithEssence](s) { gem(s, 0xa8a0ff); s.pts(0xffffff, [7, 7], [8, 6]); },
  [Item.GuildBadge](s) { s.rect(4, 3, 8, 10, 0xd9b24a).rect(5, 4, 6, 8, 0xf0d070).pts(0x8a6a20, [7, 6], [8, 7], [7, 8], [8, 9]).pts(0xb8902a, [4, 12], [11, 12]); },
  [Item.GelClub](s) { s.line(3, 13, 10, 6, 0x8a6a3a).line(4, 13, 11, 6, 0x6a4e2a); s.ellipse(11, 5, 3, 3, 0x3fb86a).pts(0x9af0b0, [10, 3], [11, 4]); },
  [Item.VenomDagger](s) { blade(s, 0xb04ae0, 0x5a3e24); },
  [Item.FrostBow](s) { s.line(5, 2, 10, 8, 0x9fd8f0).line(10, 8, 5, 14, 0x9fd8f0).line(6, 2, 11, 8, 0xffffff).line(5, 2, 5, 14, 0xd8e8f0); },
  [Item.MagmaBlade](s) { blade(s, 0xe8602a, 0x3a2a2a, true); s.pts(0xffd070, [8, 8], [10, 6]); },
  [Item.SoulRevolver](s) { s.rect(3, 6, 9, 3, 0x6a62c0).rect(10, 5, 3, 2, 0x8a82e8).rect(4, 9, 3, 4, 0x4a3e78).pts(0xe0e0ff, [4, 6], [7, 6]).pts(0x2b2840, [6, 8]); },
  [Item.PirateMark](s) {
    s.rect(3, 3, 10, 10, 0x2b2b30).rect(3, 3, 10, 1, 0x4a4a52).rect(3, 12, 10, 1, 0x1a1a1e);
    s.rect(6, 5, 4, 4, 0xece8da).pts(0x2b2b30, [7, 6], [9, 6], [8, 8]).rect(7, 9, 2, 1, 0xece8da).line(5, 11, 11, 11, 0xece8da).line(5, 11, 4, 10, 0xece8da);
  },
};

function ore(s: Sprite, base: number, light: number, dark: number): void {
  s.rect(3, 6, 10, 7, 0x7d7d80).rect(4, 4, 8, 3, 0x86868a).rect(2, 8, 2, 4, 0x747478).rect(12, 8, 2, 4, 0x6a6a6e).pts(0x5a5a5e, [4, 12], [11, 12], [8, 7]);
  s.rect(4, 6, 3, 2, base).pts(light, [4, 6], [5, 6]).pts(dark, [6, 7]);
  s.rect(9, 5, 3, 3, base).pts(light, [9, 5], [10, 5]).pts(dark, [11, 7]);
  s.rect(6, 9, 3, 2, base).pts(light, [6, 9]).pts(dark, [8, 10]);
  s.rect(10, 10, 2, 2, base).pts(dark, [11, 11]);
}

function ingot(s: Sprite, c: number): void {
  s.rect(3, 8, 10, 4, c).rect(4, 6, 9, 3, sh(c, 1.2)).rect(3, 11, 10, 1, sh(c, 0.7)).rect(12, 8, 1, 4, sh(c, 0.8)).pts(sh(c, 1.45), [5, 6], [6, 6], [4, 7]).pts(sh(c, 0.75), [12, 7], [12, 6]);
}

/** 이 아이템의 아이콘을 그린다. 그림이 있으면 true */
export function paintItemIcon(id: number, s: Sprite, o: IconOpts = {}): boolean {
  const p = PAINT[id];
  if (!p) return false;
  p(s, o);
  s.outline(OUT);
  return true;
}

export const hasItemSprite = (id: number): boolean => PAINT[id] !== undefined;
