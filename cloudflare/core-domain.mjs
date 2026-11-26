import { createLeaveRequestService, attendanceWithApprovedLeave, leaveRequestId, LEAVE_REQUEST_COLLECTION } from '../src/utils/studentLeaveRequests.js';
import { attendanceDocumentId } from '../src/utils/classNormalization.js';
import { getStudentSchoolCode, normalizeSchoolClassName } from '../src/utils/schoolClasses.js';
import { sameData } from '../src/utils/dataEquality.js';
import { activeStudent, fail, writable } from '../netlify/lib/dataPolicy.mjs';

export const CORE_ROOT = 'artifacts/kho-hoc-lieu-chinh/public/data';
export const CORE_COLLECTIONS = ['students', 'settings', 'class_attendance', 'student_leave_requests', 'student_profile_requests',
  'student_code_registry','student_code_counters','student_sync_jobs','student_archives','student_file_cleanup_jobs','school_year_jobs'];

export function createCoreDomain({ store, now = Date.now }) {
  const ref = (name, id) => store.doc(`${CORE_ROOT}/${name}/${id}`);
  const collection = name => store.collection(`${CORE_ROOT}/${name}`);
  const scopeQuery = (name, scope) => ['schoolYear', 'schoolCode', 'className'].reduce((query, key) => query.where(key, '==', scope[key]), collection(name));
  const leaves = createLeaveRequestService({ store, root: CORE_ROOT, now, resolveAttendanceDocument: async scope => {
    const rows = await scopeQuery('class_attendance', scope).where('date', '==', scope.date).limit(3).get();
    return attendanceDocumentId(rows.docs.map(row => ({ ...row.data(), id: row.id })), scope);
  } });
  async function resolveStudent(identity) {
    const result = await collection('students').where('accessCode', '==', identity.accessCode).where('schoolYear', '==', identity.schoolYear).where('schoolCode', '==', identity.schoolCode).limit(3).get();
    fail(result.size === 1, 409, 'Chưa xác định được duy nhất hồ sơ học sinh theo trường, năm và mã.');
    const student = { ...result.docs[0].data(), id: result.docs[0].id };
    fail(student.status !== 'dropped' && normalizeSchoolClassName(student.className) === normalizeSchoolClassName(identity.className), 403, 'Hồ sơ đã đổi lớp hoặc trạng thái. Hãy đăng nhập lại.');
    return { ...identity, studentId: student.id, grade: String(student.className).match(/^\d+/)?.[0] || '' };
  }
  async function classOps(actor) {
    const student = (await ref('students', actor.studentId).get()).data();
    const settings = (await ref('settings', 'global').get()).data() || {};
    activeStudent(actor, {...student,schoolCode:getStudentSchoolCode(student)}, settings);
    fail(student.isClassLeader === true, 403, 'Chỉ lớp trưởng được dùng điểm danh lớp.');
    const scope = { schoolYear: student.schoolYear, schoolCode: getStudentSchoolCode(student), className: student.className };
    const [roster, attendance] = await Promise.all([scopeQuery('students', scope).limit(151).get(), scopeQuery('class_attendance', scope).limit(401).get()]);
    fail(roster.size < 151 && attendance.size < 401, 413, 'Danh sách lớp vượt giới hạn tải an toàn.');
    const fields = ['fullName', 'className', 'schoolYear', 'schoolCode', 'grade', 'status'];
    return { students: roster.docs.map(row => ({ id: row.id, ...Object.fromEntries(fields.map(key => [key, row.data()[key] || ''])) })),
      attendance: attendance.docs.map(row => ({ ...row.data(), id: row.id })) };
  }
  async function saveAttendance(actor, payload) {
    const { documentId: id, student, status, expectedEntry, schoolYear, schoolCode, className, date, overrideApprovedLeave = false } = payload;
    fail(student?.id && typeof id === 'string' && ['','CP','KP'].includes(status) && /^\d{4}-\d{2}-\d{2}$/.test(date || ''), 400, 'Thiếu học sinh, ngày hoặc trạng thái điểm danh hợp lệ.');
    const parsed = new Date(`${date}T00:00:00Z`);
    fail(Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === date, 400, 'Ngày điểm danh không tồn tại.');
    fail(!overrideApprovedLeave || actor.role === 'admin', 403, 'Chỉ admin được điều chỉnh điểm danh khác đơn nghỉ đã duyệt.');
    return store.runTransaction(async tx => {
      const settings = (await tx.get(ref('settings', 'global'))).data() || {}; writable(settings, schoolYear);
      const profile = (await tx.get(ref('students', student.id))).data();
      fail(profile && profile.schoolYear === schoolYear && getStudentSchoolCode(profile) === schoolCode && normalizeSchoolClassName(profile.className) === normalizeSchoolClassName(className), 403, 'Học sinh không thuộc lớp điểm danh.');
      if (actor.role === 'student') {
        const leader = (await tx.get(ref('students', actor.studentId))).data(); activeStudent(actor, {...leader,schoolCode:getStudentSchoolCode(leader)}, settings);
        fail(leader.isClassLeader === true && normalizeSchoolClassName(leader.className) === normalizeSchoolClassName(className) && actor.schoolCode === schoolCode && actor.schoolYear === schoolYear, 403, 'Không có quyền điểm danh lớp này.');
      } else fail(actor.role === 'admin', 403, 'Không có quyền điểm danh.');
      const target = ref('class_attendance', id), previous = (await tx.get(target)).data() || {};
      fail(Object.keys(previous).length || id === attendanceDocumentId([], { schoolYear, schoolCode, className, date }), 400, 'Mã bảng điểm danh không khớp lớp/ngày/cơ sở.');
      const leaveId = leaveRequestId({ studentId: student.id, schoolYear, schoolCode, date });
      const leave = (await tx.get(ref(LEAVE_REQUEST_COLLECTION, leaveId))).data();
      fail(['schoolYear','schoolCode','className','date'].every(key => !previous[key] || (key === 'className' ? normalizeSchoolClassName(previous[key]) === normalizeSchoolClassName(className) : previous[key] === payload[key])), 409, 'Bảng điểm danh đã đổi phạm vi.');
      fail(sameData(previous.records?.[student.id], expectedEntry), 409, 'Trạng thái học sinh vừa được người khác sửa. Hãy tải lại trước khi chọn.');
      const timestamp = now();
      const entry = leave?.status === 'approved' && leave.studentId === student.id && leave.schoolYear === schoolYear && leave.schoolCode === schoolCode && normalizeSchoolClassName(leave.className) === normalizeSchoolClassName(className) && leave.date === date
        ? attendanceWithApprovedLeave({ ...leave, id: leaveId }, previous.records?.[student.id], status, timestamp, { overrideApprovedLeave, authorId: actor.uid })
        : { studentId: student.id, studentName: profile.fullName || '', status, updatedAt: timestamp };
      tx.set(target, { ...previous, schoolYear, schoolCode, className, date, grade: String(className).match(/^\d+/)?.[0] || '',
        records: { ...previous.records, [student.id]: entry }, updatedAt: timestamp, updatedBy: actor.uid });
      return entry;
    });
  }
  async function read(actor, { collection: name, schoolYear = '', after = '', filters = [], id }) {
    fail(CORE_COLLECTIONS.includes(name), 400, 'Danh mục đọc không hợp lệ.');
    fail(!schoolYear || /^20\d{2}-20\d{2}$/.test(schoolYear), 400, 'Năm học không hợp lệ.');
    let source = collection(name);
    if (actor.role === 'admin') { if (schoolYear) source = source.where('schoolYear','==',schoolYear); }
    else if(actor.role==='teacher'){
      fail(['students','class_attendance','settings'].includes(name),403,'Không có quyền đọc danh sách này.');
      if(name==='settings')fail(id==='global',403,'Không có quyền đọc cấu hình này.');
      else {fail(actor.grades?.length,403,'Chưa có khối lớp được phân công.');source=source.where('schoolCode','==',actor.schoolCode).where('grade','in',actor.grades.map(String));if(schoolYear)source=source.where('schoolYear','==',schoolYear);}
    }else {
      if(actor.role==='student' && name==='settings' && id==='global'){
        const settings=(await ref('settings','global').get()).data() || {};
        const keys=['schoolYear','inputYearLocks','schoolClassesByYear','maintenance','isStudentCodeEnabled'];
        return {records:[{id:'global',...Object.fromEntries(keys.filter(key=>Object.hasOwn(settings,key)).map(key=>[key,settings[key]]))}],nextCursor:null};
      }
      fail(actor.role === 'student' && ['students',LEAVE_REQUEST_COLLECTION,'student_profile_requests'].includes(name), 403, 'Không có quyền đọc danh sách này.');
      source = source.where('schoolYear','==',actor.schoolYear).where('schoolCode','==',actor.schoolCode);
      source = source.where(name === 'students' ? 'accessCode' : 'studentId','==',name === 'students' ? actor.accessCode : actor.studentId);
    }
    fail(Array.isArray(filters) && filters.length <= 12,400,'Điều kiện đọc dữ liệu không hợp lệ.');
    for(const item of filters){fail(item && typeof item.field==='string',400,'Điều kiện đọc không hợp lệ.');source=source.where(item.field,item.op,item.value);}
    if(id)source=source.where('__name__','==',id);
    const result = await source.startAfter(after).limit(301).get();
    const docs = result.docs.slice(0,300);
    return { records: docs.map(row => ({ ...row.data(), id: row.id })), nextCursor: result.size > 300 ? docs.at(-1).id : null };
  }
  async function commit(actor,{expectedRevision,operations}){
    fail(actor.role==='admin',403,'Chỉ quản trị viên được sửa hồ sơ.');
    fail(Number.isSafeInteger(expectedRevision) && expectedRevision>=0 && Array.isArray(operations) && operations.length>0 && operations.length<=350,400,'Giao dịch không hợp lệ.');
    return store.runTransaction(async tx=>{
      fail(tx.revision===expectedRevision,409,'Dữ liệu vừa thay đổi. Tải lại trước khi lưu.');
      const settings=(await tx.get(ref('settings','global'))).data() || {};
      fail(!settings.maintenance?.active,423,'Hệ thống đang bảo trì. Chưa lưu hồ sơ.');
      const checked=[];
      for(const operation of operations){
        fail(operation && CORE_COLLECTIONS.includes(operation.collection) && ['set','delete'].includes(operation.type),400,'Thao tác ghi không được phép.');
        const target=ref(operation.collection,operation.id),before=(await tx.get(target)).data();
        if(before?.schoolYear)writable(settings,before.schoolYear);
        if(operation.value?.schoolYear)writable(settings,operation.value.schoolYear);
        fail(operation.collection!=='settings' || operation.id==='global' && operation.type==='set',403,'Không chuyển cấu hình phân công ngoài phạm vi hồ sơ.');
        fail(!operation.value || Object.entries(operation.value).every(([key,value])=>!/^adminPass$|password|token|secret|private.key/i.test(key) || value?.__cloudTransform==='delete'),400,'Không lưu thông tin xác thực trong dữ liệu hồ sơ.');
        checked.push({operation,target});
      }
      for(const {operation,target} of checked){
        if(operation.type==='delete')tx.delete(target);
        else tx.set(target,operation.value,operation.options);
      }
      return {saved:true};
    });
  }
  return { resolveStudent, classOps, saveAttendance, read, commit,
    submitLeaveRequest: (actor,payload) => leaves.submit(actor,payload), reviewLeaveRequest: (actor,payload) => leaves.review(actor,payload) };
}
