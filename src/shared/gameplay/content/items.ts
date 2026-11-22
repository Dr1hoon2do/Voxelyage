/** 아이템 정의 데이터 (질량 kg, 종류, 색, 놓을 블록, 도구 등급, 가방 용량) */
import { Block } from '../../world/blocks';
import { defineItem } from '../itemRegistry';
import { Item } from './itemIds';

defineItem({ id: Item.Dirt, name: '흙', mass: 18, kind: 'material', hex: 0x8b5a2b, block: Block.Dirt, perBlock: 2 });
defineItem({ id: Item.Sand, name: '모래', mass: 20, kind: 'material', hex: 0xe0d08a, block: Block.Sand, perBlock: 2 });
defineItem({ id: Item.Stone, name: '돌', mass: 15, kind: 'material', hex: 0x7d7d80, block: Block.Stone, perBlock: 2 });
defineItem({ id: Item.Plank, name: '판자', mass: 18, kind: 'material', hex: 0xb8854a, block: Block.Planks, perBlock: 1 });
defineItem({ id: Item.Log, name: '통나무', mass: 40, kind: 'material', hex: 0x6b4a2a, block: Block.Log, perBlock: 1 });
defineItem({ id: Item.Leaves, name: '잎', mass: 2, kind: 'material', hex: 0x3f8a2e, block: Block.Leaves, perBlock: 1 });
defineItem({ id: Item.Cloth, name: '돛천', mass: 3, kind: 'material', hex: 0xece4cf, block: Block.Sail, perBlock: 1 });
defineItem({ id: Item.Helm, name: '조타륜', mass: 13, kind: 'material', hex: 0x8a5a2e, block: Block.Helm, perBlock: 1 });
defineItem({ id: Item.Rudder, name: '방향타', mass: 14, kind: 'material', hex: 0x6a4a2c, block: Block.Rudder, perBlock: 1 });
defineItem({ id: Item.Vane, name: '풍향계', mass: 1.5, kind: 'material', hex: 0xd9534f, block: Block.Vane, perBlock: 1 });
defineItem({ id: Item.Keel, name: '용골재', mass: 45, kind: 'material', hex: 0x3b2a18, block: Block.Keel, perBlock: 1 });
defineItem({ id: Item.Anchor, name: '닻', mass: 80, kind: 'material', hex: 0x4a5560, block: Block.Anchor, perBlock: 1 });
defineItem({ id: Item.Oar, name: '노', mass: 6, kind: 'material', hex: 0xb8854a, block: Block.Oar, perBlock: 1 });
defineItem({ id: Item.Lamp, name: '등불', mass: 3, kind: 'material', hex: 0xffd36a, block: Block.Lamp, perBlock: 1 });
defineItem({ id: Item.Shovel, name: '삽', mass: 3, kind: 'tool', hex: 0x9aa7b0, tool: 'shovel', quality: 1 });
defineItem({ id: Item.Axe, name: '도끼', mass: 2.5, kind: 'tool', hex: 0xb86b3a, tool: 'axe', quality: 1 });
defineItem({ id: Item.Pickaxe, name: '곡괭이', mass: 4, kind: 'tool', hex: 0x6f7c86, tool: 'pick', quality: 1 });
defineItem({ id: Item.Backpack, name: '배낭', mass: 1.5, kind: 'container', hex: 0x4d6b4a, capacity: 50, reduction: 0.45 });

