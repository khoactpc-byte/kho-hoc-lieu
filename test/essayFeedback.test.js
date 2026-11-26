import test from 'node:test';
import assert from 'node:assert/strict';
import {studentEssayComment,essayDraftStudentComment,readEssayFeedbackMessage} from '../src/utils/essayFeedback.js';
import {essayFeedbackBody,essayReviewValues} from '../src/utils/essayGrading.js';

export const report='Mức nhận xét đề xuất: A+\n\nNHẬN XÉT GỬI HỌC SINH:\nNhận xét sơ bộ: Em làm đúng các phép tính.\n\nCâu 1: Giữ đúng dấu trừ khi quy đồng.\n\nGHI CHÚ RIÊNG CHO GIÁO VIÊN:\nĐiều giáo viên cần kiểm tra lại: Giáo viên chưa cung cấp biểu điểm. PRIVATE_FIXTURE_NOTE';

test('student feedback excludes proposals and private notes, including reports copied from older AI drafts',()=>{
  const clean=studentEssayComment(report);
  assert.match(clean,/Em làm đúng/);assert.match(clean,/Giữ đúng dấu trừ/);
  assert.doesNotMatch(clean,/đề xuất|GIÁO VIÊN|biểu điểm|PRIVATE_FIXTURE_NOTE/);
  const legacy='Mức nhận xét đề xuất: Cần giáo viên kiểm tra\n\nNhận xét sơ bộ: Bài trình bày rõ. Tuy nhiên giáo viên chưa cung cấp đề bài và biểu điểm, AI chưa đủ dữ kiện.\n\nĐối chiếu từng câu và từng bước:\nCâu 1: 2 + 3 = 5, đúng.\n\nHướng dẫn sửa từng bước: Em ghi dấu bằng rõ hơn.\n\nĐiều giáo viên cần kiểm tra lại: Kiểm tra đề gốc.';
  assert.match(studentEssayComment(legacy),/2 \+ 3 = 5/);
  assert.doesNotMatch(studentEssayComment(legacy),/giáo viên|biểu điểm|đề xuất|dữ kiện|đề gốc/i);
  assert.equal(studentEssayComment('Em thực hiện đúng phép tính.'),'Em thực hiện đúng phép tính.');
  assert.equal(essayDraftStudentComment({aiComment:report}),'Em làm đúng các phép tính.\n\nCâu 1: Giữ đúng dấu trừ khi quy đồng.');
  assert.equal(essayDraftStudentComment({teacherComment:'Nhận xét đã duyệt',aiComment:report},{teacherComment:''}),'');
});

test('only the approved result is included in mail; legacy mail can render a clear grade and safe feedback',()=>{
  const body=essayFeedbackBody({lesson:'1',grade:'6',subject:'Toán',schoolYear:'2026-2027',teacherScore:9.5,teacherMaxScore:10,teacherComment:report},{fullName:'Học sinh mẫu',className:'6A'});
  assert.doesNotMatch(body,/PRIVATE_FIXTURE_NOTE|đề xuất|biểu điểm/);
  const message=readEssayFeedbackMessage(body);
  assert.deepEqual(message.review,{teacherScore:'9.5',teacherMaxScore:'10'});
  assert.match(message.comment,/Em làm đúng/);assert.equal(readEssayFeedbackMessage('Thông báo sinh hoạt tuần 1'),null);
  assert.doesNotMatch(message.comment,/Mở bài tự luận/);
  assert.equal(essayReviewValues({aiComment:report}).assessment,'A+','legacy AI proposals automatically fill the review choice');
  assert.equal(essayReviewValues({teacherAssessment:'',aiAssessment:'A+'}).assessment,'A+');
  assert.equal(essayReviewValues({teacherAssessment:'',aiAssessment:'A+'},{teacherAssessment:''}).assessment,'','explicitly cleared teacher draft stays clear');
  assert.equal(essayReviewValues({teacherScore:'',aiScore:9}).score,9);
  assert.equal(essayReviewValues({aiComment:'Điểm tự luận đề xuất: 0/10'}).score,'0');
  assert.equal(essayReviewValues({teacherScore:8,teacherMaxScore:10,aiScore:10}).score,8,'a new proposal never replaces a teacher approved grade');
});
