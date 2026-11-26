import { ADMIN_SERVER_SESSION_STORAGE_KEY,STAFF_SERVER_SESSION_STORAGE_KEY } from '../config/sessionKeys.js';
export const CLOUD_CORE_ENABLED=import.meta.env?.VITE_CLOUD_CORE_ENABLED==='true';
export const CLOUD_CORE_COLLECTIONS=new Set(['students','settings','class_attendance','student_leave_requests','student_profile_requests',
  'student_code_registry','student_code_counters','student_sync_jobs','student_archives','student_file_cleanup_jobs','school_year_jobs']);
const sessionKeys = {
  adminSessionToken: ADMIN_SERVER_SESSION_STORAGE_KEY,
  staffSessionToken: STAFF_SERVER_SESSION_STORAGE_KEY,
  studentSessionToken: 'khl-student-server-session-v1',
};

export function getCoreSession() {
  return Object.fromEntries(Object.entries(sessionKeys).map(([name, key]) => [
    name, window.sessionStorage.getItem(key) || '',
  ]));
}

export async function requestCoreData(action, payload = {}, {
  signal, timeoutMs = 35000, session: providedSession, expectedSession = getCoreSession(),
} = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const timer = setTimeout(abort, timeoutMs);
  const requireCurrent = () => {
    if (signal?.aborted || Object.entries(sessionKeys).some(([name, key]) =>
      (window.sessionStorage.getItem(key) || '') !== expectedSession[name]
    )) {
      throw new DOMException('Phiên hoặc màn hình đã thay đổi.', 'AbortError');
    }
    if (controller.signal.aborted) {
      throw new DOMException('Máy chủ phản hồi quá thời gian chờ. Hãy tải lại để kiểm tra kết quả.', 'TimeoutError');
    }
  };
  try{
    requireCurrent();
    const response=await fetch('/.site/core-data',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({...payload,action,...(providedSession || expectedSession)}),signal:controller.signal});
    requireCurrent();
    let data;try{data=await response.json();}catch{throw new Error('Máy chủ Cloudflare chưa phản hồi đúng. Giữ nội dung để thử lại.');}
    requireCurrent();
    if(!response.ok)throw Object.assign(new Error(data?.error || 'Chưa lưu được dữ liệu trên Cloudflare.'),{status:response.status});
    if(!data || data.storage!=='cloudflare-d1' || !Number.isSafeInteger(data.revision))throw new Error('Chưa xác nhận được trạng thái dữ liệu Cloudflare.');
    const changedCollections=action==='commit'?[...new Set((payload.operations || []).map(item=>item.collection))]
      :action==='saveAttendance'?['class_attendance']
        :action==='submitLeaveRequest'?['student_leave_requests']
          :action==='reviewLeaveRequest'?['student_leave_requests','class_attendance']:null;
    if(changedCollections)window.dispatchEvent(new window.CustomEvent('cloud-core-updated',{detail:{collections:changedCollections}}));
    return data;
  } catch (error) {
    requireCurrent();
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
export async function loadCoreStudent(studentSessionToken,{signal}={}){
  const data=await requestCoreData('read',{collection:'students'}, {signal,session:{studentSessionToken}});
  if(data.records?.length!==1)throw new Error('Chưa xác định được duy nhất hồ sơ học sinh trên Cloudflare.');
  return data.records[0];
}
