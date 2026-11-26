import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore } from './helpers/memoryStore.js';
import { createEssayWorkService, essayWorkerAuthorized, essayBridge } from '../netlify/lib/essayWork.mjs';
import { buildEssayGradingPrompt, parseEssayDraftScore, parseEssayDraftAssessment, normalizeEssayReview, essayReviewMode } from '../src/utils/essayGrading.js';

const scope = { schoolCode: 'NAN', schoolYear: '2026-2027', grade: '6', subject: 'Toán', lesson: '1' };
test('bridge classifies timeouts, connection loss and malformed Google responses without leaking secrets', async () => {
  const env = { APPS_SCRIPT_URL: 'https://example.test', APPS_SCRIPT_CLIENT_TOKEN: 'private-token', IDENTITY_BRIDGE_TOKEN: 'private-bridge' };
  for (const [error, code, status] of [[new DOMException('private-token', 'TimeoutError'), 'essay_bridge_timeout', 504],
    [new TypeError('private-token'), 'essay_bridge_network', 502], [new SyntaxError('private-token'), 'essay_bridge_response', 502]]) {
    await assert.rejects(essayBridge('gradeQueuedEssay', {}, { env, fetchImpl: async () => { throw error; } }), value =>
      value.code === code && value.status === status && !value.message.includes('private-token'));
  }
  await assert.rejects(essayBridge('gradeQueuedEssay', {}, { env, fetchImpl: async () => Response.json({ status: 'error', message: 'quota AIza' + 'x'.repeat(30) }) }), value => value.status === 503 && !value.message.includes('AIza'));
});
const teacher = { role: 'teacher', teacherId: 't1', fullName: 'GV mẫu', schoolCode: 'NAN', grades: ['6'], subjects: ['Toán'] };
const student = { id: 's1', fullName: 'HS mẫu', accessCode: 'HS0001', className: '6A', schoolCode: 'NAN', schoolYear: scope.schoolYear };
function fixture(bridgeOverride, clock = () => 1000) {
  const store = memoryStore(), root = 'artifacts/app/public/data', rowPath = `${root}/handwritten_submissions/e1`, calls = [];
  const row = { ...scope, quizId: 'q1', studentId: 's1', studentAccessCode: student.accessCode, fileId: 'file', uploadReceipt: 'receipt', submittedAt: 100, status: 'queued', aiStatus: 'queued' };
  store.put(rowPath, row); store.put(`${root}/settings/global`, { schoolYear: scope.schoolYear }); store.put(`${root}/students/s1`, student);
  store.put(`${root}/lesson_quizzes/q1`, { ...scope, content: '<h2>Đề tự luận</h2><p>Đáp án và biểu điểm từng bước: 1 + 2 = 3.</p>' });
  const bridge = async (action, payload) => { calls.push([action, payload]); return bridgeOverride ? bridgeOverride(action, payload, store) : action === 'gradeQueuedEssay' ? { result: 'Điểm tự luận đề xuất: 0/5\nNhận xét sơ bộ: Thiếu bước giải.\nHướng dẫn sửa từng bước: Thay số, tính rồi kết luận.', model: 'fixture-model' } : { id: payload.messageId, status: 'success' }; };
  return { store, root, rowPath, row, calls, service: createEssayWorkService({ store, appId: 'app', now: clock, bridge }) };
}
test('prompt requires step-by-step evidence, respects teacher rubric and never infers misconduct or an MC score', () => {
  const prompt = buildEssayGradingPrompt({ submission: scope, assignmentText: 'Đề và đáp án' });
  assert.match(prompt, /Chỉ có đáp án, thiếu các bước giải/); assert.match(prompt, /Không tự kết luận gian lận/); assert.match(prompt, /không tự chia đều điểm/);
  assert.match(prompt, /Không cộng hoặc thay điểm trắc nghiệm/);
  assert.deepEqual(parseEssayDraftScore('Điểm tự luận đề xuất: 0/5'), { score: '0', maxScore: '5', needsReview: false });
  assert.equal(parseEssayDraftScore('Điểm tự luận đề xuất: Chưa đủ căn cứ để cho điểm\nĐáp án tham khảo 10/10').needsReview, true);
  assert.equal(parseEssayDraftScore('Điểm tổng: 10/10').score, '');
  assert.equal(parseEssayDraftScore('Điểm tự luận đề xuất: 7/5').score, '');
});

test('numbered answers without copied questions use the saved assignment; unscored practice gets letters',()=>{
  const prompt=buildEssayGradingPrompt({submission:scope,assignmentText:'Câu 1: Tính 2 + 3'});
  for(const pattern of [/không cần chép lại đề/,/không quy đổi thành điểm số/,/tự giải và kiểm tra lại/,/không ghép chắc chắn/,/Sách in/])assert.match(prompt,pattern);
  for(const level of ['A+','A','B+','B','C+','C'])assert.deepEqual(parseEssayDraftAssessment('Mức nhận xét đề xuất: '+level),{score:'',maxScore:'',assessment:level,mode:'qualitative',needsReview:false});
  assert.equal(parseEssayDraftAssessment('Muc nhan xet de xuat: b+').assessment,'B+');
  assert.equal(parseEssayDraftAssessment('Mức nhận xét đề xuất: Cần giáo viên kiểm tra').assessment,'');
  assert.equal(parseEssayDraftAssessment('Mức nhận xét đề xuất: A+ / A / B+').assessment,'');
  assert.equal(parseEssayDraftAssessment('Điểm tự luận đề xuất: 0/5').score,'0');
  assert.deepEqual(normalizeEssayReview({teacherAssessment:'A+',teacherScore:9,teacherMaxScore:10}),{teacherAssessment:'A+',teacherScore:null,teacherMaxScore:null});
  assert.throws(()=>normalizeEssayReview({teacherAssessment:'D'}),/Chọn mức/);
  assert.equal(essayReviewMode({aiAssessment:'A+'}),'qualitative');assert.equal(essayReviewMode({aiAssessment:'A+',teacherScore:0}),'numeric');
});

test('AI letter remains a draft; a teacher-approved letter is sent without inventing numeric grades',async()=>{
  const f=fixture(async(action,p)=>action==='gradeQueuedEssay'?{result:'Mức nhận xét đề xuất: A+\nNhận xét sơ bộ: Đúng các câu.'}:{id:p.messageId});
  await f.service.queue(teacher,{id:'e1'});await f.service.grade('e1');
  const draft=f.store.get(f.rowPath);assert.equal(draft.aiAssessment,'A+');assert.equal(draft.aiScore,'');assert.equal(draft.teacherAssessment,undefined);assert.equal(f.calls.length,1);
  f.store.put(f.rowPath,{...draft,status:'teacher_reviewed',teacherAssessment:'A',teacherScore:null,teacherMaxScore:null,teacherComment:'Giáo viên đã kiểm tra',reviewedAt:99});
  await f.service.send(teacher,{id:'e1',reviewedAt:99});await f.service.send(teacher,{id:'e1',reviewedAt:99});
  const sent=f.calls.filter(([action])=>action==='deliverEssayFeedback');assert.equal(sent.length,1);assert.match(sent[0][1].body,/Mức nhận xét giáo viên duyệt: A/);assert.doesNotMatch(sent[0][1].body,/Điểm giáo viên duyệt|A\+/);
  assert.equal(f.store.get(f.rowPath).returnedReview.teacherAssessment,'A');assert.equal(f.store.dump().some(([path])=>path.includes('/scorebooks/')),false);
});

test('full AI analysis is server-only, and returned paper/mail contain only the approved student feedback',async()=>{
  const report='Điểm tự luận đề xuất: 9/10\n\nNHẬN XÉT GỬI HỌC SINH:\nNhận xét sơ bộ: Em làm đúng câu 1.\n\nGHI CHÚ RIÊNG CHO GIÁO VIÊN:\nPRIVATE_FIXTURE_NOTE';
  const f=fixture(async(action,p)=>action==='gradeQueuedEssay'?{result:report}:{id:p.messageId});
  await f.service.queue(teacher,{id:'e1'});await f.service.grade('e1');
  const row=f.store.get(f.rowPath);
  assert.equal(row.aiScore,'9');assert.equal(row.aiComment,'Em làm đúng câu 1.');assert.equal(row.aiFeedbackVersion,2);
  assert.doesNotMatch(JSON.stringify(row),/PRIVATE_FIXTURE_NOTE/);
  assert.match((await f.service.analysis(teacher,{id:'e1'})).analysis,/PRIVATE_FIXTURE_NOTE/);
  await assert.rejects(f.service.analysis({...student,role:'student'},{id:'e1'}),/chỉ dành cho giáo viên/);
  await assert.rejects(f.service.analysis({...teacher,schoolCode:'TQK'},{id:'e1'}),/phân công/);
  f.store.put(f.rowPath,{...row,status:'teacher_reviewed',teacherScore:8,teacherMaxScore:10,teacherComment:report,reviewedAt:900});
  const sent=await f.service.send(teacher,{id:'e1',reviewedAt:900});
  const mail=f.calls.find(([action])=>action==='deliverEssayFeedback')[1];
  assert.match(mail.body,/8\/10/);assert.doesNotMatch(mail.body,/PRIVATE_FIXTURE_NOTE|đề xuất/);
  const returned=await f.service.returned({...student,role:'student'},{messageId:sent.messageId});
  assert.equal(returned.submission.returnedReview.teacherScore,8);assert.equal(returned.submission.returnedReview.teacherComment,'Em làm đúng câu 1.');
  assert.equal(returned.submission.aiScore,undefined);assert.equal(returned.submission.aiComment,undefined);
  assert.equal((await f.service.returned({...student,role:'student',accessCode:'OTHER'},{messageId:sent.messageId})).submission,null);
});
test('new essay queues once, worker grades without teacher page and never sends mail or writes official scores', async () => {
  const f = fixture();
  assert.equal((await f.service.queue(teacher, { id: 'e1' })).status, 'queued');
  assert.equal((await f.service.queue(teacher, { id: 'e1' })).status, 'queued');
  assert.deepEqual(await f.service.pendingIds(), ['e1']);
  await Promise.all([f.service.grade('e1'), f.service.grade('e1')]);
  assert.equal(f.calls.filter(([a]) => a === 'gradeQueuedEssay').length, 1);
  const saved = f.store.get(f.rowPath); assert.equal(saved.aiScore, '0'); assert.equal(saved.status, 'ai_graded'); assert.equal(saved.teacherScore, undefined);
  assert.equal(f.calls.some(([a]) => a === 'deliverEssayFeedback'), false); assert.deepEqual(await f.service.pendingIds(), []);
  assert.match(f.calls[0][1].prompt, /Đáp án và biểu điểm/);
});

test('queueing a selected paper rejects a file replacement before creating a job',async()=>{
  const f=fixture();
  await assert.rejects(f.service.queue(teacher,{id:'e1',fileId:'older-file',submittedAt:100}),/Tệp bài làm vừa thay đổi/);
  await assert.rejects(f.service.queue(teacher,{id:'e1',fileId:'file',submittedAt:99}),/Tệp bài làm vừa thay đổi/);
  assert.deepEqual(await f.service.pendingIds(),[]);assert.equal(f.calls.length,0);
  assert.equal((await f.service.queue(teacher,{id:'e1',fileId:'file',submittedAt:100})).status,'queued');
});

test('teacher explicitly retrying AI on an already reviewed paper receives a new draft only', async () => {
  const f = fixture();
  const approved = { ...f.row, status: 'teacher_reviewed', teacherScore: 8, teacherMaxScore: 10, teacherComment: 'Bản giáo viên', reviewedAt: 999, feedbackSentReviewAt: 999, returnedReview: { teacherScore: 8 } };
  f.store.put(f.rowPath, approved);
  assert.equal((await f.service.queue(teacher, { id: 'e1' })).status, 'done');
  assert.equal((await f.service.queue(teacher, { id: 'e1', retry: true })).status, 'queued');
  assert.equal((await f.service.grade('e1')).status, 'done');
  const saved = f.store.get(f.rowPath);
  assert.equal(saved.aiScore, '0'); assert.equal(saved.status, 'teacher_reviewed');
  for (const key of ['teacherScore', 'teacherMaxScore', 'teacherComment', 'reviewedAt', 'feedbackSentReviewAt', 'returnedReview']) assert.deepEqual(saved[key], approved[key]);
  assert.equal(f.calls.some(([action]) => action === 'deliverEssayFeedback'), false);
  const changed = fixture(); changed.store.put(changed.rowPath, approved);
  await changed.service.queue(teacher, { id: 'e1', retry: true });
  changed.store.put(changed.rowPath, { ...approved, reviewedAt: 1000 });
  assert.equal((await changed.service.grade('e1')).status, 'skipped'); assert.equal(changed.calls.length, 0);
});
test('student queues only own class, campus and verified uploaded file; wrong teacher assignment is rejected', async () => {
  const f = fixture();
  await assert.rejects(f.service.queue({ ...teacher, subjects: ['Ngữ Văn'] }, { id: 'e1' }), /phân công/);
  await assert.rejects(f.service.queue({ ...student, role: 'student', accessCode: 'HS9999' }, { id: 'e1' }), /không thuộc/);
  await f.service.queue({ ...student, role: 'student' }, { id: 'e1', uploadReceipt: 'receipt' });
  assert.equal(f.calls[0][0], 'verifyStudentUpload'); assert.equal(f.calls[0][1].fileId, 'file');
  const other = fixture(); await assert.rejects(other.service.queue({ ...student, role: 'student', className: '7A' }, { id: 'e1' }), /lớp vừa thay đổi/);
});
test('file reset races and teacher review are protected; temporary quota errors are queued for automatic retry without sending', async () => {
  const f = fixture(async (_, __, store) => { store.put('artifacts/app/public/data/handwritten_submissions/e1', { ...store.get('artifacts/app/public/data/handwritten_submissions/e1'), fileId: 'new-file' }); return { result: 'Điểm tự luận đề xuất: 5/5' }; });
  await f.service.queue(teacher, { id: 'e1' }); assert.equal((await f.service.grade('e1')).status, 'stale'); assert.equal(f.store.get(f.rowPath).aiScore, undefined);
  const error = fixture(async () => { throw Object.assign(new Error('Tất cả model hết hạn mức'), { status: 503 }); });
  await error.service.queue(teacher, { id: 'e1' }); await error.service.grade('e1');
  assert.equal(error.store.get(error.rowPath).aiStatus, 'queued'); assert.equal((await error.service.queue(teacher, { id: 'e1' })).status, 'queued');
  assert.equal((await error.service.status(teacher,{id:'e1'})).phase,'retry_wait');assert.deepEqual(await error.service.pendingIds(),[]);
  assert.equal((await error.service.queue(teacher, { id: 'e1', retry: true })).status, 'queued');
});
test('mail requires reviewed current revision and exact student, then sends once with approved comment only', async () => {
  const f = fixture(); await assert.rejects(f.service.send(teacher, { id: 'e1', reviewedAt: 1 }), /Duyệt và lưu/);
  const approved = { ...f.row, status: 'teacher_reviewed', teacherScore: 0, teacherMaxScore: 5, teacherComment: 'Cần thay số trước khi tính.', reviewedAt: 999, aiComment: 'PRIVATE DRAFT' };
  f.store.put(f.rowPath, approved); await f.service.send(teacher, { id: 'e1', reviewedAt: 999 });
  await f.service.send(teacher, { id: 'e1', reviewedAt: 999 });
  const mails = f.calls.filter(([a]) => a === 'deliverEssayFeedback'); assert.equal(mails.length, 1); assert.equal(mails[0][1].recipientValue, 'HS0001');
  assert.match(mails[0][1].body, /0\/5/); assert.match(mails[0][1].body, /thay số/); assert.doesNotMatch(mails[0][1].body, /PRIVATE/);
  await assert.rejects(f.service.send(teacher, { id: 'e1', reviewedAt: 998 }), /hiện tại/);
  assert.equal(essayWorkerAuthorized('secret', 'secret'), true); assert.equal(essayWorkerAuthorized('wrong', 'secret'), false);
});

test('preview authorizes every file chunk by submission, student, campus, year and teacher scope',async()=>{
  const f=fixture();const request={id:'e1',fileId:'file',submittedAt:100,offset:0};
  await f.service.file(teacher,request);await f.service.file({...student,role:'student'},request);
  assert.equal(f.calls.filter(([action])=>action==='getEssaySubmissionFile').length,2);
  for(const actor of [{...teacher,schoolCode:'TQK'},{...teacher,subjects:['Ngữ Văn']},{...student,role:'student',accessCode:'HS9999'},{...student,role:'student',schoolYear:'2025-2026'}])await assert.rejects(f.service.file(actor,request),/phân công|chính mình/);
  await assert.rejects(f.service.file(teacher,{...request,fileId:'new'}),/thay đổi/);
  await assert.rejects(f.service.file(teacher,{...request,offset:1}),/Vị trí/);
  assert.equal(f.calls.length,2,'rejected requests do not fetch a Drive file');
});

test('returned feedback keeps the exact sent annotation snapshot when a later draft is saved',async()=>{
  const f=fixture();const annotations={version:1,fileId:'file',submittedAt:100,pages:{1:[{kind:'tick',color:'#dc2626',width:3,points:[{x:100,y:200}]}]}};
  f.store.put(f.rowPath,{...f.row,status:'teacher_reviewed',teacherScore:0,teacherMaxScore:5,teacherComment:'Đã đối chiếu.',teacherAnnotations:annotations,reviewedAt:999});
  await f.service.send(teacher,{id:'e1',reviewedAt:999});
  const returned=f.store.get(f.rowPath).returnedReview;assert.deepEqual(returned.teacherAnnotations,annotations);assert.equal(returned.teacherScore,0);
  f.store.put(f.rowPath,{...f.store.get(f.rowPath),teacherScore:5,reviewedAt:1000,teacherAnnotations:{...annotations,pages:{}}});
  assert.deepEqual(f.store.get(f.rowPath).returnedReview,returned);
  assert.match(f.calls.find(([action])=>action==='deliverEssayFeedback')[1].body,/nét chấm/);
});
test('at most four AI jobs run at once, and a human review completed while AI runs stays authoritative', async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const f = fixture(async () => { await gate; return { result:'Điểm tự luận đề xuất: 5/5' }; });
  for (const id of ['e2','e3','e4','e5']) f.store.put(`${f.root}/handwritten_submissions/${id}`, { ...f.row, fileId:id });
  for (const id of ['e1','e2','e3','e4','e5']) await f.service.queue(teacher,{id});
  const runs=['e1','e2','e3','e4'].map(id=>f.service.grade(id));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await f.service.grade('e5')).status,'skipped'); assert.equal(f.calls.length,4);
  assert.equal((await f.service.status(teacher,{id:'e5'})).phase,'waiting');
  f.store.put(f.rowPath,{...f.store.get(f.rowPath),status:'teacher_reviewed',teacherScore:0,teacherMaxScore:5,teacherComment:'Giáo viên đã đối chiếu.'});
  release();await Promise.all(runs);await f.service.grade('e5');
  assert.equal(f.calls.length,5);const saved=f.store.get(f.rowPath);assert.equal(saved.status,'teacher_reviewed');assert.equal(saved.teacherScore,0);assert.equal(saved.teacherComment,'Giáo viên đã đối chiếu.');
});

test('status is scoped and distinguishes starting, processing, stalled and genuine provider errors',async()=>{
  let clock=1000,release;
  const gate=new Promise(resolve=>{release=resolve;});
  const f=fixture(async()=>{await gate;return {result:'Mức nhận xét đề xuất: A+'};},()=>clock);
  await f.service.queue(teacher,{id:'e1'});
  assert.equal((await f.service.status(teacher,{id:'e1'})).phase,'starting');
  await assert.rejects(f.service.status({...teacher,schoolCode:'TQK'},{id:'e1'}),/phân công/);
  await assert.rejects(f.service.status({...student,role:'student',accessCode:'other'},{id:'e1'}),/chính mình/);
  const grading=f.service.grade('e1');await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await f.service.status(teacher,{id:'e1'})).phase,'processing');
  await f.service.queue(teacher,{id:'e1',retry:true});assert.equal(f.calls.length,1,'retry does not replace an active run');
  clock+=220000;
  assert.equal((await f.service.status(teacher,{id:'e1'})).retryAllowed,true);
  assert.deepEqual(await f.service.pendingIds(),['e1']);
  await f.service.queue(teacher,{id:'e1',retry:true});
  release();assert.equal((await grading).status,'stale','late old response cannot overwrite a retry');
  await f.service.grade('e1');assert.equal((await f.service.status(teacher,{id:'e1'})).phase,'done');
  f.store.put(f.rowPath,{...f.store.get(f.rowPath),aiStatus:'error',aiError:'Gemini đang hết hạn mức trên các khóa đã thử.'});
  assert.match((await f.service.status(teacher,{id:'e1'})).message,/hết hạn mức/);
});

test('server recovers a recent uploaded paper after the browser closes, persists an AI draft and never sends it without teacher approval',async()=>{
  const f=fixture(async(action,payload)=>action==='gradeQueuedEssay'?{result:'Mức nhận xét đề xuất: A+\n\nNHẬN XÉT GỬI HỌC SINH:\nEm làm đúng.\n\nGHI CHÚ RIÊNG CHO GIÁO VIÊN:\nCần duyệt.'}:{status:'success',fileId:payload.fileId});
  assert.deepEqual(await f.service.pendingIds(),[]);
  assert.equal((await f.service.recoverUnqueued()).registered,1,'legacy client paper with a verified receipt is recovered without a teacher page');
  assert.equal(f.store.get(f.rowPath).aiQueueState,'registered');
  await Promise.all([f.service.recoverUnqueued(),f.service.grade('e1')]);
  const saved=f.store.get(f.rowPath);assert.equal(saved.aiAssessment,'A+');assert.equal(saved.aiComment,'Em làm đúng.');
  assert.equal(saved.teacherAssessment,undefined);assert.equal(saved.feedbackSentAt,undefined);
  assert.equal(f.calls.filter(([action])=>action==='gradeQueuedEssay').length,1);assert.equal(f.calls.some(([action])=>action==='deliverEssayFeedback'),false);
});

test('recovery refuses unowned uploads, keeps locked-year papers waiting and removes already completed discovery markers',async()=>{
  const f=fixture(async()=>{throw Object.assign(new Error('Tệp không thuộc lượt tải của học sinh hoặc đã hết hạn.'),{status:403});});
  f.store.put(f.rowPath,{...f.row,aiQueueState:'unregistered'});
  assert.equal((await f.service.recoverUnqueued()).registered,0);assert.equal(f.store.get(f.rowPath).aiQueueState,'needs_teacher');
  assert.deepEqual(await f.service.pendingIds(),[]);assert.equal(f.calls.some(([action])=>action==='gradeQueuedEssay'),false);
  const locked=fixture();locked.store.put(locked.rowPath,{...locked.row,aiQueueState:'unregistered'});
  locked.store.put(`${locked.root}/settings/global`,{schoolYear:scope.schoolYear,inputYearLocks:{[scope.schoolYear]:true}});
  await locked.service.recoverUnqueued();assert.equal(locked.store.get(locked.rowPath).aiQueueState,'unregistered');assert.equal(locked.calls.length,0);
  locked.store.put(`${locked.root}/settings/global`,{schoolYear:scope.schoolYear});
  assert.equal((await locked.service.recoverUnqueued()).registered,1);
  const done=fixture();done.store.put(done.rowPath,{...done.row,aiQueueState:'unregistered',aiStatus:'graded',teacherScore:0,status:'teacher_reviewed'});
  await done.service.recoverUnqueued();assert.equal(done.store.get(done.rowPath).aiQueueState,'ignored');assert.equal(done.store.get(done.rowPath).teacherScore,0);assert.equal(done.calls.length,0);
});

test('transient AI errors retry from durable state after restart, release capacity and save the result without browser activity',async()=>{
  let clock=1000,attempts=0;
  const bridge=async()=>{if(++attempts<3)throw Object.assign(new Error('Gemini HTTP 503 high demand'),{status:503});return {result:'Mức nhận xét đề xuất: A\n\nNHẬN XÉT GỬI HỌC SINH:\nEm kiểm tra lại dấu trừ.'};};
  const f=fixture(bridge,()=>clock);await f.service.queue(teacher,{id:'e1'});
  let result=await f.service.grade('e1');assert.equal(result.status,'queued');assert.equal(f.store.get(f.rowPath).aiError,'');
  assert.equal((await f.service.grade('e1')).status,'skipped');assert.deepEqual(await f.service.pendingIds(),[]);assert.equal(attempts,1);
  clock=result.retryAt;
  const restarted=createEssayWorkService({store:f.store,appId:'app',now:()=>clock,bridge});
  assert.deepEqual(await restarted.pendingIds(),['e1']);result=await restarted.grade('e1');assert.equal(result.status,'queued');
  clock=result.retryAt;await restarted.grade('e1');
  assert.equal(attempts,3);assert.equal(f.store.get(f.rowPath).aiAssessment,'A');assert.equal(f.store.get(f.rowPath).aiStatus,'graded');
  assert.deepEqual(await restarted.pendingIds(),[]);assert.equal(f.store.get(f.rowPath).teacherScore,undefined);assert.equal(f.store.get(f.rowPath).feedbackSentAt,undefined);
  assert.deepEqual(f.store.get('artifacts/app/server_essay_ai_runtime/pool').active,[]);
});

test('automatic retry is bounded and a changed file is never graded by an old retry',async()=>{
  let clock=1000,attempts=0;
  const f=fixture(async()=>{attempts++;throw Object.assign(new Error('Gemini HTTP 503 high demand'),{status:503});},()=>clock);
  await f.service.queue(teacher,{id:'e1'});
  for(let i=0;i<6;i++){const result=await f.service.grade('e1');if(i<5)clock=result.retryAt;}
  assert.equal(attempts,6);assert.equal(f.store.get(f.rowPath).aiStatus,'error');assert.deepEqual(await f.service.pendingIds(),[]);
  assert.equal((await f.service.grade('e1')).status,'skipped');assert.equal(attempts,6);
  const replaced=fixture(async()=>{throw Object.assign(new Error('timeout'),{status:504});},()=>clock);
  await replaced.service.queue(teacher,{id:'e1'});const retry=await replaced.service.grade('e1');
  replaced.store.put(replaced.rowPath,{...replaced.store.get(replaced.rowPath),fileId:'new-file'});clock=retry.retryAt;
  assert.equal((await replaced.service.grade('e1')).status,'skipped');assert.equal(replaced.calls.length,1);
  assert.deepEqual(await replaced.service.pendingIds(),[],'stale retry markers are removed instead of blocking future retries');
});

test('a new verified file can queue while an old file is finishing, and the old result cannot overwrite it',async()=>{
  let release,calls=0;const gate=new Promise(resolve=>{release=resolve;});
  const f=fixture(async()=>{if(++calls===1)await gate;return {result:'Mức nhận xét đề xuất: A+\n\nNHẬN XÉT GỬI HỌC SINH:\nEm làm đúng.'};});
  await f.service.queue(teacher,{id:'e1'});const old=f.service.grade('e1');await new Promise(resolve=>setImmediate(resolve));
  f.store.put(f.rowPath,{...f.store.get(f.rowPath),fileId:'new-file',aiStatus:'queued',aiQueueState:'unregistered'});
  await f.service.queue(teacher,{id:'e1',fileId:'new-file',submittedAt:100});
  assert.equal((await f.service.grade('e1')).status,'done');release();assert.equal((await old).status,'stale');
  assert.equal(f.store.get(f.rowPath).fileId,'new-file');assert.equal(f.store.get(f.rowPath).aiAssessment,'A+');
});
