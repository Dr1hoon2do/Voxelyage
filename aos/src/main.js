import './heroes/index.js';   // 영웅 정의 등록 (HERO_DEFS 채우기)
import { game } from './core/Game.js';

game.boot().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', '<pre style="position:fixed;left:8px;top:8px;color:#f88;z-index:99">' + (e && e.stack || e) + '</pre>'); });
