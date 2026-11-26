import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { lessonColumnCount } from '../src/utils/lessonLayout.js';

const lesson = '<h2>Thứ tự và các phép tính trong tập hợp số tự nhiên</h2>'
  + Array.from({ length: 20 }, (_, index) => `<p>Mục ${index + 1}: Tính chất giao hoán ${String.raw`\(a + b = b + a\)`}</p>`).join('');

test('automatic layout keeps short notes and wide media readable, while adapting to a narrow panel', () => {
  assert.equal(lessonColumnCount(lesson, 1200), 2);
  assert.equal(lessonColumnCount(lesson, 390), 1);
  assert.equal(lessonColumnCount(lesson, 800, 'double'), 1);
  assert.equal(lessonColumnCount('<p>Ghi nhớ một công thức.</p>', 1200), 1);
  for (const media of ['<img src="fixture.png">', '<table><tr><td>Bảng số liệu</td></tr></table>', '<iframe title="Tài liệu"></iframe>']) {
    assert.equal(lessonColumnCount(lesson + media, 1200), 1);
    assert.equal(lessonColumnCount(lesson + media, 1200, 'double'), 2);
  }
});

test('real lesson editor preserves unsaved HTML and its DOM when changing columns, resizing and switching roles', async () => {
  const directory = await mkdtemp(resolve('node_modules/.lesson-layout-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const keys = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(keys.map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  let root;
  const observers = new Set();
  page.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.add(this); }
    observe() {}
    disconnect() { observers.delete(this); }
  };
  page.Element.prototype.getBoundingClientRect = function () {
    const width = Number(this.closest('[data-fixture-width]')?.getAttribute('data-fixture-width') || 1200);
    return { width, height: 600, x: 0, y: 0, top: 0, right: width, bottom: 600, left: 0 };
  };
  try {
    const app = await readFile('src/App.jsx', 'utf8');
    const start = app.indexOf('<div ref={lessonLayout.containerRef} className="lesson-layout');
    const end = app.indexOf("\n\n              {role !== 'teacher' && currentQuickQuizMaterials", start);
    assert.ok(start > 0 && end > start);
    const block = app.slice(start, end);
    const fixture = `import React, {useEffect, useRef, useState} from 'react';
import useLessonLayout from './src/hooks/useLessonLayout';
import LessonLayoutControl from './src/components/LessonLayoutControl';
import {sanitizeHtml} from './src/utils/safeHtml';
export default function Fixture({html, width=1200, role='teacher', canWriteCurrentSchoolYear=true, onInput=()=>{}}) {
  const [noteHtml,setNoteHtml]=useState(html), contentEditableRef=useRef(null), studentContentRef=useRef(null);
  const lessonLayout=useLessonLayout(noteHtml), isEditorExpanded=false, selectedImage=null, isPastingImage=false;
  const lessonRemoval={busy:false},lessonMathEnabled=true;
  const lessonEditorView={showEditor:true,edit:()=>{}}, studentNoteHtml=sanitizeHtml(noteHtml);
  const handleEditorInput=()=>{onInput();setNoteHtml(contentEditableRef.current.innerHTML);};
  const handlePaste=()=>{}, handleEditorImageClick=()=>{};
  useEffect(()=>{if(contentEditableRef.current)contentEditableRef.current.innerHTML=noteHtml;},[role]);
  return <section className={role==='teacher'?'teacher-portal':'student-portal'} data-fixture-width={width}><LessonLayoutControl mode={lessonLayout.mode} columns={lessonLayout.columns} onChange={lessonLayout.setMode}/>${block}</section>;
}`;
    await build({ stdin: { contents: fixture, resolveDir: resolve('.'), sourcefile: 'lesson-layout-fixture.jsx', loader: 'jsx' }, outfile: join(directory, 'fixture.mjs'), absWorkingDir: resolve('.'), tsconfigRaw: {}, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic' });
    const { default: Fixture } = await import(pathToFileURL(join(directory, 'fixture.mjs')));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    let inputCount = 0;
    const render = (props = {}) => act(async () => root.render(React.createElement(Fixture, { html: lesson, onInput: () => inputCount++, ...props })));
    const resize = () => act(async () => observers.forEach(observer => observer.callback()));
    const choose = async mode => act(async () => {
      const select = page.document.querySelector('[aria-label="Bố cục bài học"]');
      select.value = mode; select.dispatchEvent(new page.Event('change', { bubbles: true }));
    });
    await render();
    const editor = page.document.getElementById('teacher-editor-box');
    assert.equal(editor.dataset.columns, '2');
    editor.innerHTML += String.raw`<p>Bản đang sửa: \(\frac{3}{4}x^{2}\)</p>`;
    await act(async () => editor.dispatchEvent(new page.Event('input', { bubbles: true })));
    const unsaved = editor.innerHTML;
    assert.equal(inputCount, 1);
    await choose('single'); assert.equal(editor.dataset.columns, '1');
    await choose('double'); assert.equal(editor.dataset.columns, '2');
    await render({ width: 390 }); await resize();
    assert.equal(editor.dataset.columns, '1', 'manual two columns still collapses on phones');
    assert.equal(editor.innerHTML, unsaved);
    assert.equal(page.document.getElementById('teacher-editor-box'), editor, 'layout changes must not remount the contentEditable');
    assert.equal(inputCount, 1, 'changing layout must never trigger a save/input');
    await render({ canWriteCurrentSchoolYear: false });
    assert.equal(editor.getAttribute('contenteditable'), 'false', 'a locked year cannot leave the editor writable');
    assert.equal(editor.innerHTML, unsaved);
    await render({ width: 1200, role: 'student' }); await resize();
    const reading = page.document.querySelector('#lesson-section .lesson-column-content');
    assert.equal(reading.dataset.columns, '2');
    assert.equal(reading.innerHTML, unsaved);
    await render({ width: 390, role: 'student' }); await resize();
    assert.equal(reading.dataset.columns, '1');
  } finally {
    if (root) await act(async () => root.unmount());
    page.close();
    for (const key of keys) { if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key]; }
    assert.ok(directory.startsWith(resolve('node_modules') + sep));
    await rm(directory, { recursive: true, force: true });
  }
});
