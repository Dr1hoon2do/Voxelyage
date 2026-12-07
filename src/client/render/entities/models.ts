/** 엔티티 모델 등록. 새 종류(동물, 물고기 …)의 모델 클래스는 여기서 defineEntityModel 로 더한다. */
import { defineEntityModel } from './entityModel';
import { HumanoidModel } from './humanoidModel';

import { BobberModel } from './bobberModel';
import { BulletModel, CannonballModel } from './projectileModels';
import { MonsterModel } from './monsterModels';
import { FishModel, GullModel, LandAnimalModel } from './animalModels';

defineEntityModel('npc', (e) => new HumanoidModel(e));
defineEntityModel('crew', (e) => new HumanoidModel(e));
defineEntityModel('bobber', () => new BobberModel());
defineEntityModel('bullet', () => new BulletModel());
defineEntityModel('fish', (e) => new FishModel(e));
defineEntityModel('seagull', () => new GullModel());
defineEntityModel('animal', (e) => new LandAnimalModel(e));
defineEntityModel('cannonball', () => new CannonballModel());
defineEntityModel('monster', (e) => new MonsterModel(e));
