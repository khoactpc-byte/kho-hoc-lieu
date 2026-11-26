import { build } from 'esbuild';
import { resolve } from 'node:path';
export async function buildCloudflareBackend() {
  const options = { bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, external: ['node:*'], inject: ['cloudflare/backend/globals.mjs'],
    plugins: [{ name: 'cloudflare-google-transport', setup(builder) {
      builder.onResolve({ filter: /^firebase-admin\/firestore$/ }, () => ({ path: resolve('cloudflare/backend/firestore.mjs') }));
      builder.onResolve({ filter: /(?:^|\/)firebase(?:Server|Store)\.mjs$/ }, () => ({ path: 'injected-server-context', namespace: 'cloudflare' }));
      builder.onLoad({ filter: /.*/, namespace: 'cloudflare' }, () => ({ contents: 'const missing=()=>{throw new Error("Cloudflare server context must be explicitly injected");};export const firebaseServer=missing,firebaseStore=missing,verifyStaffSession=missing,verifyStudentSession=missing;', loader: 'js' }));
    } }] };
  await build({ ...options, entryPoints: ['cloudflare/gateway.mjs'], outfile: 'dist/_worker.js' });
  await build({ ...options, entryPoints: ['cloudflare/background-worker.mjs'], outfile: '.cloudflare-artifacts/background-worker.mjs' });
}
