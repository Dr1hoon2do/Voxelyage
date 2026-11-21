import { Game } from './game';

const game = new Game();
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__vox = game;
