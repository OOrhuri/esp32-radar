import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// The demo data and parser are anchored to Israel time.
process.env.TZ = 'Asia/Jerusalem';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
  },
});
