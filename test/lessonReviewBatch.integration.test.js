import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { memoryStore } from './helpers/memoryStore.js';

const context = { authorId: 'teacher', schoolYear: '2026-2027', schoolCode: 'NAN', grade: '7', subject: 'Toán' };
const makeHtml = week => Array.from({ length: 5 }, (_, i) => `<p>Câu ${i + 1}. Tuần ${week}, tính ${i + 1}+1?</p><p>A. ${i + 2}<br>B. ${i + 3}<br>C. ${i + 4}<br>D. ${i + 5}</p>`).join('') + '<div class="teacher-only"><h3>ĐÁP ÁN</h3><p>1A 2A 3A 4A 5A</p></div>';
const makeResponse = week => JSON.stringify({ complete: true, warnings: [], essays: [], questions: Array.from({ length: 5 }, (_, i) => ({ text: `Tuần ${week}, tính ${i + 1}+1?`, options: { a: `${i + 2}.`, b: `${i + 3}.`, c: `${i + 4}.`, d: `${i + 5}.` }, answer: 'a', explanation: `${i + 1}+1=${i + 2}.` })) });
const isVerification = payload => !!payload.generationConfig.responseSchema?.properties.checks;
const makeVerification = () => JSON.stringify({ complete: true, checks: Array.from({ length: 5 }, (_, i) => ({ number: i + 1,
  wellPosed: true, correctOptions: ['a'], explanation: [{ kind: 'text', value: `Đối chiếu câu ${i + 1}: phương án A đúng.` }] })) });

test('batch menu and dialog preserve single-week flow, retry only failed weeks without another AI call, stop after a week and cancel stale responses', async () => {
  const directory = await mkdtemp(resolve('node_modules/.review-batch-ui-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  page.MathJax = { typesetPromise: async () => {} };
  let root;
  try {
    await build({ entryPoints: ['src/components/LessonReviewBatchDialog.jsx', 'src/components/LessonReviewCreateButton.jsx'], outdir: directory, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', outExtension: { '.js': '.mjs' } });
    const { default: Dialog } = await import(pathToFileURL(join(directory, 'LessonReviewBatchDialog.mjs')));
    const { default: Menu } = await import(pathToFileURL(join(directory, 'LessonReviewCreateButton.mjs')));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    const current = [], batch = [];
    const button = text => [...page.document.querySelectorAll('button')].find(node => node.textContent.trim() === text);
    const click = text => act(async () => button(text).click());
    await act(async () => root.render(React.createElement(Menu, { onCurrent: () => current.push(1), onBatch: () => batch.push(1) })));
    await click('Câu hỏi ôn tập');
    assert.equal(page.document.querySelectorAll('[role="menuitem"]').length, 2);
    await act(async () => page.document.querySelector('[role="menuitem"]').click());
    assert.equal(current.length, 1); assert.equal(batch.length, 0);
    await click('Câu hỏi ôn tập');
    await act(async () => page.document.querySelectorAll('[role="menuitem"]')[1].click());
    assert.equal(batch.length, 1);

    const rows = () => [
      { id: 'existing1', week: 1, status: 'existing', selected: false, title: 'Đã có ôn tập' },
      ...[2, 3].map(week => ({ id: `note${week}`, week, status: 'pending', selected: true, title: `Bài ${week}`, html: `<p>Nội dung tuần ${week}</p>` })),
      { id: 'empty4', week: 4, status: 'empty', selected: false, title: '' }
    ];
    const requests = [], verifications = [], saves = [];
    let failThird = true, delayed, release, shouldDelay = false;
    const service = { scan: async () => rows(), findExisting: async () => null, readSource: async row => row,
      save: async (row, result) => { if (row.week === 3 && failThird) throw new Error('Lỗi lưu thử nghiệm'); saves.push(row.week); return { material: { ...context, lesson: String(row.week), id: `saved${row.week}`, quizData: result.quizData } }; } };
    const requestAI = async (payload, week, signal) => {
      if (isVerification(payload)) { verifications.push(week); return makeVerification(); }
      requests.push(week);
      if (shouldDelay) { delayed = signal; return new Promise(resolve => { release = () => resolve(makeResponse(week)); }); }
      return makeResponse(week);
    };
    const props = { context, service, requestAI, onClose: () => {}, onOpenSaved: () => {}, validateMath: async () => {} };
    const render = key => act(async () => root.render(React.createElement(Dialog, { ...props, key })));
    await render('first');
    assert.equal(page.document.querySelector('[aria-label="Tạo ôn tập tuần 1"]').disabled, true);
    assert.equal(page.document.querySelector('[aria-label="Tạo ôn tập tuần 4"]').disabled, true);
    assert.ok(button('Tạo và lưu 2 tuần'));
    await click('Tạo và lưu 2 tuần');
    assert.deepEqual(requests, [2, 3]); assert.deepEqual(saves, [2]);
    assert.deepEqual(verifications, [2, 3], 'every generated week is independently solved before storage');
    assert.match(page.document.querySelector('.review-batch-row-error').textContent, /Lỗi lưu/);
    failThird = false;
    await click('Tạo và lưu 1 tuần');
    assert.deepEqual(requests, [2, 3], 'failed storage reuses a checked generated result');
    assert.deepEqual(verifications, [2, 3], 'failed storage does not repeat a completed independent check');
    assert.deepEqual(saves, [2, 3], 'successful weeks are not processed again');

    await render('stop'); shouldDelay = true;
    await click('Tạo và lưu 2 tuần');
    await click('Dừng sau tuần này');
    await act(async () => release());
    assert.equal(requests.at(-1), 2);
    assert.deepEqual(saves, [2, 3, 2], 'the current week finishes but the next week is not started');
    assert.ok(button('Tạo và lưu 1 tuần'));
    await click('Tạo và lưu 1 tuần');
    assert.equal(delayed.aborted, false);
    await act(async () => root.unmount()); root = null;
    assert.equal(delayed.aborted, true);
    await act(async () => release());
    assert.deepEqual(saves, [2, 3, 2], 'an answer returning after the dialog closes cannot be saved');

    root = createRoot(page.document.getElementById('root'));
    props.validateMath = undefined; shouldDelay = false;
    page.MathJax.typesetPromise = async roots => { for (const node of roots) node.insertAdjacentHTML('beforeend', '<mjx-merror>Unknown command</mjx-merror>'); };
    await render('bad-math');
    const beforeMathRequests = requests.length;
    await click('Tạo và lưu 2 tuần');
    assert.deepEqual(saves, [2, 3, 2], 'a real renderer failure cannot reach persistence');
    assert.match(page.document.querySelector('.review-batch-row-error').textContent, /không hiển thị/);
    assert.equal(page.document.querySelectorAll('body > [aria-hidden="true"]').length, 0, 'temporary math validation roots are removed');
    page.MathJax.typesetPromise = async () => {};
    await click('Tạo và lưu 2 tuần');
    assert.equal(requests.length - beforeMathRequests, 6, 'each broken week gets one automatic repair; retry after renderer recovery creates a fresh valid draft');
    assert.deepEqual(saves, [2, 3, 2, 2, 3]);
    let quotaRequests = 0;
    props.requestAI = async () => { quotaRequests++; throw new Error('Gemini hết hạn mức quota'); };
    await render('quota'); await click('Tạo và lưu 2 tuần');
    assert.equal(quotaRequests, 1, 'quota exhaustion stops the queue before the next week');
    assert.match(page.document.querySelector('[role="alert"]').textContent, /Đã dừng tại tuần 2/);

    let invalidRequests = 0;
    const manyRows = [...rows(), { id: 'note5', week: 5, status: 'pending', selected: true, html: '<p>Tuần 5</p>' }];
    props.service = { ...service, scan: async () => manyRows };
    props.requestAI = async () => { invalidRequests++; return '{"questions":'; };
    await render('consecutive'); await click('Tạo và lưu 3 tuần');
    assert.equal(invalidRequests, 4, 'each of two failed weeks gets at most one repair before the queue stops');
    assert.match(page.document.querySelector('[role="alert"]').textContent, /2 tuần liên tiếp/);
    assert.match(page.document.querySelector('[aria-label="Tạo ôn tập tuần 5"]').closest('tr').textContent, /Chưa có ôn tập/);
    let truncatedRequests = 0;
    props.requestAI = async () => { truncatedRequests++; throw new Error('AI chưa hoàn tất câu hỏi (MAX_TOKENS).'); };
    await render('truncated'); await click('Tạo và lưu 3 tuần');
    assert.equal(truncatedRequests, 1, 'truncation stops immediately without saving partial output');

    const cachedRows = await Promise.all([9, 10].map(async week => ({ id: `note${week}`, week, status: 'error', selected: true, html: `<p>Bài tuần ${week}</p>`, rawResponse: await readFile(new URL(`./fixtures/review-week-${week}.json`, import.meta.url), 'utf8') })));
    const cacheRequests = [], cacheSaves = [];
    props.service = { scan: async () => cachedRows, findExisting: async () => null, readSource: async row => row,
      save: async (row, result) => { cacheSaves.push({ week: row.week, result }); return { material: { ...context, id: `cached${row.week}`, lesson: String(row.week) } }; } };
    props.requestAI = async (payload, week) => {
      if (isVerification(payload)) return makeVerification();
      cacheRequests.push(week);
      const data = JSON.parse(makeResponse(week));
      for (const question of data.questions) {
        question.text = [{ kind: 'text', value: question.text }];
        question.options = Object.fromEntries(Object.entries(question.options).map(([id, value]) => [id, [{ kind: 'math', value }]]));
        question.explanation = [{ kind: 'text', value: question.explanation }];
      }
      return JSON.stringify(data);
    };
    await render('cached-formatting'); await click('Tạo và lưu 2 tuần');
    assert.deepEqual(cacheRequests, [9], 'only the ambiguous old response needs another AI call');
    assert.deepEqual(cacheSaves.map(item => item.week), [9, 10]);
    assert.match(cacheSaves[1].result.content, /Đối chiếu câu 1/, 'the old damaged explanation is replaced by the independently checked solution');
    assert.equal(cacheSaves[1].result.quizData.questions.length, 5);
    props.service = { ...props.service, scan: async () => [cachedRows[1]], readSource: async row => ({ ...row, html: '<p>Bài tuần 10 đã sửa</p>' }) };
    await render('changed-cached-source'); await click('Tạo và lưu 1 tuần');
    assert.deepEqual(cacheRequests, [9, 10], 'a changed lesson source never reuses the old response');
  } finally {
    if (root) await act(async () => root.unmount());
    page.close();
    for (const name of names) { if (previous[name] === undefined) delete globalThis[name]; else globalThis[name] = previous[name]; }
    await rm(directory, { recursive: true, force: true });
  }
});

test('legacy persistence avoids duplicate batches, preserves other materials and refuses changed sources and local drafts', async () => {
  const directory = await mkdtemp(resolve('node_modules/.review-batch-store-'));
  const store = memoryStore(), root = 'artifacts/offline/public/data';
  globalThis.__reviewBatchStore = store;
  try {
    const outfile = join(directory, 'service.mjs');
    await build({ entryPoints: ['src/services/lessonReviewBatch.js'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', plugins: [{ name: 'offline-firestore', setup(builder) {
      builder.onResolve({ filter: /^firebase\/firestore$|config\/firebase$/ }, args => ({ path: args.path, namespace: 'fake' }));
      builder.onLoad({ filter: /.*/, namespace: 'fake' }, args => ({ contents: args.path === 'firebase/firestore' ? `const s=globalThis.__reviewBatchStore; export const collection=(_db,...parts)=>s.collection(parts.join('/')); export const doc=(...args)=>args.length===2&&args[0]?.path?s.doc(args[0].path+'/'+args[1]):s.doc(args.slice(1).join('/')); export const where=(key,op,value)=>({key,op,value}); export const query=(c,...filters)=>filters.reduce((r,f)=>r.where(f.key,f.op,f.value),c); export const getDocsFromServer=q=>q.get(); export const getDoc=r=>r.get(); export const runTransaction=(_db,cb)=>s.runTransaction(cb);` : 'export const db={};export const appId="offline";', loader: 'js' }));
    } }] });
    const { createLessonReviewBatchService } = await import(pathToFileURL(outfile));
    const source = '<p>Lesson original</p>', id = 'g7_Toán_l2';
    store.put(`${root}/lesson_notes/${id}`, { ...context, content: source, lesson: '2' });
    store.put(`${root}/materials/attachment`, { ...context, type: 'pdf', lesson: '2', url: 'keep-url' });
    let allowed = true, dirty = false;
    const service = createLessonReviewBatchService({ context, serverEnabled: false, assertScope: () => { if (!allowed) throw new Error('scope changed'); }, hasDraft: () => dirty });
    const row = { id, week: 2, html: source }, result = { content: makeHtml(2), quizData: { questions: [{ text: 'Question' }] } };
    const responses = await Promise.all([service.save(row, result), service.save(row, result)]);
    assert.equal(responses.filter(response => response.skipped).length, 1);
    assert.equal((await store.collection(`${root}/materials`).get()).size, 2);
    assert.equal(store.get(`${root}/materials/attachment`).url, 'keep-url');
    assert.equal((await service.scan()).find(item => item.week === 2).status, 'existing');
    assert.equal((await service.save(row, result)).skipped, true);
    const created = responses.find(response => !response.skipped).material;
    assert.equal((await service.readGenerated({ ...row, material: created })).id, created.id);
    const edited = await service.saveEdited(row, { ...result, content: 'Corrected content' }, created);
    assert.equal(store.get(`${root}/materials/${created.id}`).content, 'Corrected content');
    assert.equal(edited.material.id, created.id, 'editing updates the existing review instead of adding another');
    assert.equal((await store.collection(`${root}/materials`).get()).size, 2);
    store.put(`${root}/materials/${created.id}`, { ...edited.material, updatedAt: 999 });
    await assert.rejects(service.saveEdited(row, result, edited.material), /vừa thay đổi/);
    await assert.rejects(service.readGenerated({ ...row, material: { id: 'attachment' } }), /Chỉ sửa bộ ôn tập/);
    await assert.rejects(service.saveEdited(row, result, { ...edited.material, authorId: 'someone-else' }), /Chỉ sửa bộ ôn tập/);
    store.put(`${root}/lesson_notes/g7_Toán_l3`, { ...context, content: 'new source', lesson: '3' });
    await assert.rejects(service.save({ id: 'g7_Toán_l3', week: 3, html: 'old source' }, result), /Bài học vừa thay đổi/);
    dirty = true; await assert.rejects(service.readSource(row), /bản nháp/); dirty = false;
    allowed = false; await assert.rejects(service.save(row, result), /scope changed/);
  } finally { delete globalThis.__reviewBatchStore; await rm(directory, { recursive: true, force: true }); }
});
