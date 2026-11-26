import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act, useRef, useState } from 'react';
import { JSDOM } from 'jsdom';
import { createQuizContentTools, QUIZ_ANSWER_MATH_INSTRUCTION } from '../src/utils/quizContent.js';
import { createHtmlSanitizer } from '../src/utils/safeHtml.js';
import { studentHtml } from '../netlify/lib/studentHtml.mjs';

test('AI answer renders immediately in the composer while editing and saving retain the original TeX', async () => {
  const directory = await mkdtemp(resolve('node_modules/.answer-editor-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(names.map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  const tools = createQuizContentTools(page), sanitize = createHtmlSanitizer(page);
  const question = '<p>Nhân hai đơn thức: 5x<sup>2</sup>y và 2xy<sup>2</sup>.</p>';
  const response = String.raw`**ĐÁP ÁN - BIỂU ĐIỂM**
Câu a) (1,0 điểm): \(5x^2y \cdot 2xy^2 = 10x^3y^3\).
Câu b) (1,0 điểm): \(\frac{3}{4}xy \cdot 8x^3y^2 = 6x^4y^3\).`;
  const typesetRoots = [], requests = [], notifications = [];
  let root, resolveGeneration, rejectGeneration, currentAnswerRef, composed = '';
  page.MathJax = { typesetPromise: async roots => {
    typesetRoots.push(...roots);
    roots.forEach(node => { node.innerHTML = '<mjx-container>10x³y³; ¾xy × 8x³y² = 6x⁴y³</mjx-container>'; });
  } };
  try {
    const source = (await readFile('src/App.jsx', 'utf8')).replace(/\r\n?/g, '\n');
    const handlerSource = source.slice(source.indexOf('  const handleGenerateQuizAnswer = async'), source.indexOf('  const handleOpenAiModal ='));
    const promptSource = source.slice(source.indexOf('  const buildQuizAnswerPrompt ='), source.indexOf('  const textToPasteHtml ='));
    assert.ok(handlerSource.includes('formatQuizAiText') && promptSource.includes('DE KIEM TRA:'));
    const outfile = join(directory, 'editor.mjs');
    await build({ entryPoints: ['src/components/QuizAnswerEditor.jsx'], outfile, bundle: true, format: 'esm', platform: 'node', packages: 'external', jsx: 'automatic' });
    const { default: Editor } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    function Harness({ initial = '' }) {
      const [html, setHtml] = useState(initial), [generating, setGenerating] = useState(false), editorRef = useRef(null);
      currentAnswerRef = editorRef;
      const values = { quizEditorRef: { current: { innerHTML: question } }, quizAnswerEditorRef: editorRef,
        quizQuestionHtml: question, quizAnswerHtml: html, selectedGrade: '8', selectedSubject: 'Toán',
        stripHtmlToText: tools.promptText, quizHtmlToPromptText: tools.promptText,
        getFormulaFormatInstruction: () => QUIZ_ANSWER_MATH_INSTRUCTION, IS_LOCAL_PREVIEW: false,
        setIsGeneratingQuizAnswer: setGenerating, setQuizAnswerHtml: setHtml, setQuizHtml: value => { composed = value; },
        showNotification: (...args) => notifications.push(args), sanitizeHtml: sanitize,
        formatQuizAiText: tools.formatAi, composeQuizContent: tools.compose,
        generateWithGeminiFallback: payload => { requests.push(payload); return new Promise((res, rej) => { resolveGeneration = res; rejectGeneration = rej; }); },
        extractAiText: data => data.text, getAiEmptyReason: () => 'Empty' };
      const generate = new Function(...Object.keys(values), `${promptSource}\n${handlerSource}\nreturn handleGenerateQuizAnswer;`)(...Object.values(values));
      return React.createElement(Editor, { html, editorRef, generating, onGenerate: generate,
        onInput: () => setHtml(editorRef.current.innerHTML), onPaste: () => {} });
    }
    const button = name => [...page.document.querySelectorAll('button')].find(node => node.textContent.trim() === name);
    const click = name => act(async () => { button(name).click(); });
    const preview = () => page.document.querySelector('.quiz-answer-preview');
    await act(async () => root.render(React.createElement(Harness)));
    assert.equal(currentAnswerRef.current.hidden, false, 'empty answer can be written');
    await act(async () => {
      currentAnswerRef.current.innerHTML = '<p>Đáp án đang soạn</p>';
      currentAnswerRef.current.dispatchEvent(new page.Event('input', { bubbles: true }));
    });
    assert.equal(currentAnswerRef.current.hidden, false, 'typing the first character must not hide the editor');
    await click('Tạo đáp án bằng AI');
    assert.equal(button('Đang tạo đáp án...').disabled, true);
    assert.ok(requests[0].contents[0].parts[0].text.includes('5x^{2}y và 2xy^{2}'));
    await act(async () => { resolveGeneration({ data: { text: response } }); });
    assert.ok(preview()?.querySelector('mjx-container'), 'the answer is typeset inside the composer without opening another dialog');
    assert.equal(currentAnswerRef.current.hidden, true);
    assert.ok(currentAnswerRef.current.textContent.includes(String.raw`\frac{3}{4}`));
    assert.equal(currentAnswerRef.current.querySelector('mjx-container'), null, 'MathJax never changes editable/storage HTML');
    assert.ok(typesetRoots.every(node => node.classList.contains('quiz-answer-preview')));
    assert.ok(composed.includes(String.raw`\frac{3}{4}`));
    assert.equal(composed.includes('mjx-container'), false);
    assert.equal(studentHtml(composed).includes('ĐÁP ÁN'), false);
    const generated = currentAnswerRef.current.innerHTML;
    await click('Chỉnh sửa đáp án');
    assert.equal(currentAnswerRef.current.hidden, false);
    assert.equal(currentAnswerRef.current.innerHTML, generated, 'opening the source keeps exact formula markup');
    await act(async () => {
      currentAnswerRef.current.innerHTML = `${generated}<p>Ghi chú chấm bài.</p>`;
      currentAnswerRef.current.dispatchEvent(new page.Event('input', { bubbles: true }));
    });
    await click('Xem công thức');
    assert.ok(preview()?.querySelector('mjx-container'));
    assert.ok(currentAnswerRef.current.innerHTML.includes('Ghi chú chấm bài.'));
    assert.equal(currentAnswerRef.current.querySelector('mjx-container'), null);
    await click('Chỉnh sửa đáp án');
    const beforeFailure = currentAnswerRef.current.innerHTML;
    await click('Tạo đáp án bằng AI');
    await act(async () => { rejectGeneration(new Error('Offline')); });
    assert.equal(currentAnswerRef.current.hidden, false, 'a failed generation keeps the existing answer and edit mode');
    assert.equal(currentAnswerRef.current.innerHTML, beforeFailure);
    assert.ok(notifications.some(([text]) => text.includes('Offline')));
    await act(async () => root.render(React.createElement(Harness, { key: 'reopened', initial: generated })));
    assert.ok(preview()?.querySelector('mjx-container'), 'saved answers also open with rendered formulas');
    assert.equal(currentAnswerRef.current.innerHTML, generated);
  } finally {
    if (root) await act(async () => root.unmount());
    names.forEach(key => { if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key]; });
    page.close(); await rm(directory, { recursive: true, force: true });
  }
});
