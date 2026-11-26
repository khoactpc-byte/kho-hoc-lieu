import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import {FieldValue,FieldPath} from 'firebase-admin/firestore';
import { parseFragment } from 'parse5';
import { buildEssayGradingPrompt, essayFeedbackBody, parseEssayDraftAssessment, ESSAY_ASSESSMENT_LEVELS } from '../../src/utils/essayGrading.js';
import { teacherHasContentScope } from '../../src/utils/teacherAccess.js';
import { recordBelongsToStudent } from '../../src/utils/studentRecords.js';
import { documentId, fail, writable,activeStudent } from './dataPolicy.mjs';
import { ESSAY_CHUNK_BYTES, ESSAY_FILE_LIMIT, validateEssayAnnotations } from '../../src/utils/essayAnnotations.js';
import {studentEssayComment} from '../../src/utils/essayFeedback.js';
import {ESSAY_AI_PARALLEL_LIMIT,ESSAY_AI_LEASE_MS} from '../../src/utils/essayAiPolicy.js';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fingerprint = row => digest(['fileId', 'submittedAt', 'quizId', 'studentId', 'studentAccessCode', 'schoolCode', 'schoolYear', 'grade', 'subject', 'lesson'].map(k => row[k] ?? null));
const sameScope = (a, b) => ['schoolCode', 'schoolYear', 'grade', 'subject', 'lesson'].every(k => !a[k] || String(a[k]) === String(b[k]));
export {ESSAY_AI_PARALLEL_LIMIT,ESSAY_AI_LEASE_MS}; // Bridge timeout is 150 seconds.
const leaseUntil = slot => Math.min(slot.until, slot.until - (slot.leaseMs || 20*60*1000) + ESSAY_AI_LEASE_MS);
const textOf = html => {
  const read = node => node.nodeName === '#text' ? node.value : ['script', 'style'].includes(node.tagName) ? '' : (node.childNodes || []).map(read).join(' ') + '\n';
  return read(parseFragment(String(html || '')));
};
export const essayWorkerAuthorized = (token, expected) => !!expected && typeof token === 'string' && Buffer.byteLength(token) === Buffer.byteLength(expected) && timingSafeEqual(Buffer.from(token), Buffer.from(expected));
export async function essayBridge(action, payload, { env = process.env, fetchImpl = fetch } = {}) {
  fail(env.APPS_SCRIPT_URL && env.APPS_SCRIPT_CLIENT_TOKEN && env.IDENTITY_BRIDGE_TOKEN, 503, 'Chưa cấu hình máy chủ chấm bài.');
  try {
    const response = await fetchImpl(env.APPS_SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, action, clientToken: env.APPS_SCRIPT_CLIENT_TOKEN, identityBridgeToken: env.IDENTITY_BRIDGE_TOKEN }), signal: AbortSignal.timeout(action === 'gradeQueuedEssay' ? 150000 : 20000) });
    fail(response.ok, 502, 'Máy chủ chấm bài chưa phản hồi.');
    const result = await response.json();
    fail(result.status === 'success', 503, String(result.message || 'Chưa xử lý được bài.').replace(/AIza[\w-]+/g, '[ẩn khóa]').slice(0, 700));
    return result;
  } catch (error) {
    if (error.status) throw error;
    const timeout = ['AbortError', 'TimeoutError'].includes(error.name);
    throw Object.assign(new Error(timeout ? 'Máy chủ AI hết thời gian chờ. Bài được giữ nguyên; hãy bấm Chấm bằng AI để thử lại.'
      : error instanceof SyntaxError ? 'Máy chủ Google trả dữ liệu không hợp lệ. Bài được giữ nguyên; hãy thử lại.'
        : 'Chưa kết nối được máy chủ Google để xử lý bài. Bài được giữ nguyên; hãy thử lại.'), {
      status: timeout ? 504 : 502, code: timeout ? 'essay_bridge_timeout' : error instanceof SyntaxError ? 'essay_bridge_response' : 'essay_bridge_network',
    });
  }
}
export async function dispatchEssayJobs(ids, { env = process.env, fetchImpl = fetch } = {}) {
  void fetchImpl;
  fail(env.CLOUDFLARE_BACKGROUND_ENABLED === 'true', 503, 'Bộ xử lý nền Cloudflare chưa được bật.');
  // Persistent pending jobs are consumed by the Cloudflare Cron Worker. Never
  // start long AI work in a Pages waitUntil or replay it through an old server.
  return { queued: ids.length };
}
export function createEssayWorkService({ store, appId, now = Date.now, bridge = essayBridge }) {
  const root = `artifacts/${appId}/public/data`, ref = (kind, id) => store.doc(`${root}/${kind}/${documentId(id)}`);
  const jobRef = id => store.doc(`artifacts/${appId}/server_essay_ai_jobs/${documentId(id)}`);
  const settingsRef = ref('settings', 'global');
  const poolRef = store.doc(`artifacts/${appId}/server_essay_ai_runtime/pool`);
  const recoveryRef=store.doc(`artifacts/${appId}/server_essay_ai_runtime/recovery`);
  const staff = (actor, row) => fail(actor?.role === 'admin' || teacherHasContentScope(actor, row), 403, 'Không được phân công bài tự luận này.');
  async function queue(actor, { id, retry = false, uploadReceipt,fileId,submittedAt }) {
    const target = ref('handwritten_submissions', id), job = jobRef(id);
    let verifiedFingerprint;
    if (actor.role === 'student') {
      const source = (await target.get()).data();
      fail(source && source.studentAccessCode === actor.accessCode, 403, 'Bài nộp không thuộc học sinh.');
      await bridge('verifyStudentUpload', { studentId: source.studentId, accessCode: actor.accessCode, fileId: source.fileId, uploadReceipt: uploadReceipt || source.uploadReceipt });
      verifiedFingerprint = fingerprint(source);
    }
    return store.runTransaction(async tx => {
      const row = (await tx.get(target)).data(), settings = (await tx.get(settingsRef)).data() || {}, previous = (await tx.get(job)).data();
      fail(row?.fileId && !['left_page', 'locked_left_page'].includes(row.status), 400, 'Bài chưa có tệp tự luận hợp lệ.');
      if(fileId!==undefined || submittedAt!==undefined)fail(row.fileId===fileId && (Number(row.submittedAt)||0)===submittedAt,409,'Tệp bài làm vừa thay đổi. Chọn lại bài trước khi chấm AI.');
      writable(settings, row.schoolYear);
      if (actor.role === 'student') {
        fail(actor.accessCode && actor.accessCode === row.studentAccessCode && actor.schoolYear === row.schoolYear && actor.schoolCode === row.schoolCode && settings.schoolYear === row.schoolYear, 403, 'Chỉ được xếp chấm bài của chính mình.');
        fail(fingerprint(row) === verifiedFingerprint && String(actor.className || actor.grade).match(/^\d+/)?.[0] === String(row.grade), 403, 'Tệp hoặc lớp vừa thay đổi.');
        fail(!retry, 403, 'Giáo viên quyết định chấm lại.');
      } else staff(actor, row);
      const allowReviewed = actor.role !== 'student' && retry && row.status === 'teacher_reviewed';
      if (row.status === 'teacher_reviewed' && !allowReviewed || row.aiStatus === 'graded' && !retry) {if(row.aiQueueState==='unregistered')tx.set(target,{aiQueueState:'registered'},{mergeFields:['aiQueueState']});return { status: 'done' };}
      if (previous?.fingerprint===fingerprint(row) && (previous.lockUntil > now() && row.aiStartedAt + ESSAY_AI_LEASE_MS > now() || ['pending','retry_wait'].includes(previous.state) && !retry)) {if(row.aiQueueState==='unregistered')tx.set(target,{aiQueueState:'registered'},{mergeFields:['aiQueueState']});return { status: 'queued' };}
      if ((previous?.state === 'error' && previous.fingerprint===fingerprint(row) || row.aiStatus === 'error') && !retry) return { status: 'error', message: 'AI chưa chấm được; giáo viên có thể bấm Chấm lại AI.' };
      if (actor.role === 'student') {
        const slotRef = store.doc(`artifacts/${appId}/server_essay_ai_files/${digest([row.fileId, row.studentAccessCode])}`);
        const slot = (await tx.get(slotRef)).data();
        fail(!slot || slot.id === id, 409, 'Tệp này đã được xếp chấm. Không tạo lượt trùng.');
        tx.set(slotRef, { id });
      }
      tx.set(job, { id, state: 'pending', fingerprint: fingerprint(row), requestedAt: now(), lockUntil: 0,
        allowReviewed, reviewedAt: allowReviewed ? row.reviewedAt || 0 : 0 });
      tx.set(target, { aiStatus: 'queued', aiError: '', aiAutoRequestedAt: now(),aiQueueState:'registered',aiRetryAt:0 }, { mergeFields: ['aiStatus', 'aiError', 'aiAutoRequestedAt','aiQueueState','aiRetryAt'] });
      return { status: 'queued' };
    });
  }
  async function status(actor, { id }) {
    const row=(await ref('handwritten_submissions',id).get()).data();
    fail(row,404,'Không tìm thấy bài nộp.');
    if(actor?.role==='student') fail(actor.accessCode && row.studentAccessCode===actor.accessCode && row.schoolCode===actor.schoolCode && row.schoolYear===actor.schoolYear,403,'Chỉ được xem trạng thái bài của chính mình.');
    else staff(actor,row);
    const job=(await jobRef(id).get()).data();
    if(row.aiStatus==='graded' && job?.state!=='pending')return {status:'done',phase:'done',message:'AI đã chấm nháp. Giáo viên kiểm tra trước khi lưu.'};
    if(row.aiStatus==='error')return {status:'error',phase:'error',message:row.aiError || 'AI chưa chấm được. Giáo viên có thể thử lại.'};
    if(job?.state==='retry_wait')return {status:'queued',phase:'retry_wait',retryAt:job.retryAt,message:'AI tạm bận. Máy chủ đã lưu bài và sẽ tự thử lại; thầy cô không cần mở trang để chấm.'};
    if(job?.state!=='pending')return {status:'idle',phase:'idle',retryAllowed:true,message:'Chưa có lượt chấm đang chạy. Bấm Chấm bằng AI để bắt đầu.'};
    const started=Number(row.aiStartedAt)||0;
    if(job.lockUntil>now() && started+ESSAY_AI_LEASE_MS>now())return {status:'queued',phase:'processing',message:'AI đang đọc và chấm bài. Thầy cô có thể chuyển sang bài khác.'};
    if(started && job.lockUntil>0 || now()-job.requestedAt>30000)return {status:'queued',phase:'delayed',retryAllowed:true,message:'Máy chủ chưa bắt đầu hoặc lượt xử lý đã quá lâu. Có thể bấm Thử xử lý lại; không tạo hai lượt chấm đồng thời.'};
    const pool=(await poolRef.get()).data() || {};
    const active=(pool.active || []).filter(slot=>leaseUntil(slot)>now());
    return {status:'queued',phase:active.length>=ESSAY_AI_PARALLEL_LIMIT?'waiting':'starting',message:active.length>=ESSAY_AI_PARALLEL_LIMIT
      ? 'Máy chủ đang chấm các bài khác. Bài này sẽ được xử lý khi có chỗ trống; chưa có kết luận hết hạn mức AI.'
      : 'Máy chủ đã nhận bài và đang khởi động chấm AI.'};
  }
  async function grade(id) {
    const target = ref('handwritten_submissions', id), job = jobRef(id), run = randomUUID();
    const row = await store.runTransaction(async tx => {
      const current = (await tx.get(target)).data(), pending = (await tx.get(job)).data(), settings = (await tx.get(settingsRef)).data() || {}, pool = (await tx.get(poolRef)).data() || {};
      if (!pending || !['pending','retry_wait'].includes(pending.state) || pending.retryAt>now() || pending.lockUntil > now() && Number(current?.aiStartedAt)+ESSAY_AI_LEASE_MS > now()) return null;
      if (!current || fingerprint(current) !== pending.fingerprint || current.status === 'teacher_reviewed' && (!pending.allowReviewed || pending.reviewedAt !== (current.reviewedAt || 0))) { tx.set(job, { state: 'stale',lockUntil:0,retryAt:FieldValue.delete() }, { mergeFields: ['state','lockUntil','retryAt'] }); return null; }
      if (settings.maintenance?.active) return null;
      if (settings.inputYearLocks?.[current.schoolYear]) {
        tx.set(job, { state: 'error', lockUntil: 0,retryAt:FieldValue.delete() }, { mergeFields: ['state', 'lockUntil','retryAt'] });
        tx.set(target, { aiStatus: 'error', aiError: 'Năm học đang khóa. Giáo viên có thể chấm lại sau khi mở khóa.' }, { mergeFields: ['aiStatus', 'aiError'] });
        return null;
      }
      writable(settings, current.schoolYear);
      const active = (pool.active || []).filter(slot => leaseUntil(slot) > now());
      if (active.length >= ESSAY_AI_PARALLEL_LIMIT) return null;
      tx.set(poolRef, { active: [...active, { run, until: now() + ESSAY_AI_LEASE_MS,leaseMs:ESSAY_AI_LEASE_MS }] });
      const attempts=Number(pending.attempts || 0)+1;
      tx.set(job, { state:'pending',lockUntil: now() + ESSAY_AI_LEASE_MS, run,leaseMs:ESSAY_AI_LEASE_MS,attempts,retryAt:FieldValue.delete() }, { mergeFields: ['state','lockUntil', 'run','leaseMs','attempts','retryAt'] });
      tx.set(target, { aiStatus: 'grading', aiStartedAt: now(), aiRunId: run,aiRetryAt:0 }, { mergeFields: ['aiStatus', 'aiStartedAt', 'aiRunId','aiRetryAt'] });
      return {...current,_aiAttempt:attempts};
    });
    if (!row) return { status: 'skipped' };
    try {
      const quizId = row.quizId;
      const privateQuiz = quizId ? (await store.doc(`artifacts/${appId}/server_quizzes/${documentId(quizId)}`).get()).data() : null;
      const publicQuiz = quizId ? (await ref('lesson_quizzes', quizId).get()).data() : null;
      const quiz = privateQuiz || publicQuiz;
      fail(!quiz || sameScope(quiz, row), 403, 'Đề không khớp bài nộp.');
      const noteId = `${row.schoolCode === 'NAN' ? '' : `${row.schoolCode}_`}g${row.grade}_${row.subject.replace(/\s/g, '')}_l${row.lesson}`;
      const note = (await ref('lesson_notes', noteId).get()).data();
      fail(!note || sameScope(note, row), 403, 'Học liệu không khớp bài nộp.');
      const assignmentText=textOf(quiz?.content || '').trim() || (quiz?.quizData?.essayQuestions || []).map((question,i)=>`Bài ${i+1}. ${question.text}`).join('\n');
      const prompt = buildEssayGradingPrompt({ submission: row, assignmentText, lessonText: textOf(note?.content || '') });
      const result = await bridge('gradeQueuedEssay', { fileId: row.fileId, schoolCode: row.schoolCode, grade: row.grade, subject: row.subject, lesson: row.lesson, schoolYear: row.schoolYear, prompt });
      const feedback = String(result.result || result.text || '').trim();
      fail(feedback && feedback.length < 50000, 502, 'AI chưa trả bản nhận xét hợp lệ.');
      const parsed = parseEssayDraftAssessment(feedback);
      return await finish(id, row, run, { aiStatus: 'graded', aiScore: parsed.score, aiMaxScore: parsed.maxScore,
        aiAssessment:parsed.assessment,aiAssessmentMode:parsed.mode,aiNeedsReview: parsed.needsReview, aiComment: studentEssayComment(feedback),aiStudentComment:studentEssayComment(feedback),aiFeedbackVersion:2,
        aiModel: String(result.model || '').slice(0, 100), aiGradedAt: now(), aiError: '' }, 'done',{teacherAnalysis:feedback});
    } catch (error) {
      // Structural diagnostics only: no student work, prompts or credentials.
      console.warn('Essay AI failed', { code: error.code || 'essay_processing_error', status: error.status || 500, name: error.name });
      const transient=[429,502,503,504].includes(error.status) && !/chưa cấu hình|api.key.invalid|api key not valid/i.test(error.message || '');
      if(transient && row._aiAttempt<6){
        const delay=/quota|hạn mức|429|RESOURCE_EXHAUSTED/i.test(error.message || '')?Math.max(300000,[30000,120000,300000,600000,900000][row._aiAttempt-1]):[30000,120000,300000,600000,900000][row._aiAttempt-1];
        const retryAt=now()+delay;
        await finish(id,row,run,{aiStatus:'queued',aiRetryAt:retryAt,aiError:'',aiFailedAt:now()},'retry_wait',{retryAt,lastErrorCode:error.code || 'provider_busy'});
        return {status:'queued',retryAt};
      }
      await finish(id, row, run, { aiStatus: 'error',aiRetryAt:0, aiError: error.status ? error.message : 'Chưa chấm được. Giữ bài để giáo viên thử lại.', aiFailedAt: now() }, 'error',{retryAt:FieldValue.delete()});
      return { status: 'error' };
    }
  }
  async function finish(id, source, run, patch, state, privatePatch={}) {
    return store.runTransaction(async tx => {
      const target = ref('handwritten_submissions', id), job = jobRef(id), current = (await tx.get(target)).data(), pending = (await tx.get(job)).data(), pool = (await tx.get(poolRef)).data() || {}, settings = (await tx.get(settingsRef)).data() || {};
      tx.set(poolRef, { active: (pool.active || []).filter(slot => slot.run !== run && slot.until > now()) });
      if (!current || current.aiRunId !== run || pending?.run !== run || fingerprint(current) !== fingerprint(source)) {
        if (pending?.run === run) tx.set(job, { state: 'stale', lockUntil: 0 }, { mergeFields: ['state', 'lockUntil'] });
        return { status: 'stale' };
      }
      if (settings.maintenance?.active || settings.inputYearLocks?.[current.schoolYear]) {
        tx.set(job, { state: 'error', lockUntil: 0 }, { mergeFields: ['state', 'lockUntil'] });
        tx.set(target, { aiStatus: 'error', aiError: 'Hệ thống đang bảo trì hoặc năm học vừa khóa. Chưa lưu điểm AI.' }, { mergeFields: ['aiStatus', 'aiError'] });
        return { status: 'locked' };
      }
      if (current.status !== 'teacher_reviewed' && patch.aiStatus === 'graded') patch.status = 'ai_graded';
      tx.set(target, patch, { mergeFields: Object.keys(patch) }); tx.set(job, { state, lockUntil: 0,retryAt:FieldValue.delete(),...privatePatch }, { mergeFields: [...new Set(['state', 'lockUntil','retryAt',...Object.keys(privatePatch)])] });
      return { status: state };
    });
  }
  async function send(actor, { id, reviewedAt }) {
    const target = ref('handwritten_submissions', id), row = (await target.get()).data();
    fail(row, 404, 'Không tìm thấy bài nộp.'); staff(actor, row);
    const score = Number(String(row.teacherScore).replace(',', '.')), maximum = Number(String(row.teacherMaxScore).replace(',', '.'));
    const validAssessment=ESSAY_ASSESSMENT_LEVELS.includes(row.teacherAssessment) && (row.teacherScore==null || row.teacherScore==='');
    fail(row.status === 'teacher_reviewed' && Number.isFinite(row.reviewedAt) && row.reviewedAt === reviewedAt && (validAssessment || !row.teacherAssessment && row.teacherScore != null && row.teacherScore !== '' && Number.isFinite(score) && maximum > 0 && maximum <= 1000 && score >= 0 && score <= maximum), 409, 'Duyệt và lưu bản chấm hiện tại trước khi gửi.');
    writable((await settingsRef.get()).data() || {}, row.schoolYear);
    let student = row.studentId ? (await ref('students', row.studentId).get()).data() : null;
    if (!student || !recordBelongsToStudent(row, student)) {
      const matches = await store.collection(`${root}/students`).where('accessCode', '==', row.studentAccessCode).limit(30).get();
      student = matches.docs.map(d => d.data()).find(s => s.schoolYear === row.schoolYear && s.schoolCode === row.schoolCode);
    }
    fail(student && recordBelongsToStudent(row, student) && student.schoolCode === row.schoolCode && student.schoolYear === row.schoolYear && String(student.className || student.grade).match(/^\d+/)?.[0] === String(row.grade), 409, 'Chưa đối chiếu được người nhận. Không gửi sang hồ sơ khác.');
    if (row.feedbackSentReviewAt === reviewedAt) return { sent: true, replayed: true };
    const annotations = row.teacherAnnotations ? validateEssayAnnotations(row.teacherAnnotations, row) : null;
    const messageId = `essay-${digest([id, reviewedAt, row.teacherScore, row.teacherMaxScore, row.teacherComment, ...(row.teacherAssessment ? [row.teacherAssessment] : [])])}`;
    const mail = await bridge('deliverEssayFeedback', { messageId, schoolYear: row.schoolYear, recipientValue: student.accessCode,
      recipientLabel: student.fullName || student.accessCode, title: `${row.subject} · Tuần ${row.lesson} · Kết quả tự luận`,
      body: essayFeedbackBody(row, student), sender: actor.fullName || 'Giáo viên' });
    await store.runTransaction(async tx => {
      const current = (await tx.get(target)).data();
      if (current?.reviewedAt === reviewedAt && fingerprint(current) === fingerprint(row)) tx.set(target, {
        feedbackSentReviewAt: reviewedAt, feedbackSentAt: now(), feedbackMessageId: mail.id || messageId,
        returnedReview: { reviewedAt, fileId: row.fileId, submittedAt: row.submittedAt || 0, teacherScore: row.teacherScore,
          teacherMaxScore: row.teacherMaxScore, ...(row.teacherAssessment ? {teacherAssessment:row.teacherAssessment} : {}), teacherComment: studentEssayComment(row.teacherComment), ...(annotations ? { teacherAnnotations: annotations } : {}) }
      }, { mergeFields: ['feedbackSentReviewAt', 'feedbackSentAt', 'feedbackMessageId', 'returnedReview'] });
    });
    return { sent: true, messageId: mail.id || messageId };
  }
  async function pendingIds() {
    const collection=store.collection(`artifacts/${appId}/server_essay_ai_jobs`);
    const [pending,retries]=await Promise.all([collection.where('state','==','pending').limit(20).get(),collection.where('retryAt','<=',now()).limit(20).get()]);
    const unique=new Map([...pending.docs,...retries.docs].filter(d=>['pending','retry_wait'].includes(d.data().state) && !(d.data().retryAt>now()) && (!d.data().lockUntil || leaseUntil({...d.data(),until:d.data().lockUntil})<=now())).map(d=>[d.id,d]));
    return [...unique.values()].sort((a,b)=>(a.data().retryAt || a.data().requestedAt)-(b.data().retryAt || b.data().requestedAt)).slice(0,ESSAY_AI_PARALLEL_LIMIT).map(d=>d.id);
  }
  async function recoverUnqueued() {
    const run=randomUUID(),claimed=await store.runTransaction(async tx=>{
      const lock=(await tx.get(recoveryRef)).data();if(lock?.until>now())return false;
      tx.set(recoveryRef,{run,until:now()+120000,afterId:lock?.afterId || ''});return {afterId:lock?.afterId || ''};
    });
    if(!claimed)return {registered:0};
    let registered=0,nextCursor=claimed.afterId;
    try{
      const collection=store.collection(`${root}/handwritten_submissions`);
      let legacy=collection.where('aiStatus','==','queued').orderBy(FieldPath.documentId());
      if(claimed.afterId)legacy=legacy.startAfter(claimed.afterId);
      const [flagged,page]=await Promise.all([collection.where('aiQueueState','==','unregistered').limit(10).get(),legacy.limit(50).get()]);
      nextCursor=page.size===50?page.docs.at(-1).id:'';
      const candidates=new Map([...flagged.docs,...page.docs.filter(d=>{const row=d.data();return !row.aiQueueState && !row.aiAutoRequestedAt && row.uploadReceipt && Number(row.submittedAt)>=now()-6*60*60*1000;})].map(d=>[d.id,d]));
      const stopAt=now()+100000;
      for(const document of candidates.values()){
        if(now()>stopAt)break;
        const row=document.data();
        if(row.status==='teacher_reviewed' || ['graded','left_page','locked_left_page'].includes(row.aiStatus)){
          await store.runTransaction(async tx=>{const target=ref('handwritten_submissions',document.id),current=(await tx.get(target)).data();if(current?.aiQueueState==='unregistered' && fingerprint(current)===fingerprint(row))tx.set(target,{aiQueueState:'ignored'},{mergeFields:['aiQueueState']});});
          continue;
        }
        try{
          if(!row.aiQueueState)await store.runTransaction(async tx=>{const target=ref('handwritten_submissions',document.id),current=(await tx.get(target)).data();if(current?.aiStatus==='queued' && !current.aiQueueState && !current.aiAutoRequestedAt && fingerprint(current)===fingerprint(row))tx.set(target,{aiQueueState:'unregistered'},{mergeFields:['aiQueueState']});});
          fail(row.studentId && row.uploadReceipt,403,'Chưa xác nhận được quyền sở hữu tệp. Giáo viên kiểm tra và chấm lại nếu cần.');
          const profile=(await ref('students',row.studentId).get()).data(),settings=(await settingsRef.get()).data() || {};
          const actor={...profile,role:'student',studentId:row.studentId,grade:String(profile?.className || '').match(/^\d+/)?.[0]};
          activeStudent(actor,profile,settings);
          const result=await queue(actor,{id:document.id,uploadReceipt:row.uploadReceipt,fileId:row.fileId,submittedAt:Number(row.submittedAt)||0});
          if(result.status==='queued')registered++;
          if(result.status==='error')throw Object.assign(new Error(result.message),{status:409});
        }catch(error){
          if(![400,403,404,409].includes(error.status) && !/không thuộc|hết hạn|không hợp lệ|không khớp/i.test(error.message || ''))continue;
          await store.runTransaction(async tx=>{
            const target=ref('handwritten_submissions',document.id),current=(await tx.get(target)).data();
            if(current?.aiQueueState==='unregistered' && fingerprint(current)===fingerprint(row) && current.status!=='teacher_reviewed')tx.set(target,{aiQueueState:'needs_teacher',aiStatus:'error',aiError:error.message},{mergeFields:['aiQueueState','aiStatus','aiError']});
          });
        }
      }
    }finally{
      await store.runTransaction(async tx=>{const lock=(await tx.get(recoveryRef)).data();if(lock?.run===run)tx.set(recoveryRef,{until:0,afterId:nextCursor},{mergeFields:['until','afterId']});});
    }
    return {registered};
  }
  async function analysis(actor,{id}) {
    fail(['teacher','admin'].includes(actor?.role),403,'Phân tích này chỉ dành cho giáo viên.');
    const row=(await ref('handwritten_submissions',id).get()).data();
    fail(row,404,'Không tìm thấy bài nộp.');staff(actor,row);
    const job=(await jobRef(id).get()).data();
    const current=job?.fingerprint===fingerprint(row) && job?.state==='done';
    return {analysis:current?String(job.teacherAnalysis || ''):row.aiFeedbackVersion===2?'Chưa có phân tích riêng của lượt chấm hiện tại.':String(row.aiComment || '')};
  }
  async function returned(actor,{messageId}) {
    fail(/^essay-[a-f0-9]{64}$/.test(messageId || ''),400,'Mã thư không hợp lệ.');
    let query=store.collection(`${root}/handwritten_submissions`).where('feedbackMessageId','==',messageId);
    if(actor?.role==='student')query=query.where('studentAccessCode','==',actor.accessCode || '');
    const snapshot=await query.limit(2).get();
    const record=snapshot.docs[0],row=record?.data();
    if(!row)return {submission:null};
    if(actor?.role==='student')fail(actor.accessCode && row.studentAccessCode===actor.accessCode && row.schoolCode===actor.schoolCode && row.schoolYear===actor.schoolYear,403,'Chỉ được xem bài đã trả của chính mình.');
    else staff(actor,row);
    const review=row.returnedReview;
    if(!review || review.fileId!==row.fileId || (review.submittedAt || 0)!==(row.submittedAt || 0))return {submission:null};
    return {submission:{id:record.id,fileId:row.fileId,submittedAt:row.submittedAt || 0,studentName:row.studentName || '',
      returnedReview:{reviewedAt:review.reviewedAt,fileId:review.fileId,submittedAt:review.submittedAt || 0,
        teacherScore:review.teacherScore ?? null,teacherMaxScore:review.teacherMaxScore ?? null,teacherAssessment:review.teacherAssessment || '',
        teacherComment:studentEssayComment(review.teacherComment),...(review.teacherAnnotations?{teacherAnnotations:validateEssayAnnotations(review.teacherAnnotations,row)}:{})}}};
  }
  async function file(actor, { id, fileId, submittedAt, offset = 0 }) {
    const row = (await ref('handwritten_submissions', id).get()).data();
    fail(row?.fileId, 404, 'Không tìm thấy tệp bài nộp.');
    if (actor?.role === 'student') fail(actor.accessCode && row.studentAccessCode === actor.accessCode && row.schoolCode === actor.schoolCode && row.schoolYear === actor.schoolYear, 403, 'Chỉ được xem bài của chính mình.');
    else staff(actor, row);
    fail(row.fileId === fileId && (Number(row.submittedAt) || 0) === submittedAt, 409, 'Tệp bài nộp vừa thay đổi. Hãy mở lại bài.');
    fail(Number.isSafeInteger(offset) && offset >= 0 && offset < ESSAY_FILE_LIMIT && offset % ESSAY_CHUNK_BYTES === 0, 400, 'Vị trí đọc tệp không hợp lệ.');
    return bridge('getEssaySubmissionFile', { fileId: row.fileId, schoolCode: row.schoolCode, schoolYear: row.schoolYear,
      grade: row.grade, subject: row.subject, offset });
  }
  return { queue, status, grade, send, pendingIds, file,analysis,returned,recoverUnqueued };
}
