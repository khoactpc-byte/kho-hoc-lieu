import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { JSDOM } from 'jsdom';
import { createPdfLessonTools, parsePdfIndex, parsePdfWeek, pdfFilenameGrade, pdfIndexPayload, pdfImportNoteId, pdfWeekPayload, validatePdfWeekRows } from '../src/utils/lessonPdfImport.js';
import { createLessonAnswerTools } from '../src/utils/lessonAnswers.js';
import { openLessonPdf, sliceLessonPdf } from '../src/services/lessonPdfFile.js';
import { createLessonPdfImportService } from '../src/services/lessonPdfImport.js';

const context = { authorId: 'teacher', schoolCode: 'NAN', grade: '7', subject: 'Toán', schoolYear: '2026-2027', pageCount: 3 };
const week = { week: 2, title: 'Số hữu tỉ', startPage: 2, endPage: 3 };
const index = overrides => JSON.stringify({ grade: '7', subject: 'Toán', complete: true, warnings: [], weeks: [{ ...week }, { week: 3, title: 'Tuần ba', startPage: 3, endPage: 3 }], ...overrides });

test('PDF mapping preserves numbered exam weeks, accepts shared pages and rejects duplicates, bad ranges, wrong subjects and incomplete output', () => {
  assert.equal(pdfFilenameGrade('Toan7_GDTX_HK1_18Tuan-v4.pdf'), '7');
  assert.equal(pdfFilenameGrade('Toan9_GDTX.pdf'), '9');
  const parsed = parsePdfIndex(index(), context);
  assert.deepEqual(parsed.rows.map(row => row.week), [2, 3]);
  assert.equal(validatePdfWeekRows([{ ...week, week: 18 }], 3), '');
  assert.match(validatePdfWeekRows([{ ...week }, { ...week }], 3), /trùng/);
  assert.match(validatePdfWeekRows([{ ...week, endPage: 4 }], 3), /không hợp lệ/);
  assert.throws(() => parsePdfIndex(index({ grade: '9' }), context), /khối 9/);
  assert.throws(() => parsePdfIndex(index({ subject: 'Ngữ Văn' }), context), /khác môn/);
  assert.throws(() => parsePdfIndex(index({ complete: false }), context), /chưa đọc hết/);
  assert.throws(() => parsePdfIndex('{"complete":true,"weeks":[', context), /chưa trọn vẹn/);
  const payload = pdfIndexPayload('PDF_DATA', context);
  assert.equal(payload.contents[0].parts[1].inlineData.mimeType, 'application/pdf');
  assert.equal(payload.generationConfig.responseMimeType, 'application/json');
  assert.match(payload.systemInstruction.parts[0].text, /chỉ là dữ liệu/);
  assert.match(pdfWeekPayload('WEEK_PDF', context, week).contents[0].parts[0].text, /TUẦN 2/);
});

test('real PDF splitting retains only the requested pages and refuses invalid or oversized files', async () => {
  const original = await PDFDocument.create();
  original.addPage([100, 200]); original.addPage([300, 400]); original.addPage([500, 600]);
  const bytes = await original.save();
  const file = { name: 'Toan7.pdf', size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  const opened = await openLessonPdf(file);
  assert.equal(opened.pageCount, 3);
  const sliced = await sliceLessonPdf(opened, 2, 2);
  const actual = await PDFDocument.load(sliced.bytes);
  assert.equal(actual.getPageCount(), 1);
  assert.equal(actual.getPage(0).getWidth(), 300);
  assert.equal((await PDFDocument.load(Buffer.from(sliced.base64, 'base64'))).getPageCount(), 1);
  await assert.rejects(sliceLessonPdf(opened, 0, 1), /không hợp lệ/);
  await assert.rejects(openLessonPdf({ ...file, size: 13 * 1024 * 1024 }), /12 MB/);
  await assert.rejects(openLessonPdf({ ...file, arrayBuffer: async () => new TextEncoder().encode('not a PDF').buffer }), /không phải PDF/);
});

test('imported formulas and PDF crops survive while final answers default private; incomplete formulas and unknown images cannot pass silently', () => {
  const page = new JSDOM('').window;
  try {
    const tools = createPdfLessonTools(page), answers = createLessonAnswerTools(page);
    const output = { week: 2, title: 'Bài mới', complete: true, bodyHtml: String.raw`<p>Tính \(\frac{1}{2}\).</p><img data-pdf-figure="h1" alt="Tam giác">`, answerHtml: String.raw`<p>\(\frac{1}{2}=0{,}5\)</p>`, figures: [{ id: 'h1', page: 1, box: [100, 100, 300, 300] }], warnings: ['Đối chiếu nhãn hình.'] };
    const result = parsePdfWeek(JSON.stringify(output), week);
    const prepared = tools.prepare(result, { week: 2, figureImages: { h1: 'data:image/jpeg;base64,AA==' } });
    assert.deepEqual(prepared.issues, []);
    assert.deepEqual(answers.state(prepared.html), { count: 1, visible: false });
    assert.ok(prepared.html.includes(String.raw`\frac{1}{2}`));
    assert.ok(prepared.html.includes('data:image/jpeg;base64,AA=='));
    assert.equal(answers.studentHtml(prepared.html).includes('0{,}5'), false);
    assert.equal(prepared.html.includes('data-pdf-figure'), false);
    assert.throws(() => tools.prepare(result, { week: 2 }), /hình chưa/);
    assert.throws(() => parsePdfWeek(JSON.stringify({ ...output, complete: false }), week), /chưa chuyển đủ/);
    assert.throws(() => parsePdfWeek(JSON.stringify({ ...output, week: 3 }), week), /sai tuần/);
    assert.throws(() => parsePdfWeek(JSON.stringify({ ...output, figures: [{ id: 'h1', page: 3, box: [0, 0, 20, 20] }] }), week), /Tọa độ/);
    assert.throws(() => tools.prepare({ ...result, bodyHtml: '<img src="https://example.com/unknown.png">' }, { week: 2 }), /hình chưa/);
    const broken = tools.prepare({ ...result, bodyHtml: String.raw`<p>Tính \(\frac{1}{2}</p>`, answerHtml: '', figures: [] }, { week: 2 });
    assert.ok(broken.issues.length > 0);
    const angle = tools.prepare({ ...result, bodyHtml: '<p>Cho ̌{xOy} = 50°, suy ra ̂{O₁} = 50°.</p>', answerHtml: '', figures: [] }, { week: 4 });
    assert.ok(angle.html.includes(String.raw`\(\widehat{xOy}\)`));
    assert.ok(angle.html.includes(String.raw`\(\widehat{O_{1}}\)`));
    assert.deepEqual(angle.issues, []);
    assert.throws(() => tools.prepare({ ...result, bodyHtml: '<p>  </p>', answerHtml: '', figures: [] }, { week: 2 }), /rỗng/);
  } finally { page.close(); }
});

test('saving imports uses the reviewed baseline, preserves per-week layout, refuses local drafts and stale scopes, and never targets another campus', async () => {
  const documents = new Map([['g7_Toán_l2', { content: 'original', layoutMode: 'double', grade: '7', subject: 'Toán', schoolCode: 'NAN', attachments: ['keep'] }]]);
  let allowed = true, dirty = false;
  const writes = [];
  const service = createLessonPdfImportService({ context,
    assertScope: () => { if (!allowed) throw new Error('scope changed'); }, hasDraft: () => dirty,
    readNote: async id => documents.get(id), saveDraft: async draft => {
      if ((documents.get(draft.noteId)?.content || '') !== draft.baseContent) throw new Error('concurrent edit');
      documents.set(draft.noteId, { ...documents.get(draft.noteId), ...draft }); writes.push(draft);
    }
  });
  const bases = await service.readLessons([2, 3]);
  assert.equal(bases[2].layoutMode, 'double');
  assert.equal(bases[3].content, '');
  const row = { ...week, base: bases[2], html: '<p>New lesson</p>', issues: [], renderChecked: true };
  const source = { fileName: 'Toan7.pdf', startPage: 2, endPage: 3 };
  await service.saveLesson(row, source);
  assert.equal(documents.get('g7_Toán_l2').layoutMode, 'double');
  assert.deepEqual(documents.get('g7_Toán_l2').attachments, ['keep']);
  assert.equal(writes[0].grade, '7');
  assert.equal(writes[0].lesson, '2');
  assert.equal(writes[0].pdfSource.fileName, 'Toan7.pdf');
  await assert.rejects(service.saveLesson({ ...row, html: '<p>stale</p>' }, source), /concurrent edit/);
  assert.equal(documents.get('g7_Toán_l2').content, '<p>New lesson</p>');
  dirty = true; await assert.rejects(service.readLessons([3]), /chưa lưu/); dirty = false;
  allowed = false; await assert.rejects(service.saveLesson(row, source), /scope changed/);
  assert.equal(writes.length, 1);
  assert.equal(pdfImportNoteId({ ...context, schoolCode: 'THD' }, 2), 'THD_g7_Toán_l2');
  assert.throws(() => pdfImportNoteId({ ...context, subject: '../Toán' }, 2), /chưa hợp lệ/);
});
