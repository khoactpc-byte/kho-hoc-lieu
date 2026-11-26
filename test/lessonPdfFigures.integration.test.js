import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

test('PDF figure cropping uses normalized page coordinates and destroys the loading task on success and rendering failure', async () => {
  const directory = await mkdtemp(resolve('node_modules/.pdf-crop-test-'));
  const previousDocument = globalThis.document;
  const draws = [];
  let destroyed = 0, fail = false;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: (...args) => draws.push(args.slice(1)) }), toDataURL: () => 'data:image/jpeg;base64,AA==' }) };
  globalThis.__pdfCropTest = { getDocument: () => ({ promise: Promise.resolve({ getPage: async () => ({ getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }), render: () => ({ promise: fail ? Promise.reject(new Error('bad page')) : Promise.resolve() }), cleanup: () => {} }) }), destroy: async () => { destroyed++; } }) };
  try {
    const outfile = join(directory, 'crop.mjs');
    await build({ entryPoints: ['src/services/lessonPdfFile.js'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external',
      plugins: [{ name: 'pdf-renderer', setup(builder) {
        builder.onResolve({ filter: /^pdfjs-dist/ }, args => ({ path: args.path, namespace: 'fake-pdfjs' }));
        builder.onLoad({ filter: /.*/, namespace: 'fake-pdfjs' }, args => ({ contents: args.path.includes('?url') ? 'export default "worker.mjs";' : 'export const getDocument=globalThis.__pdfCropTest.getDocument; export const GlobalWorkerOptions={};', loader: 'js' }));
      } }] });
    const { cropLessonPdfFigures } = await import(pathToFileURL(outfile));
    const figures = [{ id: 'h1', page: 1, box: [100, 200, 500, 800] }];
    assert.deepEqual(await cropLessonPdfFigures(new Uint8Array([1, 2]), figures), { h1: 'data:image/jpeg;base64,AA==' });
    assert.deepEqual(draws[0], [240, 160, 720, 640, 0, 0, 720, 640]);
    assert.equal(destroyed, 1);
    fail = true;
    await assert.rejects(cropLessonPdfFigures(new Uint8Array([1, 2]), figures), /bad page/);
    assert.equal(destroyed, 2, 'cleanup does not mask rendering errors with a missing document.destroy method');
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    delete globalThis.__pdfCropTest;
    await rm(directory, { recursive: true, force: true });
  }
});
