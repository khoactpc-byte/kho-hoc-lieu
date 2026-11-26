import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { generateQuickLessonReview, generateVerifiedLessonReview, lessonReviewVerificationPayload } from '../src/services/verifiedLessonReview.js';
import { lessonReviewBatchPayload, prepareBatchLessonReview } from '../src/utils/lessonReviewBatch.js';
import { prepareAiLessonReview } from '../src/utils/aiLessonReview.js';
import { prepareLessonReview } from '../src/utils/lessonReview.js';
import { buildSelfQuizQuestionsForStudent, gradeSelfQuizSubmission } from '../src/utils/selfQuiz.js';

const data = (count = 10) => ({ complete: true, warnings: [], essays: [], questions: Array.from({ length: count }, (_, i) => ({
  text: [{ kind: 'text', value: `Tính ${i + 1}+1?` }],
  options: Object.fromEntries(['a', 'b', 'c', 'd'].map((id, offset) => [id, [{ kind: 'math', value: String(i + 2 + offset) }]])),
  answer: 'a', explanation: [{ kind: 'math', value: `${i + 1}+1=${i + 2}` }]
})) });
const checks = (count = 10) => ({ complete: true, checks: Array.from({ length: count }, (_, i) => ({ number: i + 1,
  wellPosed: true, correctOptions: ['a'], explanation: [{ kind: 'math', value: `${i + 1}+1=${i + 2}` }] })) });
const setup = t => {
  const page = new JSDOM('').window; t.after(() => page.close());
  const payload = lessonReviewBatchPayload(page, { week: 2, html: '<p>Cộng số tự nhiên.</p>' }, { grade: '6', subject: 'Toán' }, '10', 0);
  return { windowObject: page, payload, count: '10', essayCount: 0 };
};
const verificationRequest = payload => !!payload.generationConfig.responseSchema.properties.checks;

test('quick mode makes one AI request with complete solutions and keeps manual independent verification available', async t => {
  const args = setup(t); let calls = 0, renders = 0;
  const quick = await generateQuickLessonReview({ ...args, validateMath: async () => { renders++; }, requestAI: async payload => {
    calls++; assert.equal(verificationRequest(payload), false);
    assert.ok(payload.generationConfig.responseSchema.properties.questions.items.required.includes('explanation'));
    return JSON.stringify(data());
  } });
  assert.equal(calls, 1); assert.equal(renders, 1); assert.equal(quick.verified, false);
  assert.equal(quick.result.quizData.questions.length, 10);
  const verified = await generateVerifiedLessonReview({ ...args, initialResponse: quick.response, requestAI: async payload => {
    calls++; assert.equal(verificationRequest(payload), true); return JSON.stringify(checks());
  } });
  assert.equal(calls, 2); assert.equal(verified.verified, true);
});

test('quick mode rejects missing keys and broken formulas, repairs once, and never retries provider overload', async t => {
  const args = setup(t), broken = data(); delete broken.questions[0].answer;
  let calls = 0;
  await generateQuickLessonReview({ ...args, requestAI: async payload => {
    calls++;
    if (calls === 2) assert.match(payload.contents.at(-1).parts[0].text, /Câu 1/);
    return JSON.stringify(calls === 1 ? broken : data());
  } });
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(generateQuickLessonReview({ ...args, requestAI: async () => {
    calls++; throw new Error('HTTP 503 high demand');
  } }), /503/);
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(generateQuickLessonReview({ ...args, requestAI: async () => { calls++; return JSON.stringify(data()); },
    validateMath: async () => { throw Object.assign(new Error('Missing delimiter for right'), { code: 'math_render_invalid' }); }
  }), /Missing delimiter/);
  assert.equal(calls, 2, 'broken rendering cannot pass and automatic repairs are bounded');
});

test('quick generation repairs relation commands that MathJax would silently display as slash and letters', async t => {
  const args = setup(t), broken = data();
  broken.questions[0].options.c = [{ kind: 'math', value: '6 [BS]/in A' }];
  let calls = 0;
  const result = await generateQuickLessonReview({ ...args, requestAI: async payload => {
    calls++;
    if (calls === 2) assert.match(payload.contents.at(-1).parts[0].text, /Ký hiệu quan hệ/);
    return JSON.stringify(calls === 1 ? broken : data());
  } });
  assert.equal(calls, 2);
  assert.ok(!result.result.quizData.questions[0].options.some(option => option.text.includes('/in')));
});

test('generation writes solutions only in the independent pass and renders both draft and final output', async t => {
  const args = setup(t), requests = [], rendered = [];
  const draft = data(); draft.questions.forEach(question => { delete question.explanation; });
  const result = await generateVerifiedLessonReview({ ...args, validateMath: async html => { rendered.push(html); }, requestAI: async payload => {
    requests.push(payload); return JSON.stringify(verificationRequest(payload) ? checks() : draft);
  } });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].generationConfig.responseSchema.properties.questions.items.properties.explanation, undefined);
  assert.ok(!requests[0].generationConfig.responseSchema.properties.questions.items.required.includes('explanation'));
  assert.equal(args.payload.generationConfig.responseSchema.properties.questions.items.properties.explanation.type, 'ARRAY', 'original schema stays reusable');
  assert.equal(rendered.length, 2);
  assert.equal(rendered[1], result.result.content);
  assert.ok(JSON.parse(result.response).questions.every(question => question.explanation));
});

test('render errors are repaired before independent solving; renderer unavailability never regenerates questions', async t => {
  const args = setup(t), requests = [];
  let renders = 0;
  await generateVerifiedLessonReview({ ...args, validateMath: async () => {
    if (++renders === 1) throw Object.assign(new Error('Missing dimension or its units for \\lower'), { code: 'math_render_invalid' });
  }, requestAI: async payload => {
    requests.push(payload); return JSON.stringify(verificationRequest(payload) ? checks() : data());
  } });
  assert.equal(requests.length, 3);
  assert.equal(verificationRequest(requests[1]), false, 'repair happens before spending a call solving broken formulas');
  assert.match(requests[1].contents.at(-1).parts[0].text, /Missing dimension/);
  let calls = 0;
  await assert.rejects(generateVerifiedLessonReview({ ...args, validateMath: async () => { throw new Error('Chưa tải được phần hiển thị công thức.'); },
    requestAI: async () => { calls++; return JSON.stringify(data()); } }), /Chưa tải/);
  assert.equal(calls, 1);
});

test('structured generation independently fixes wrong keys including questions 9/10 and keeps grading correct after shuffling', async t => {
  const args = setup(t), draft = data(); draft.questions[8].answer = 'c'; draft.questions[9].answer = 'd';
  const requests = [], progress = [];
  const result = await generateVerifiedLessonReview({ ...args, onProgress: value => progress.push(value), requestAI: async payload => {
    requests.push(payload); return JSON.stringify(verificationRequest(payload) ? checks() : draft);
  } });
  assert.equal(requests.length, 2);
  assert.deepEqual(result.changes, [9, 10]);
  const preview = prepareAiLessonReview(result.response, '10', 0, { windowObject: args.windowObject });
  assert.equal(preview.error, undefined);
  assert.deepEqual(preview.quizData, result.result.quizData, 'preview and save use the same explicit fields');
  assert.equal(preview.quizData.questions[9].correctOptionId, 'a');
  assert.match(progress.at(-1), /đối chiếu 10 câu/);
  const verificationText = requests[1].contents[0].parts.at(-1).text;
  assert.ok(!verificationText.includes('"answer"') && !verificationText.includes('"explanation"'), 'independent solve cannot read the original key or explanation');
  for (let i = 0; i < 5; i++) {
    const student = buildSelfQuizQuestionsForStudent(result.result.quizData);
    const answers = Object.fromEntries(student.map(question => [question.id, question.displayOptions.find(option => option.text === question.options[0].text).id]));
    assert.equal(gradeSelfQuizSubmission({ quizData: result.result.quizData, answersByQuestionId: answers }).percent, 100);
  }
});

test('missing answer fields are solved independently without replacing intact questions or saving partial output', async t => {
  const args = setup(t), broken = data(); delete broken.questions[8].answer; delete broken.questions[9].answer;
  const requests = [];
  const result = await generateVerifiedLessonReview({ ...args, requestAI: async payload => {
    requests.push(payload);
    return JSON.stringify(verificationRequest(payload) ? checks() : broken);
  } });
  assert.equal(requests.length, 2);
  assert.deepEqual(result.changes, [9, 10]);
  assert.deepEqual(JSON.parse(result.response).questions.map(question => question.text), broken.questions.map(question => question.text));
  assert.equal(result.result.quizData.questions.length, 10);
  const parsed = result.result.quizData; parsed.questions[8].correctOptionId = ''; parsed.questions[9].options[3].text = '';
  const error = prepareLessonReview(parsed, '10').error;
  assert.match(error, /Câu 9: chưa xác định được đáp án đúng/);
  assert.match(error, /Câu 10: thiếu phương án D/);
});

test('missing choices need a repaired draft with specific feedback before independent solving', async t => {
  const args = setup(t), broken = data(); delete broken.questions[8].options.d;
  const requests = [];
  const result = await generateVerifiedLessonReview({ ...args, requestAI: async payload => {
    requests.push(payload);
    return JSON.stringify(verificationRequest(payload) ? checks() : requests.length === 1 ? broken : data());
  } });
  assert.equal(requests.length, 3);
  assert.match(requests[1].contents.at(-1).parts[0].text, /Câu 9/);
  assert.equal(result.result.quizData.questions[8].options.length, 4);
});

test('the existing pasted ten-question draft with missing keys 9/10 can be repaired without replacing its questions', async t => {
  const args = setup(t);
  const legacy = Array.from({ length: 10 }, (_, i) => `<p>Câu ${i + 1}. Tính ${i + 1}+1?</p><p>A. ${i + 2}<br>B. ${i + 3}<br>C. ${i + 4}<br>D. ${i + 5}</p>`).join('')
    + '<div class="teacher-only"><h3>Đáp án</h3><p>1A 2A 3A 4A 5A 6A 7A 8A</p></div>';
  let calls = 0;
  const result = await generateVerifiedLessonReview({ ...args, initialResponse: legacy, requestAI: async payload => {
    calls++; assert.equal(verificationRequest(payload), true); return JSON.stringify(checks());
  } });
  assert.equal(calls, 1);
  assert.deepEqual(result.changes, [9, 10]);
  assert.equal(result.result.quizData.questions[9].text, 'Tính 10+1?');
});

test('zero or multiple correct choices, missing conditions and incomplete independent checks cannot pass; retries are bounded', async t => {
  for (const problem of ['none', 'multiple', 'conditions', 'missing-check', 'duplicate-check', 'invalid-check-number']) {
    const args = setup(t), check = checks();
    if (problem === 'none') check.checks[8].correctOptions = [];
    if (problem === 'multiple') check.checks[8].correctOptions = ['a', 'b'];
    if (problem === 'conditions') check.checks[8].wellPosed = false;
    if (problem === 'missing-check') check.checks.pop();
    if (problem === 'duplicate-check') check.checks[8].number = 1;
    if (problem === 'invalid-check-number') check.checks[8].number = 11;
    let requests = 0;
    await assert.rejects(generateVerifiedLessonReview({ ...args, requestAI: async payload => {
      requests++; return JSON.stringify(verificationRequest(payload) ? check : data());
    } }), /Chưa tạo được bộ câu hỏi/);
    assert.equal(requests, 4, problem);
  }
});

test('an ambiguous question is regenerated once and independently checked again; quota failures do not trigger repairs', async t => {
  const args = setup(t), badCheck = checks(); badCheck.checks[8].correctOptions = ['a', 'b'];
  let requests = 0;
  const result = await generateVerifiedLessonReview({ ...args, requestAI: async payload => {
    requests++;
    return JSON.stringify(verificationRequest(payload) ? requests === 2 ? badCheck : checks() : data());
  } });
  assert.equal(requests, 4); assert.equal(result.result.quizData.questions.length, 10);
  for (const error of ['Gemini hết quota', 'MAX_TOKENS', 'Yêu cầu đã đóng.']) {
    let calls = 0;
    await assert.rejects(generateVerifiedLessonReview({ ...args, requestAI: async () => { calls++; throw new Error(error); } }), failure => failure.message === error);
    assert.equal(calls, 1);
  }
});

test('repairing a valid current draft only solves it again and preserves formulas, source, options and private essays', async t => {
  const args = setup(t), draft = data();
  draft.questions[0].text = [{ kind: 'text', value: 'Tính ' }, { kind: 'math', value: '[BS]frac{1}{2}+1' }];
  draft.questions[0].options.a = [{ kind: 'math', value: '[BS]frac{3}{2}' }];
  draft.essays = [{ text: 'Giải thích cách cộng.', answer: 'PRIVATE_ESSAY_SOLUTION' }];
  let calls = 0;
  const checked = checks(); checked.checks[0].explanation = [{ kind: 'math', value: '[BS]frac{1}{2}+1=[BS]frac{3}{2}' }];
  const result = await generateVerifiedLessonReview({ ...args, essayCount: 1, initialResponse: JSON.stringify(draft), requestAI: async payload => {
    calls++; assert.equal(verificationRequest(payload), true);
    assert.ok(payload.contents[0].parts[0].text.includes('Cộng số tự nhiên'));
    assert.ok(payload.contents[0].parts.at(-1).text.includes('[BS]frac'));
    return JSON.stringify(checked);
  } });
  assert.equal(calls, 1);
  assert.match(result.result.quizData.questions[0].options[0].text, /\\frac\{3\}\{2\}/);
  const root = args.windowObject.document.createElement('div'); root.innerHTML = result.result.content;
  assert.ok(root.querySelector('.teacher-only').textContent.includes('PRIVATE_ESSAY_SOLUTION'));
  root.querySelector('.teacher-only').remove();
  assert.ok(!root.textContent.includes('PRIVATE_ESSAY_SOLUTION'));
  const raw = lessonReviewVerificationPayload(args.payload, prepareBatchLessonReview(args.windowObject, JSON.stringify(data()), '10', 0));
  assert.equal(raw.generationConfig.responseMimeType, 'application/json');
});
