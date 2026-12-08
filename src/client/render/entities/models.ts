/** 엔티티 모델 등록. 새 종류(동물, 물고기 …)의 모델 클래스는 여기서 defineEntityModel 로 더한다. */
import { defineEntityModel } from './entityModel';
import { HumanoidModel } from './humanoidModel';

import { BobberModel } from './bobberModel';
import { BulletModel, CannonballModel, RockModel } from './projectileModels';
import { MonsterModel } from './monsterModels';
import { ThrownRock } from '../../../shared/entity/thrownRock';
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
defineEntityModel('rock', (e) => (e instanceof ThrownRock ? new RockModel(e.color, e.size) : new RockModel(0x7a7a80, 0.5)));
