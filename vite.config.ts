import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // GitHub Pages 등 하위 경로 배포 대응
  build: { target: 'es2022' },
  // 멀티플레이: 빌드마다 다른 값. 호스트와 접속자의 게임 버전이 같은지 확인하는 데 쓴다
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup.ts'] },
});
