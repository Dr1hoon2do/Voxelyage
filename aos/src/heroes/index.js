import { HERO_DEFS, HERO_KEYS } from './registry.js';
import { vanguard } from './vanguard.js';
import { beta } from './beta.js';
import { harin } from './harin.js';
import { lumina } from './lumina.js';
import { azure } from './azure.js';

Object.assign(HERO_DEFS, { vanguard, beta, harin, lumina, azure });
for (const d of Object.values(HERO_DEFS)) d.jungleItems = ['jtooth', ...d.build.slice(1)];   // 정글러 봇 구매 순서: 시작 아이템만 정글 시작템으로 바꾼다
export { HERO_DEFS, HERO_KEYS };
