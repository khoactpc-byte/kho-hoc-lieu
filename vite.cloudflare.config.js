import { mergeConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import base from './vite.config.js';
export default mergeConfig(base, {
  define: { 'import.meta.env.VITE_PROFILE_INTAKE_ENABLED': JSON.stringify('true'), 'import.meta.env.VITE_CLOUD_CORE_ENABLED': JSON.stringify('true') },
  envDir: fileURLToPath(new URL('./.cloudflare-public-env', import.meta.url)),
  envPrefix: 'VITE_', build: { sourcemap: false }
});
