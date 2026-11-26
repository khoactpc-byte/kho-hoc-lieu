import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

test('real lesson loading and saving keep each week layout across navigation, remount and an in-flight save', async () => {
  const directory = await mkdtemp(resolve('node_modules/.lesson-layout-persistence-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const keys = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(keys.map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  page.Element.prototype.getBoundingClientRect = () => ({ width: 1200, height: 300 });
  const documents = new Map([['week1', { content: '<p>Nội dung tuần 1</p>' }], ['week2', { content: '<p>Nội dung tuần 2</p>' }]]);
  const listeners = new Map(), writes = [];
  let root, pauseNext = null;
  const snapshot = id => ({ exists: () => documents.has(id), data: () => documents.get(id) });
  globalThis.__lessonLayoutBackend = {
    subscribe(id, callback) {
      const callbacks = listeners.get(id) || new Set(); callbacks.add(callback); listeners.set(id, callbacks);
      callback(snapshot(id));
      return () => callbacks.delete(callback);
    },
    async save(draft) {
      writes.push(structuredClone(draft));
      const pause = pauseNext; pauseNext = null; if (pause) await pause;
      documents.set(draft.noteId, { content: draft.content, layoutMode: draft.layoutMode });
      listeners.get(draft.noteId)?.forEach(callback => callback(snapshot(draft.noteId)));
    }
  };
  try {
    const app = await readFile('src/App.jsx', 'utf8');
    const section = (start, end) => {
      const first = app.indexOf(start), last = app.indexOf(end, first);
      assert.ok(first >= 0 && last > first, start);
      return app.slice(first, last);
    };
    const layout = section('  const lessonLayout = useLessonLayout(noteHtml,', '  const quizId =');
    const load = section("  useEffect(() => {\n    if (!user || !noteId)", '  const splitQuizContent =');
    const editor = section("  useEffect(() => {\n    if (role !== 'teacher' || !contentEditableRef.current || !noteId)", "  useEffect(() => {\n    if (role !== 'teacher' || !quizEditorRef.current");
    const saves = section('  const handleEditorInput =', '  const lessonRemovalOwnerKey =');
    const flushOnLeave = section('  useEffect(() => {\n    return () => {\n      if (autoSaveTimeoutRef.current)', '  const handleEditorInput =');
    const source = `import React,{useEffect,useRef,useState} from 'react';
import useLessonLayout from './src/hooks/useLessonLayout';
import LessonLayoutControl from './src/components/LessonLayoutControl';
import {normalizeLessonLayoutMode} from './src/utils/lessonLayout';
import {sanitizeHtml} from './src/utils/safeHtml';
import {normalizeMathHtml} from './src/utils/quizContent';
import {saveLessonDraft} from './src/services/lessonDrafts';
import {doc,onSnapshot} from 'firebase/firestore';
const user={uid:'teacher'},teacherProfile={teacherId:'teacher'},db={},appId='fixture';
export default function Fixture({noteId}) {
 const role='teacher',canWriteCurrentSchoolYear=true,activeSchoolYear='2026-2027',currentContentSchoolCode='NAN',lessonMathEnabled=true;
 const lessonRemoval={isBlocked:()=>false},saveTrackedLessonDraft=saveLessonDraft;
 const selectedGrade='6',selectedSubject='Toán',selectedLesson=noteId==='week1'?'1':'2';
 const [noteHtml,setNoteHtml]=useState(''),[noteLayoutState,setNoteLayoutState]=useState(null);
 const [,setNoteDeliverySource]=useState(null);
 const [,setNoteReadError]=useState(''),noteReadAttempt=0;
 const [isLoadingNote,setIsLoadingNote]=useState(false),[isSavingNote,setIsSavingNote]=useState(false);
 const [,setAutoSaveStatus]=useState(''),[,setSaveSuccess]=useState(false);
 const contentEditableRef=useRef(null),noteDraftsRef=useRef(new Map()),noteBaseContentRef=useRef(new Map()),noteBaseLayoutRef=useRef(new Map());
 const autoSaveTimeoutRef=useRef(null),pendingNoteSaveRef=useRef(null);
 const teacherCanUseScope=()=>true,showNotification=()=>{};
 const setTimeout=window.setTimeout.bind(window),clearTimeout=window.clearTimeout.bind(window);
 ${layout}${load}${editor}${flushOnLeave}${saves}
 return <><LessonLayoutControl mode={lessonLayout.mode} columns={lessonLayout.columns} onChange={lessonLayout.setMode} disabled={lessonLayout.disabled}/><div ref={lessonLayout.containerRef}><div ref={contentEditableRef} contentEditable suppressContentEditableWarning onInput={handleEditorInput} data-columns={lessonLayout.columns}/></div><button disabled={isSavingNote} onClick={handleSaveNote}>Lưu</button><output>{noteHtml}</output></>;
}`;
    await build({ stdin: { contents: source, resolveDir: resolve('.'), loader: 'jsx', sourcefile: 'lesson-layout-persistence-fixture.jsx' }, outfile: join(directory, 'fixture.mjs'), absWorkingDir: resolve('.'), tsconfigRaw: {}, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'offline-layout', setup(builder) {
        builder.onResolve({ filter: /^firebase\/firestore$|services\/lessonDrafts$/ }, args => ({ path: args.path, namespace: 'offline' }));
        builder.onLoad({ filter: /.*/, namespace: 'offline' }, args => ({ contents: args.path === 'firebase/firestore'
          ? 'export const doc=(...args)=>args.at(-1);export const onSnapshot=globalThis.__lessonLayoutBackend.subscribe;'
          : 'export const saveLessonDraft=globalThis.__lessonLayoutBackend.save;', loader: 'js' }));
      } }] });
    const { default: Fixture } = await import(pathToFileURL(join(directory, 'fixture.mjs')));
    const { createRoot } = await import('react-dom/client'); root = createRoot(page.document.getElementById('root'));
    const render = noteId => act(async () => root.render(React.createElement(Fixture, { noteId })));
    const select = () => page.document.querySelector('select');
    const editorNode = () => page.document.querySelector('[contenteditable]');
    const choose = value => act(async () => { select().value = value; select().dispatchEvent(new page.Event('change', { bubbles: true })); });
    const save = () => act(async () => page.document.querySelector('button').click());
    await render('week2'); await choose('double'); await save();
    assert.equal(documents.get('week2').layoutMode, 'double');
    await render('week1'); await choose('single'); await save();
    assert.equal(documents.get('week1').layoutMode, 'single');
    await render('week2');
    assert.equal(select().value, 'double');
    assert.equal(editorNode().dataset.columns, '2');
    assert.equal(editorNode().innerHTML, '<p>Nội dung tuần 2</p>');
    await act(async () => root.unmount()); root = createRoot(page.document.getElementById('root'));
    await render('week2'); assert.equal(select().value, 'double', 'a fresh editor reads the saved layout, not session state');
    await render('week1'); assert.equal(select().value, 'single');
    await render('week2'); await choose('single');
    let release;
    pauseNext = new Promise(resolve => { release = resolve; });
    await save();
    await choose('double'); // Same HTML, newer layout while the earlier save waits.
    await act(async () => release());
    assert.equal(select().value, 'double', 'older acknowledgement cannot discard a newer layout-only draft');
    await render('week1'); // Flush the captured week-2 draft on navigation.
    assert.equal(documents.get('week2').layoutMode, 'double');
    assert.equal(documents.get('week1').layoutMode, 'single');
    assert.equal(editorNode().innerHTML, '<p>Nội dung tuần 1</p>');
    await render('week2');
    pauseNext = new Promise(resolve => { release = resolve; });
    await save(); await render('week1'); await act(async () => release());
    assert.equal(select().value, 'single', 'late save for another week cannot replace the visible layout');
    assert.equal(page.document.querySelector('output').textContent, '<p>Nội dung tuần 1</p>');
    assert.ok(writes.every(draft => ['single', 'double'].includes(draft.layoutMode) && typeof draft.baseLayoutMode === 'string'));
    assert.equal(documents.get('week2').content, '<p>Nội dung tuần 2</p>');
  } finally {
    if (root) await act(async () => root.unmount());
    delete globalThis.__lessonLayoutBackend;
    page.close();
    for (const key of keys) { if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key]; }
    assert.ok(directory.startsWith(resolve('node_modules') + sep));
    await rm(directory, { recursive: true, force: true });
  }
});
