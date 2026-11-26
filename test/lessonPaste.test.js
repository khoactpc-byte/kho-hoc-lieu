import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { insertLessonPaste } from '../src/utils/lessonPaste.js';
import { createQuizContentTools } from '../src/utils/quizContent.js';

test('pasting a complete lesson into an empty editor preserves collapsed answers, the final table cell and TeX', () => {
  const page = new JSDOM('<div id="editor" contenteditable="true"><h2></h2><details><div></div></details></div>').window;
  try {
    const editor = page.document.getElementById('editor');
    const html = createQuizContentTools(page).normalizeHtml(String.raw`<h2>Tuần 19</h2><p>\(\frac{1}{2}\)</p><details><summary>Đáp án</summary><table><tr><td>\(\sqrt{49}\)</td><td>0,5đ</td></tr></table></details>`);
    page.document.execCommand = () => assert.fail('an empty editor must not use Chromium insertHTML');
    insertLessonPaste(editor, html);
    assert.equal(editor.innerHTML, html);
    assert.equal(editor.querySelector('tr td:last-child').textContent, '0,5đ');
    assert.equal(editor.querySelectorAll('details').length, 1);
    assert.equal(editor.querySelector('details').open, false);
    assert.equal(page.getSelection().anchorNode, editor);
    assert.equal(page.getSelection().isCollapsed, true);
  } finally { page.close(); }
});

test('pasting into existing prose, media or hidden answers keeps the current content and inserts at the selection', () => {
  const page = new JSDOM('<div id="editor" contenteditable="true"></div>').window;
  try {
    const editor = page.document.getElementById('editor');
    for (const existing of ['<p>Bài đang soạn</p>', '<img src="data:image/png;base64,AA==">', '<details><summary></summary><p>Lời giải còn ẩn</p></details>']) {
      editor.innerHTML = existing;
      let inserted;
      page.document.execCommand = (...args) => { inserted = args; };
      insertLessonPaste(editor, '<p>Phần bổ sung</p>');
      assert.equal(editor.innerHTML, existing);
      assert.deepEqual(inserted, ['insertHTML', false, '<p>Phần bổ sung</p>']);
    }
  } finally { page.close(); }
});
