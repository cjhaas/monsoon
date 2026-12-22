import { defineConfig } from '@playwright/test';

// The IPv6 loopback by address: under WSL a closed port on 127.0.0.1 does not refuse a
// connection, and Playwright waits two minutes to learn that nothing is there.
const HOST = '::1';
const PORT = 4179;
const URL = `http://[${HOST}]:${PORT}`;

export default defineConfig({
  testDir: 'tests/screens',
  outputDir: 'test-results',
  // One Electron window at a time: they share the one display.
  workers: 1,
  use: { baseURL: URL },
  // The built page, served as plain files. `npm run test:screens` builds it first.
  webServer: {
    command: `npx vite preview --host ${HOST} --port ${PORT} --strictPort`,
    url: URL,
    reuseExistingServer: false,
  },
  projects: [{ name: 'chromium' }, { name: 'electron' }],
});
