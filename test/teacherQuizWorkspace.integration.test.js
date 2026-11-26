import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act, useEffect, useRef, useState } from 'react';
import { JSDOM } from 'jsdom';

test('teacher quiz tabs use real App handlers, retain unsaved editors, and never publish on tab selection', async () => {
  const directory = await mkdtemp(resolve('node_modules/.teacher-quiz-workspace-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const names = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  let root;
  try {
    const outfile = join(directory, 'workspace.mjs');
    await build({ entryPoints: ['src/components/TeacherQuizWorkspace.jsx'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic' });
    const { default: Workspace, TeacherQuizPublishPanel: Publish } = await import(pathToFileURL(outfile));
    const source = (await readFile('src/App.jsx', 'utf8')).replace(/\r\n?/g, '\n');
    const switchSource = source.slice(source.indexOf('  const selectTeacherQuizWorkspaceTab ='), source.indexOf('  const confirmQuizReset ='));
    const refreshSource = source.slice(source.indexOf('  const refreshQuizHtmlFromEditors ='), source.indexOf('\n  useEffect(() => {', source.indexOf('  const refreshQuizHtmlFromEditors =')));
    const calls = { publish: 0, hide: 0 };
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    function Editors({ questionRef, answerRef, question, answer }) {
      useEffect(() => { questionRef.current.innerHTML = question; questionRef.current.setAttribute('data-loaded-id', 'fixture'); answerRef.current.innerHTML = answer; }, [questionRef, answerRef, question, answer]);
      return React.createElement(React.Fragment, null, React.createElement('div', { ref: questionRef, contentEditable: true, 'aria-label': 'Soạn đề' }), React.createElement('div', { ref: answerRef, contentEditable: true, 'aria-label': 'Đáp án' }));
    }
    function Harness() {
      const [showQuizEditor, setShowQuizEditor] = useState(true), [showQuizComposeWorkspace, setShowQuizComposeWorkspace] = useState(true), [showQuizWorkWorkspace, setShowQuizWorkWorkspace] = useState(false);
      const [quizTeacherTab, setQuizTeacherTab] = useState('compose'), [showQuizResults, setShowQuizResults] = useState(false), [showSelfQuizBuilder, setShowSelfQuizBuilder] = useState(false), [showHandwrittenSubmissions, setShowHandwrittenSubmissions] = useState(false);
      const [quizQuestionHtml, setQuizQuestionHtml] = useState(''), [quizAnswerHtml, setQuizAnswerHtml] = useState(''), [quizHtml, setQuizHtml] = useState('');
      const quizEditorRef = useRef(null), quizAnswerEditorRef = useRef(null);
      const context = { quizEditorRef, quizAnswerEditorRef, quizQuestionHtml, quizAnswerHtml, setQuizQuestionHtml, setQuizAnswerHtml, setQuizHtml,
        quizId: 'fixture', isLoadingQuiz: false,
        showQuizComposeWorkspace, showQuizWorkWorkspace, quizTeacherTab, showQuizResults,
        composeQuizContent: (question, answer) => question + '|' + answer, useCallback: fn => fn, pendingHandwrittenSubmissionCount: 2,
        prepareQuizPublish: () => {},
        setShowQuizEditor, setShowQuizComposeWorkspace, setShowQuizWorkWorkspace, setQuizTeacherTab, setShowQuizResults, setShowSelfQuizBuilder, setShowHandwrittenSubmissions };
      const handlers = Function(...Object.keys(context), refreshSource + switchSource + ';return {selectTeacherQuizWorkspaceTab,closeTeacherQuizWorkspace,teacherQuizWorkspaceTab};')(...Object.values(context));
      return React.createElement(React.Fragment, null,
        React.createElement('button', { onClick: () => handlers.selectTeacherQuizWorkspaceTab('compose') }, 'Tạo bài kiểm tra'),
        React.createElement('output', { 'aria-label': 'Bản nháp' }, quizHtml),
        (showQuizEditor || showQuizComposeWorkspace || showQuizWorkWorkspace) && React.createElement(Workspace, { activeTab: handlers.teacherQuizWorkspaceTab, onTabChange: handlers.selectTeacherQuizWorkspaceTab, onClose: handlers.closeTeacherQuizWorkspace,
          context: 'Toán · Lớp 8A · Tuần 2', scoreCount: 3, pendingCount: 2,
          compose: React.createElement(Editors, { questionRef: quizEditorRef, answerRef: quizAnswerEditorRef, question: quizQuestionHtml, answer: quizAnswerHtml }),
          work: React.createElement('div', null, showQuizResults ? 'Bảng điểm' : showSelfQuizBuilder ? 'Soạn trắc nghiệm' : showHandwrittenSubmissions ? 'Bài tự luận' : 'Bài làm tự động'),
          publish: React.createElement(Publish, { published: true, hasContent: !!quizQuestionHtml, onHide: () => calls.hide++, onPreview: () => {} }, React.createElement('button', { onClick: () => calls.publish++ }, 'Phát đề ngay')) }));
    }
    await act(async () => root.render(React.createElement(Harness)));
    const tab = key => page.document.getElementById(`teacher-quiz-tab-${key}`);
    const clickTab = key => act(async () => tab(key).click());
    const originalEditor = page.document.querySelector('[aria-label="Soạn đề"]');
    originalEditor.innerHTML = '<p>Đề đang soạn x<sup>2</sup></p>';
    page.document.querySelector('[aria-label="Đáp án"]').innerHTML = String.raw`<p>\(x^{2}\)</p>`;
    assert.equal(page.document.querySelectorAll('[role="tab"]').length, 3);
    await clickTab('scores');
    assert.equal(page.document.getElementById('teacher-quiz-pane-compose').hidden, true);
    assert.equal(page.document.querySelector('[aria-label="Soạn đề"]'), originalEditor, 'switching tabs does not remount the editor');
    assert.ok(page.document.getElementById('teacher-quiz-pane-scores').textContent.includes('Bảng điểm'));
    await clickTab('publish'); assert.deepEqual(calls, { publish: 0, hide: 0 });
    await act(async () => [...page.document.querySelectorAll('button')].find(el => el.textContent === 'Phát đề ngay').click());
    assert.equal(calls.publish, 1); assert.equal(calls.hide, 0);
    await clickTab('compose'); assert.equal(originalEditor.innerHTML, '<p>Đề đang soạn x<sup>2</sup></p>');
    await act(async () => tab('compose').dispatchEvent(new page.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    assert.equal(tab('publish').getAttribute('aria-selected'), 'true');
    await act(async () => tab('publish').dispatchEvent(new page.KeyboardEvent('keydown', { key: 'End', bubbles: true })));
    assert.equal(tab('scores').getAttribute('aria-selected'), 'true');
    await act(async () => tab('scores').dispatchEvent(new page.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    assert.equal(tab('compose').getAttribute('aria-selected'), 'true');
    await act(async () => page.document.querySelector('[aria-label="Đóng bảng bài kiểm tra"]').click());
    assert.equal(page.document.querySelector('[role="dialog"]'), null);
    assert.ok(page.document.querySelector('output').textContent.includes('x<sup>2</sup>'));
    await act(async () => [...page.document.querySelectorAll('button')].find(el => el.textContent === 'Tạo bài kiểm tra').click());
    assert.equal(page.document.querySelector('[aria-label="Soạn đề"]').innerHTML, '<p>Đề đang soạn x<sup>2</sup></p>');
    assert.ok(page.document.querySelector('[aria-label="Đáp án"]').innerHTML.includes('x^{2}'));
  } finally {
    if (root) await act(async () => root.unmount());
    page.close(); for (const name of names) { if (previous[name] === undefined) delete globalThis[name]; else globalThis[name] = previous[name]; }
    await rm(directory, { recursive: true, force: true });
  }
});

test('opening directly in grading initializes hidden source, and loading placeholders never become quiz content', async () => {
  const page = new JSDOM('<div id="source"></div>').window;
  try {
    const source = (await readFile('src/App.jsx', 'utf8')).replace(/\r\n?/g, '\n');
    const condition = source.indexOf("    if (role !== 'teacher' || !quizEditorRef.current || !quizId || !(showQuizEditor");
    assert.ok(condition >= 0);
    const effectStart = source.lastIndexOf('  useEffect(() => {', condition);
    const effectEnd = source.indexOf('\n\n  useEffect', condition);
    const initialize = source.slice(effectStart, effectEnd);
    const ref = { current: page.document.getElementById('source') };
    const state = { question: '<p>Đề đã tải</p>', answer: 'Đáp án', html: 'saved' };
    const values = { role: 'teacher', quizEditorRef: ref, quizId: 'exam', showQuizEditor: false, showQuizComposeWorkspace: false, showQuizWorkWorkspace: true,
      isLoadingQuiz: false, quizHtml: state.question, useEffect: fn => fn(), extractQuizAttachments: () => [], setQuizAttachments: () => {},
      syncQuizPartsFromContent: content => { ref.current.innerHTML = content; } };
    Function(...Object.keys(values), initialize)(...Object.values(values));
    assert.equal(ref.current.innerHTML, '<p>Đề đã tải</p>');
    assert.equal(ref.current.getAttribute('data-loaded-id'), 'exam');
    const refreshStart = source.indexOf('  const refreshQuizHtmlFromEditors =');
    const refresh = source.slice(refreshStart, source.indexOf('\n  useEffect(() => {', refreshStart));
    const context = { quizEditorRef: ref, quizAnswerEditorRef: { current: null }, quizQuestionHtml: state.question, quizAnswerHtml: state.answer,
      quizId: 'exam', isLoadingQuiz: true, useCallback: fn => fn, composeQuizContent: (question, answer) => question + '|' + answer,
      setQuizQuestionHtml: value => { state.question = value; }, setQuizAnswerHtml: value => { state.answer = value; }, setQuizHtml: value => { state.html = value; } };
    ref.current.innerHTML = '<p>Đang tải bài kiểm tra...</p>'; ref.current.removeAttribute('data-loaded-id');
    const capture = Function(...Object.keys(context), refresh + ';return refreshQuizHtmlFromEditors;')(...Object.values(context));
    assert.equal(capture(), '<p>Đề đã tải</p>|Đáp án');
    assert.equal(state.html, 'saved'); assert.equal(state.question, '<p>Đề đã tải</p>');
  } finally { page.close(); }
});
