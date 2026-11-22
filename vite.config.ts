import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // GitHub Pages 등 하위 경로 배포 대응
  build: { target: 'es2022' },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup.ts'] },
});
