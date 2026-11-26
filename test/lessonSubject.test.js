import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { lessonUsesMath } from '../src/utils/lessonSubject.js';
import { createLessonSelectionTools } from '../src/utils/lessonSelection.js';
import { lessonRevisionPayload } from '../src/utils/lessonPresentation.js';
import { lessonAssistantPayload } from '../src/utils/lessonAssistant.js';

test('formula mode is limited to Math and Natural Sciences, including their labels without accents', () => {
  for (const subject of ['Toán', 'TOAN', 'Khoa học tự nhiên', 'KHTN']) assert.equal(lessonUsesMath(subject), true);
  for (const subject of ['', null, 'Ngữ Văn', 'Lịch sử & Địa Lý', 'Giáo dục công dân', 'Công nghệ', 'Giáo dục địa phương']) assert.equal(lessonUsesMath(subject), false);
});

test('non-math lesson selection preserves ordinary text and does not turn dates or LaTeX-like text into formula buttons', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createLessonSelectionTools(page);
    const html = '<p>Nhà Đường (618–907), phạm vi 618 - 907; ký hiệu chép nguyên văn: \\(618-907\\).</p>';
    const plain = tools.plan(html, { mathEnabled: false });
    assert.equal(plain.groups.length, 0); assert.ok(plain.items.every(item => item.kind === 'text'));
    assert.equal(tools.plan(html, { mathEnabled: true }).groups.length, 1);
  } finally { page.close(); }
});

test('AI editing uses prose rules for History, Literature and Civics while retaining math rules for Math and Science', () => {
  const selection = { text: 'Nội dung cần diễn giải', before: '', after: '' };
  for (const subject of ['Lịch sử & Địa Lý', 'Ngữ Văn', 'Giáo dục công dân']) {
    const revision = lessonRevisionPayload([{ id: 'text-0', text: 'Nhà Đường (618–907)' }], { subject }).systemInstruction.parts[0].text;
    assert.match(revision, /niên đại/); assert.doesNotMatch(revision, /đối chiếu các bước tính|cân bằng phản ứng/);
    const assistant = lessonAssistantPayload(selection, { subject }).systemInstruction.parts[0].text;
    assert.match(assistant, /văn bản thông thường/); assert.doesNotMatch(assistant, /Hệ phương trình luôn có ngoặc hệ/);
  }
  for (const subject of ['Toán', 'Khoa học tự nhiên']) assert.match(lessonAssistantPayload(selection, { subject }).systemInstruction.parts[0].text, /Hệ phương trình luôn có ngoặc hệ/);
});
