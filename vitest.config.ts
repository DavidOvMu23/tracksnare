/** Test runner settings (tests live in test/). */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: process.env.LIVE ? ['scripts/**/*.spec.ts'] : ['test/**/*.test.ts'] },
});
