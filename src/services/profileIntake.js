import { ADMIN_SERVER_SESSION_STORAGE_KEY, STAFF_SERVER_SESSION_STORAGE_KEY } from '../config/sessionKeys.js';
import { getStudentSchoolCode } from '../utils/schoolClasses';
export const PROFILE_INTAKE_ENABLED=import.meta.env?.VITE_PROFILE_INTAKE_ENABLED==='true';
export async function requestProfileIntake(action,payload={}, {signal,fetchImpl=fetch,storage=window.sessionStorage}={}){
  const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  const sessionKeys={adminSessionToken:ADMIN_SERVER_SESSION_STORAGE_KEY,staffSessionToken:STAFF_SERVER_SESSION_STORAGE_KEY,studentSessionToken:'khl-student-server-session-v1'};
  const session=Object.fromEntries(Object.entries(sessionKeys).map(([name,key])=>[name,storage.getItem(key) || '']));
  const sessionChanged=()=>Object.entries(sessionKeys).some(([name,key])=>(storage.getItem(key) || '')!==session[name]);
  const requireCurrent=()=>{
    if(signal?.aborted || sessionChanged())throw new DOMException('Phiên hoặc màn hình đã thay đổi.','AbortError');
    if(controller.signal.aborted)throw new DOMException('Yêu cầu đã hết thời gian chờ.','AbortError');
  };
  const timer=setTimeout(abort,35000);
  try{
    requireCurrent();
    const response=await fetchImpl('/.site/profile-intake',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},signal:controller.signal,
      body:JSON.stringify({...payload,action,...session})});
    requireCurrent();
    let result;try{result=await response.json();}catch{throw new Error('Máy chủ tiếp nhận chưa phản hồi đúng. Giữ trang mở để thử lại.');}
    requireCurrent();
    if(!result || typeof result!=='object' || Array.isArray(result))throw new Error('Máy chủ tiếp nhận chưa phản hồi đúng. Giữ trang mở để thử lại.');
    if(!response.ok)throw Object.assign(new Error(result.error || 'Chưa tiếp nhận được hồ sơ. Nội dung đang nhập vẫn được giữ.'),{status:response.status});
    const record=value=>Boolean(value && typeof value==='object' && !Array.isArray(value));
    const valid=action==='submit'?typeof result.id==='string' && result.id.startsWith('intake-') && result.status==='pending'
      :['review','applied','apply'].includes(action)?record(result.request) && result.request.id===payload.id && record(result.request.review)
      :['check','mine','list'].includes(action)?Array.isArray(result.requests)
      :action==='overrides'?Array.isArray(result.overrides)
      :action==='profile'?record(result.fields):true;
    if(!valid)throw new Error('Máy chủ chưa trả đủ dữ liệu hồ sơ. Giữ nội dung đang làm và tải lại để đối chiếu.');
    if(['submit','review','applied','apply'].includes(action) && typeof window!=='undefined')window.dispatchEvent(new window.Event('profile-intake-updated'));
    return result;
  }catch(error){
    if(signal?.aborted || sessionChanged())throw new DOMException('Phiên hoặc màn hình đã thay đổi.','AbortError');
    if(error.name==='AbortError' || error instanceof TypeError)throw new Error('Kết nối bị gián đoạn. Nội dung vẫn được giữ; bấm gửi lại để kiểm tra cùng yêu cầu.',{cause:error});
    throw error;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
export async function loadStudentProfileOverrides({role,schoolYear='',signal}={}){
  if(role==='student'){
    const result=await requestProfileIntake('profile',{}, {signal});
    return result.fields && Object.keys(result.fields).length ? [{fields:result.fields}] : [];
  }
  if(role==='admin'){
    const result=await requestProfileIntake('overrides',{schoolYear},{signal});
    return result.overrides || [];
  }
  return [];
}
export function overlayStudentProfileOverrides(students=[],overrides=[]){
  if(!overrides.length)return students;
  const key=(schoolCode,year,accessCode)=>`${String(schoolCode||'').toUpperCase()}|${String(year||'')}|${String(accessCode||'').toUpperCase()}`;
  const index=new Map(overrides.filter(item=>item.accessCode).map(item=>[key(item.schoolCode, item.schoolYear, item.accessCode),item.fields || {}]));
  return students.map(student=>{
    const fields=index.get(key(getStudentSchoolCode(student),student.schoolYear,student.accessCode));
    return fields?{...student,...fields,id:student.id,accessCode:student.accessCode,schoolCode:student.schoolCode,schoolYear:student.schoolYear}:student;
  });
}
export function observeOwnProfileIntake(onChange,onError){
  const controller=new AbortController();let active=true,busy=false,again=false;
  const refresh=async()=>{
    if(busy){again=true;return;}busy=true;
    try{const result=await requestProfileIntake('mine',{}, {signal:controller.signal});if(active)onChange(result.requests || []);}
    catch(error){if(active && error.name!=='AbortError')onError(error);}
    finally{busy=false;if(active && again){again=false;void refresh();}}
  };
  const visible=()=>{if(document.visibilityState==='visible')void refresh();};
  window.addEventListener('profile-intake-updated',refresh);document.addEventListener('visibilitychange',visible);void refresh();
  return ()=>{active=false;controller.abort();window.removeEventListener('profile-intake-updated',refresh);document.removeEventListener('visibilitychange',visible);};
}
