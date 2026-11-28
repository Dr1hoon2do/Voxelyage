/**
 * 내용물이 있는 블록의 칸 정의. 새 블록은 defineBlockState 한 번이면 된다.
 * 칸은 무게(kg)로 세고, 용도에 맞는 재료만 받는다 (accepts).
 */
import { Block } from '../../world/blocks';
import { defineBlockState } from '../../world/blockStates';
import { COOK, FUEL_SECONDS_PER_KG } from './cooking';

/** 화덕: 조리칸(음식, 굽기 재료 2kg)과 연료칸(나무와 숯, 불쏘시개 4kg). 불 붙이기와 굽기는 content/workstations.ts */
defineBlockState({
  block: Block.Stove,
  title: '화덕',
  slots: [
    { name: 'cook', label: '조리칸', capacity: 2, accepts: (item) => COOK[item] !== undefined },
    { name: 'fuel', label: '연료칸', capacity: 4, accepts: (item) => FUEL_SECONDS_PER_KG[item] !== undefined },
  ],
});

/** 물 장치: 물은 아이템이 아니라 상태의 수치(timers.ml, timers.salt)로 들어 있다 (content/workstations.ts). 칸은 증류기의 연료칸뿐이다 */
defineBlockState({ block: Block.WaterBarrel, title: '나무 물통', slots: [] });
defineBlockState({ block: Block.RainCatcher, title: '빗물받이', slots: [] });
defineBlockState({
  block: Block.Distiller,
  title: '증류기',
  slots: [{ name: 'fuel', label: '연료칸', capacity: 4, accepts: (item) => FUEL_SECONDS_PER_KG[item] !== undefined }],
});
