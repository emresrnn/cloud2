import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // Read ports from the root .env, the same file the server uses.
  const env = { ...loadEnv(mode, '..', ''), ...process.env };
  const apiPort = env.PORT || '3001';
  // 127.0.0.1, not localhost: on Windows "localhost" resolves to IPv6 (::1) first.
  const target = env.API_URL || `http://127.0.0.1:${apiPort}`;

  return {
    plugins: [react()],
    server: {
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
      proxy: {
        '/api': target,
        '/socket.io': { target, ws: true },
      },
    },
  };
});
