import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { createLessonAnswerTools } from '../src/utils/lessonAnswers.js';

test('teacher opens rendered formulas, edits source, previews and saves without MathJax entering the draft', async () => {
  const directory = await mkdtemp(resolve('node_modules/.teacher-lesson-preview-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const keys = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(keys.map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  const typesetRoots = [], saved = [];
  page.MathJax = { typesetPromise: async roots => {
    typesetRoots.push(...roots);
    for (const node of roots) {
      if (!node.querySelector('mjx-container')) node.insertAdjacentHTML('beforeend', '<mjx-container>½ + √49</mjx-container>');
    }
  } };
  let root;
  try {
    const source = `import React,{useEffect,useRef,useState} from 'react';
import useLessonEditorView from './src/hooks/useLessonEditorView';
import TeacherLessonPreview from './src/components/TeacherLessonPreview';
import LessonToolbar from './src/components/LessonToolbar';
export default function Fixture({contextKey,html,onSave,mathEnabled=true}){
 const editor=useRef(null),[draft,setDraft]=useState(html);
 const view=useLessonEditorView(contextKey,draft,editor);
 useEffect(()=>{editor.current.innerHTML=html;setDraft(html);},[contextKey,html]);
 const input=()=>setDraft(editor.current.innerHTML);
 return <><LessonToolbar teacher mathEnabled={mathEnabled} layout={{mode:'auto',columns:2,setMode:()=>{}}} editing={view.showEditor} onEdit={view.edit}
 onToggleEditing={()=>{if(view.showEditor){input();view.preview();}else view.edit();}}/>
 <div hidden={!view.showEditor}><div id="source" ref={editor} contentEditable suppressContentEditableWarning onInput={()=>{view.edit();input();}}/></div>
 {!view.showEditor&&<TeacherLessonPreview key={contextKey} html={draft} columns={2} mathEnabled={mathEnabled}/>}
 <button onClick={()=>onSave(editor.current.innerHTML)}>Lưu bài</button></>;
}`;
    await build({ stdin: { contents: source, resolveDir: resolve('.'), loader: 'jsx', sourcefile: 'teacher-lesson-preview-fixture.jsx' }, outfile: join(directory, 'fixture.mjs'), bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic' });
    const { default: Fixture } = await import(pathToFileURL(join(directory, 'fixture.mjs')));
    const { createRoot } = await import('react-dom/client');
    root = createRoot(page.document.getElementById('root'));
    const html = String.raw`<h2>Tuần 19</h2><p>\(\frac{1}{2}\) + \(\sqrt{49}\)</p><section class="teacher-only" data-lesson-answer="true" data-student-visible="false"><h3>Đáp án</h3><p>7,5</p></section>`;
    const render = (contextKey, content = html) => act(async () => root.render(React.createElement(Fixture, { contextKey, html: content, onSave: value => saved.push(value) })));
    const editor = () => page.document.getElementById('source');
    const button = text => [...page.document.querySelectorAll('button')].find(node => node.textContent.trim() === text || node.getAttribute('aria-label') === text);
    const click = text => act(async () => button(text).click());
    const type = content => act(async () => { editor().innerHTML = content; editor().dispatchEvent(new page.Event('input', { bubbles: true })); });

    await render('week19');
    assert.ok(page.document.querySelector('#teacher-lesson-preview mjx-container'));
    assert.equal(editor().parentElement.hidden, true);
    assert.equal(editor().innerHTML, html);
    const answers = () => page.document.querySelector('#teacher-lesson-preview .teacher-answer-disclosure');
    assert.equal(answers().open, false, 'answers are collapsed before sharing the teacher screen');
    await act(async () => answers().querySelector('summary').click());
    assert.equal(answers().open, true);
    assert.equal(editor().innerHTML, html, 'opening answers only changes the preview');
    assert.equal(createLessonAnswerTools(page).studentHtml(editor().innerHTML).includes('7,5'), false);
    await click('Lưu bài');
    assert.equal(saved[0], html, 'saving the displayed lesson uses the original formulas and hidden answer');
    await click('Chỉnh sửa bài');
    assert.equal(editor().parentElement.hidden, false);
    assert.equal(page.document.activeElement, editor());
    await type(html + '<p>Ghi chú mới</p>');
    await click('Xem công thức');
    assert.equal(editor().parentElement.hidden, true);
    assert.ok(page.document.querySelector('#teacher-lesson-preview mjx-container'));
    await click('Lưu bài');
    assert.equal(saved[1], html + '<p>Ghi chú mới</p>');
    assert.ok(saved.every(value => !value.includes('mjx-container')));
    assert.ok(typesetRoots.every(node => node.id === 'teacher-lesson-preview' || node.classList.contains('teacher-answer-disclosure')));

    await click('Công cụ');
    assert.equal(editor().parentElement.hidden, false, 'formatting tools open the source editor');
    assert.ok(page.document.querySelector('[aria-label="Công cụ trình bày bài học"]'));
    await click('Xem công thức');
    assert.equal(button('Công cụ').getAttribute('aria-expanded'), 'false');
    await click('Công cụ');
    assert.equal(editor().parentElement.hidden, false, 'tools reopen immediately after leaving preview');

    await render('week1');
    assert.equal(editor().parentElement.hidden, true, 'a different week opens as formatted text');
    assert.equal(answers().open, false);
    await act(async () => answers().querySelector('summary').click());
    assert.equal(answers().open, true);
    await render('week19');
    assert.equal(editor().parentElement.hidden, true, 'returning to a week does not reuse edit mode from another visit');
    assert.equal(answers().open, false, 'switching weeks resets teacher answer display even when lesson HTML matches');
    await render('empty', '');
    assert.equal(editor().parentElement.hidden, false, 'an empty lesson can be entered immediately');
    await type('<p>Dòng đầu tiên</p>');
    assert.equal(editor().parentElement.hidden, false, 'the first input does not unexpectedly switch to preview');
    const typesetCount = typesetRoots.length;
    await act(async () => root.render(React.createElement(Fixture, { contextKey: 'history', html: '<h2>Bài 4: Trung Quốc</h2><p>Nhà Đường (618–907).</p>', mathEnabled: false, onSave: () => {} })));
    assert.equal(typesetRoots.length, typesetCount, 'non-math lessons do not invoke MathJax');
    assert.ok(page.document.querySelector('[aria-label="Bản xem bài học"]'));
    await click('Chỉnh sửa bài'); assert.ok(button('Xem bài học')); assert.equal(button('Xem công thức'), undefined);
  } finally {
    if (root) await act(async () => root.unmount());
    page.close();
    for (const key of keys) { if (previous[key] === undefined) delete globalThis[key]; else globalThis[key] = previous[key]; }
    await rm(directory, { recursive: true, force: true });
  }
});
