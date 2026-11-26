import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { lessonWordFixture } from './fixtures/lessonWordFixture.js';

test('web Word import previews logical parts, gates replacement and supports retry and formula validation', async () => {
  const directory = await mkdtemp(resolve('node_modules/.pdf-import-test-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const keys = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(keys.map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  page.MathJax = { typesetPromise: async roots => {
    for (const node of roots) if (node.textContent.includes('BAD_RENDER')) node.insertAdjacentHTML('beforeend', '<mjx-merror>Unknown command</mjx-merror>');
  } };
  let root;
  try {
    const outfile = join(directory, 'dialog.mjs');
    await build({ entryPoints: ['src/components/LessonPdfImportDialog.jsx'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'pdf-in-browser', setup(builder) {
        builder.onResolve({ filter: /services\/lessonPdfFile$/ }, () => ({ path: 'pdf', namespace: 'fake-pdf' }));
        builder.onLoad({ filter: /.*/, namespace: 'fake-pdf' }, () => ({ contents: `export async function openLessonPdf(file){return {name:file.name,pageCount:2,bytes:new Uint8Array([1]),document:{}};} export async function sliceLessonPdf(){return {base64:'PDF',bytes:new Uint8Array([1])};} export async function cropLessonPdfFigures(){return {};} export async function loadLessonPdfRenderer(){return {promise:Promise.resolve({getPage:async()=>({getViewport:()=>({width:600,height:800}),render:()=>({promise:Promise.resolve(),cancel:()=>{}})})}),destroy:async()=>{}};}`, loader: 'js' }));
      } }] });
    const { default: Dialog } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    const context = { authorId: 'teacher', schoolCode: 'NAN', schoolYear: '2026-2027', grade: '7', subject: 'Toán' };
    const requests = [], saved = [];
    let failSecond = true, badMath = false;
    const requestAI = async payload => {
      requests.push(payload);
      const prompt = payload.contents[0].parts[0].text;
      if (prompt.includes('lập danh mục')) return JSON.stringify({ grade: '7', subject: 'Toán', complete: true, warnings: [], weeks: [1, 2].map(week => ({ week, title: `Bài ${week}`, startPage: week, endPage: week })) });
      const week = Number(/TUẦN (\d+)/.exec(prompt)[1]);
      return JSON.stringify({ week, title: `Bài ${week}`, bodyHtml: String.raw`<p>Tính \(1+1\). ${badMath ? 'BAD_RENDER' : ''}</p>`, answerHtml: '<p>Kết quả là 2.</p>', warnings: [], figures: [], complete: true });
    };
    const props = { context, requestAI, onClose: () => {}, readLessons: async weeks => Object.fromEntries(weeks.map(week => [week, { noteId: `g7_Toán_l${week}`, content: week === 1 ? 'Bài cũ' : '', layoutMode: 'double' }])),
      saveLesson: async row => { if (row.week === 2 && failSecond) throw new Error('Network failed'); saved.push(row); } };
    const render = () => act(async () => root.render(React.createElement(Dialog, props)));
    const buttons = () => [...page.document.querySelectorAll('button')];
    const button = text => buttons().find(node => node.textContent.trim() === text);
    const click = text => act(async () => button(text).click());
    const chooseFile = async () => {
      const input = page.document.querySelector('[aria-label="Chọn PDF hoặc Word bài học"]');
      Object.defineProperty(input, 'files', { configurable: true, value: [lessonWordFixture({body:'<w:p><w:r><w:t>TUẦN 1: Số hữu tỉ</w:t></w:r></w:p><w:p><w:r><w:t>Nội dung tuần thứ nhất.</w:t></w:r></w:p><w:p><w:r><w:t>TUẦN 2: Góc</w:t></w:r></w:p><w:p><w:r><w:t>Nội dung tuần thứ hai.</w:t></w:r></w:p>'})] });
      await act(async () => input.dispatchEvent(new page.Event('change', { bubbles: true })));
      for(let i=0;i<100&&!button('Phân tích các tuần bằng Gemini');i++) await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
    };
    const checkLabel = async text => {
      const label = [...page.document.querySelectorAll('label')].find(node => node.textContent.includes(text));
      await act(async () => label.querySelector('input').click());
    };
    await render(); await chooseFile();
    for(let i=0;i<100&&!button('Phân tích các tuần bằng Gemini');i++) await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
    assert.equal(requests.length, 0, 'choosing a PDF does not automatically transmit it');
    await click('Phân tích các tuần bằng Gemini');
    assert.equal(page.document.querySelectorAll('.pdf-import-table tbody tr').length, 2);
    assert.match(page.document.querySelector('.pdf-import-source').textContent, /Phần 1 \/ 2/);
    assert.match(page.document.querySelector('.pdf-import-source').textContent, /Nội dung tuần thứ nhất/);
    assert.equal(page.document.querySelector('.pdf-import-source canvas'), null);
    assert.equal(page.document.querySelector('.pdf-import-source [role="status"]'), null);
    await click('Tạo bài cho 2 tuần đã chọn');
    assert.equal(requests.length, 3, 'one index request and one bounded request per week');
    assert.equal(saved.length, 0, 'conversion only prepares a preview');
    assert.equal(page.document.querySelector('.teacher-answer-disclosure').open, false);
    assert.equal(button('Lưu 2 tuần vào bài học').disabled, true);
    await checkLabel('Tôi đã đối chiếu');
    assert.equal(button('Lưu 2 tuần vào bài học').disabled, true, 'old content requires explicit replacement');
    await checkLabel('Thay nội dung');
    assert.equal(button('Lưu 2 tuần vào bài học').disabled, false);
    await click('Lưu 2 tuần vào bài học');
    assert.equal(saved.length, 1);
    assert.equal(saved[0].week, 1);
    assert.equal(saved[0].base.content, 'Bài cũ');
    assert.equal(saved[0].html.includes('data-student-visible="false"'), true);
    assert.match(page.document.querySelector('[role="alert"]').textContent, /Đã lưu 1 tuần/);
    assert.equal(page.document.querySelector('[aria-label="Chọn tuần 1"]').disabled, true);
    failSecond = false;
    await checkLabel('Tôi đã đối chiếu'); await click('Lưu 1 tuần vào bài học');
    assert.deepEqual(saved.map(row => row.week), [1, 2], 'retry does not save an already committed week again');

    await act(async () => root.unmount()); root = createRoot(page.document.getElementById('root'));
    await render(); await chooseFile(); await click('Phân tích các tuần bằng Gemini');
    badMath = true;
    await click('Tạo bài cho 2 tuần đã chọn');
    assert.match(page.document.querySelector('.pdf-import-table').textContent, /Cần sửa công thức/);
    assert.equal(button('Lưu 2 tuần vào bài học').disabled, true);
    const reviewLabel = [...page.document.querySelectorAll('label')].find(node => node.textContent.includes('Tôi đã đối chiếu'));
    assert.equal(reviewLabel.querySelector('input').disabled, true, 'rendered MathJax errors block confirmation and saving');
    assert.equal(saved.length, 2);
  } finally {
    if (root) await act(async () => root.unmount());
    page.close();
    for (const key of keys) { if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key]; }
    await rm(directory, { recursive: true, force: true });
  }
});
