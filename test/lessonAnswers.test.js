import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createLessonAnswerTools } from '../src/utils/lessonAnswers.js';
import { createQuizContentTools } from '../src/utils/quizContent.js';
import { createLessonPresentationTools } from '../src/utils/lessonPresentation.js';
import { studentHtml } from '../netlify/lib/studentHtml.mjs';

test('lesson answers default to hidden, release explicitly per lesson and disappear from student DOM when revoked', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createLessonAnswerTools(page);
    const lesson = String.raw`<h2>Tuần 1</h2><p>Ví dụ: Lời giải mẫu \(\frac{1}{2}\).</p><section class="lesson-answer teacher-only" data-lesson-answer="true" data-student-visible="false"><h3>Đáp án</h3><p>ĐÁP ÁN TỰ LUYỆN: 42</p></section>`;
    assert.deepEqual(tools.state(lesson), { count: 1, visible: false });
    const hidden = tools.studentHtml(lesson);
    assert.ok(hidden.includes('Lời giải mẫu'));
    assert.ok(hidden.includes(String.raw`\frac{1}{2}`));
    assert.equal(hidden.includes('ĐÁP ÁN TỰ LUYỆN'), false);
    const opened = tools.setVisible(lesson, true);
    assert.deepEqual(tools.state(opened), { count: 1, visible: true });
    assert.ok(tools.studentHtml(opened).includes('ĐÁP ÁN TỰ LUYỆN: 42'));
    assert.ok(studentHtml(opened).includes('ĐÁP ÁN TỰ LUYỆN: 42'));
    const closed = tools.setVisible(opened, false);
    assert.equal(tools.studentHtml(closed).includes('42'), false);
    assert.equal(studentHtml(closed).includes('42'), false);
    const weeks = new Map([['week1', opened], ['week2', lesson]]);
    assert.equal(tools.state(weeks.get('week1')).visible, true);
    assert.equal(tools.state(weeks.get('week2')).visible, false);
  } finally { page.close(); }
});

test('missing, malformed and contradictory visibility flags stay closed in browser and server projections', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createLessonAnswerTools(page);
    for (const attributes of ['data-lesson-answer="true"', 'data-lesson-answer="true" data-student-visible="TRUE"', 'data-lesson-answer="true" data-student-visible="false"', 'class="teacher-only" data-student-visible="true"']) {
      const html = `<p>Đề bài</p><section ${attributes}><p>HIDDEN SOLUTION</p></section>`;
      assert.equal(tools.studentHtml(html).includes('HIDDEN SOLUTION'), false);
      assert.equal(studentHtml(html).includes('HIDDEN SOLUTION'), false);
    }
  } finally { page.close(); }
});

test('teacher disclosures start closed independently of student access and never modify the lesson source', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createLessonAnswerTools(page);
    const source = String.raw`<p>Đề bài \(\sqrt{49}\)</p><section class="teacher-only" data-lesson-answer="true"><h3>Đáp án</h3><p>\(\sqrt{49}=7\)</p><div class="teacher-only">Ghi chú</div></section><details class="teacher-only" open><summary>Đáp án cũ</summary><p>42</p></details>`;
    for (const visible of [false, true]) {
      const lesson = tools.setVisible(source, visible);
      const preview = page.document.createElement('div');
      preview.innerHTML = tools.teacherHtml(lesson);
      const disclosures = [...preview.querySelectorAll('.teacher-answer-disclosure')];
      assert.equal(disclosures.length, 2, 'nested answer markers do not produce redundant controls');
      assert.ok(disclosures.every(node => !node.open));
      assert.deepEqual(tools.state(preview.innerHTML), tools.state(lesson));
      for (const node of disclosures) node.querySelector('summary').click();
      assert.ok(disclosures.every(node => node.open));
      assert.ok(preview.innerHTML.includes(String.raw`\sqrt{49}=7`));
      assert.equal(preview.querySelector('.teacher-answer-disclosure details').open, true, 'old answer details need only the outer click');
      assert.equal(tools.studentHtml(lesson).includes('=7'), visible, 'opening teacher answers cannot release student answers');
      assert.equal(lesson.includes('teacher-answer-disclosure'), false, 'preview controls never enter the stored source');
      preview.innerHTML = tools.teacherHtml(lesson);
      assert.ok([...preview.querySelectorAll('.teacher-answer-disclosure')].every(node => !node.open), 'a fresh visit starts closed');
    }
  } finally { page.close(); }
});

test('paste normalization and presentation cleanup retain teacher-controlled answer sections and TeX', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createLessonAnswerTools(page), content = createQuizContentTools(page), presentation = createLessonPresentationTools(page);
    const raw = String.raw`<h2>Tuần 18</h2><p>Tính \(\sqrt{49}\).</p><section data-lesson-answer="true" class="teacher-only"><h3>Đáp án</h3><p>\(\sqrt{49}=7\)</p></section>`;
    for (const visible of [false, true]) {
      const formatted = presentation.format(content.normalizeHtml(tools.setVisible(raw, visible))).html;
      assert.equal(tools.state(formatted).visible, visible);
      assert.equal(new JSDOM(formatted).window.document.querySelectorAll('[data-lesson-answer]').length, 1);
      assert.ok(formatted.includes(String.raw`\sqrt{49}=7`));
      assert.equal(tools.studentHtml(formatted).includes('=7'), visible);
    }
  } finally { page.close(); }
});
