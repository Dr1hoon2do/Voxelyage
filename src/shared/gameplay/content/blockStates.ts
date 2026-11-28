/**
 * 내용물이 있는 블록의 칸 정의. 새 블록은 defineBlockState 한 번이면 된다.
 * 칸은 무게(kg)로 세고, 용도에 맞는 재료만 받는다 (accepts).
 */
import { Block } from '../../world/blocks';
import { defineBlockState } from '../../world/blockStates';
import { ITEMS } from '../itemRegistry';
import { Item } from './itemIds';

/** 연료로 쓰는 재료 (나무) */
const FUEL = new Set<number>([Item.Log, Item.Plank, Item.Branch]);

/** 화덕: 조리칸(음식, 굽기 재료 2kg)과 연료칸(나무 4kg). 굽기와 연소는 7단계에서 동작한다 */
defineBlockState({
  block: Block.Stove,
  title: '화덕',
  slots: [
    { name: 'cook', label: '조리칸', capacity: 2, accepts: (item) => ITEMS[item]?.food !== undefined && item !== Item.Rotten },
    { name: 'fuel', label: '연료칸', capacity: 4, accepts: (item) => FUEL.has(item) },
  ],
});
