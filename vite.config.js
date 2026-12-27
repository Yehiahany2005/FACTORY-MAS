import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The Station Builder page (agent.html) talks to the agent server (npm run agent, agent/server/).
// Inside docker compose the server runs on the host: see agent/server/README.md.
const AGENT_URL = process.env.TWINGEN_AGENT_URL ?? 'http://127.0.0.1:5175';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        // index.html forwards to the Station Builder; station.html is the Station viewer.
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        agent: fileURLToPath(new URL('./agent.html', import.meta.url)),
        station: fileURLToPath(new URL('./station.html', import.meta.url)),
      },
    },
  },
  server: {
    // Versions of a line being edited are new folders, never changed files: nothing to reload for.
    watch: { ignored: ['**/src/station/drafts*/**', '**/agent/edits/**', '**/agent/builds/**'] },
    proxy: {
      '/agent-api': { target: AGENT_URL, changeOrigin: false },
    },
  },
});
