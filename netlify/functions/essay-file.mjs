import { firebaseStore } from '../lib/firebaseStore.mjs';
import { verifyStaffSession } from '../lib/firebaseServer.mjs';
import { essayBridge } from '../lib/essayWork.mjs';
import { documentId, fail } from '../lib/dataPolicy.mjs';
import { teacherHasContentScope } from '../../src/utils/teacherAccess.js';
import { ESSAY_CHUNK_BYTES, ESSAY_FILE_LIMIT } from '../../src/utils/essayAnnotations.js';

// This read-only endpoint does not enqueue work or change grades. Drive verifies
// its own folder and filename scope, even when Firestore cannot serve a read.
export function createEssayFileHandler({ context = firebaseStore, verifyStaff = verifyStaffSession, bridge = essayBridge } = {}) {
  return async event => {
    const reply = (statusCode, data) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, body: JSON.stringify(data) });
    try {
      if (event.httpMethod !== 'POST') return reply(405, { error: 'Chỉ nhận POST.' });
      fail(!event.isBase64Encoded && Buffer.byteLength(event.body || '') <= 12000, 413, 'Yêu cầu quá lớn.');
      let payload; try { payload = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'JSON không hợp lệ.' }); }
      fail(payload && typeof payload === 'object' && !Array.isArray(payload) && payload.action === 'file', 400, 'Thao tác không hợp lệ.');
      documentId(payload.id);
      fail(typeof payload.fileId === 'string' && /^[\w-]{1,200}$/.test(payload.fileId) && Number.isSafeInteger(payload.submittedAt) && payload.submittedAt >= 0, 400, 'Tệp bài nộp không hợp lệ.');
      const offset = payload.offset ?? 0;
      fail(Number.isSafeInteger(offset) && offset >= 0 && offset < ESSAY_FILE_LIMIT && offset % ESSAY_CHUNK_BYTES === 0, 400, 'Vị trí đọc tệp không hợp lệ.');
      let actor;
      if (payload.adminSessionToken || payload.staffSessionToken) {
        try { actor = await verifyStaff(payload); } catch (error) {
          if (error?.status && error.status >= 429) throw error;
          return reply(401, { error: 'Phiên xem bài đã hết hạn. Đăng nhập lại rồi mở lại bài; bản nháp vẫn được giữ.' });
        }
      } else if (payload.studentSessionToken) {
        actor = { ...(await bridge('getEssayStudentIdentity', { studentSessionToken: payload.studentSessionToken })).student, role: 'student' };
      } else return reply(401, { error: 'Cần đăng nhập để xem bài.' });
      fail(['admin', 'teacher', 'student'].includes(actor?.role), 403, 'Không có quyền xem bài tự luận.');
      const { store, appId } = context();
      let row, readOnlyPreview = false;
      try { row = (await store.doc(`artifacts/${appId}/public/data/handwritten_submissions/${payload.id}`).get()).data(); }
      catch (error) {
        // Never bypass missing records, permission errors or network failures.
        // Only a confirmed Firestore resource-limit error permits this staff read.
        if (![8, 'resource-exhausted', 'RESOURCE_EXHAUSTED'].includes(error.code)) throw error;
        fail(['admin', 'teacher'].includes(actor.role), 503, 'Hệ thống dữ liệu đã chạm hạn mức. Chưa đối chiếu được quyền xem bài học sinh; vui lòng thử lại sau.');
        const scope = payload.scope;
        fail(scope && typeof scope === 'object' && !Array.isArray(scope)
          && typeof scope.schoolCode === 'string' && /^[A-Z][A-Z0-9_-]{1,15}$/.test(scope.schoolCode)
          && typeof scope.schoolYear === 'string' && /^\d{4}-\d{4}$/.test(scope.schoolYear)
          && typeof scope.grade === 'string' && /^(?:[1-9]|1[0-2])$/.test(scope.grade)
          && typeof scope.subject === 'string' && scope.subject.length > 0 && scope.subject.length <= 120 && !/[\r\n]/.test(scope.subject) && !scope.subject.includes('[') && !scope.subject.includes(']'), 400, 'Thiếu phạm vi lớp/môn để kiểm tra tệp dự phòng. Hãy cập nhật trang và mở lại bài.');
        fail(actor.role === 'admin' || teacherHasContentScope(actor, scope), 403, 'Không được phân công bài tự luận này.');
        row = { ...scope, fileId: payload.fileId, submittedAt: payload.submittedAt };
        readOnlyPreview = true;
      }
      fail(row?.fileId, 404, 'Không tìm thấy tệp bài nộp.');
      if (actor.role === 'student') fail(actor.accessCode && row.studentAccessCode === actor.accessCode && row.schoolCode === actor.schoolCode && row.schoolYear === actor.schoolYear, 403, 'Chỉ được xem bài của chính mình.');
      else fail(actor.role === 'admin' || teacherHasContentScope(actor, row), 403, 'Không được phân công bài tự luận này.');
      fail(row.fileId === payload.fileId && (Number(row.submittedAt) || 0) === payload.submittedAt, 409, 'Tệp bài nộp vừa thay đổi. Hãy mở lại bài.');
      const result = await bridge('getEssaySubmissionFile', { fileId: row.fileId, schoolCode: row.schoolCode, schoolYear: row.schoolYear, grade: row.grade, subject: row.subject, offset });
      return reply(200, { ...result, readOnlyPreview });
    } catch (error) {
      const quota = [8, 'resource-exhausted', 'RESOURCE_EXHAUSTED'].includes(error.code);
      return reply(error.status || 503, { error: quota ? 'Hệ thống dữ liệu đã chạm hạn mức. Chưa tải được bài; bài nộp và bản nháp vẫn được giữ.' : error.status ? error.message : 'Chưa tải được tệp bài làm. Bài nộp và bản nháp vẫn được giữ.' });
    }
  };
}
export const handler = createEssayFileHandler();
