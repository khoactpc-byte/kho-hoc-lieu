import { createDocumentStore } from './document-store.mjs';
import { CORE_COLLECTIONS, CORE_ROOT, createCoreDomain } from './core-domain.mjs';
import { verifyWorkerIdentity } from './backend/bridge.mjs';

const fail = (ok,status,message) => { if (!ok) throw Object.assign(new Error(message),{status}); };
const json = (status,body) => new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function verifyCoreIdentity(payload,{env,fetchImpl=fetch,now=Date.now}={}) {
  const kind = payload.adminSessionToken || payload.staffSessionToken ? 'staff' : 'student';
  const identity=await verifyWorkerIdentity(payload,kind,{env,fetchImpl,now});
  const token=kind==='student'?payload.studentSessionToken:payload.adminSessionToken || payload.staffSessionToken;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  const uid=`cloud-${kind}-${[...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('').slice(0,24)}`;
  return {...identity,uid};
}

export async function handleCoreData(request,env,{fetchImpl=fetch,authenticate=verifyCoreIdentity,now=Date.now}={}) {
  try {
    const url=new URL(request.url);
    fail(request.method==='POST',405,'Chỉ nhận POST.');
    fail(!url.search,404,'Không tìm thấy.');
    fail(!request.headers.get('origin') || request.headers.get('origin')===url.origin,403,'Yêu cầu không cùng địa chỉ web.');
    fail(/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || ''),415,'Chỉ nhận dữ liệu JSON.');
    const reader=request.body?.getReader(),parts=[];let size=0;
    if(reader)try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>800000){await reader.cancel();fail(false,413,'Yêu cầu quá lớn.');}parts.push(value);}}finally{reader.releaseLock();}
    const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
    let payload;try{payload=JSON.parse(new TextDecoder().decode(bytes) || '{}');}catch{return json(400,{error:'JSON không hợp lệ.'});}
    fail(payload && typeof payload==='object' && !Array.isArray(payload),400,'Yêu cầu không hợp lệ.');
    fail(['read','commit','classOps','saveAttendance','submitLeaveRequest','reviewLeaveRequest','status'].includes(payload.action),400,'Thao tác không hợp lệ.');
    fail(env.PROFILE_INTAKE,503,'Chưa cấu hình cơ sở dữ liệu Cloudflare.');
    const state=await env.PROFILE_INTAKE.prepare('SELECT revision,status FROM core_state WHERE id=1').first();
    fail(['ready','frozen'].includes(state?.status),423,'Dữ liệu Cloudflare đang được chuyển và đối chiếu. Chưa đổi nguồn ghi.');
    fail(state.status==='ready' || ['status','read','classOps'].includes(payload.action),423,'Đang đối chiếu lần cuối để chuyển dữ liệu. Nội dung được giữ lại; vui lòng thử lưu sau ít phút.');
    if(payload.action==='status')return json(200,{storage:'cloudflare-d1',revision:state.revision});
    const hasSession=payload.adminSessionToken || payload.staffSessionToken || payload.studentSessionToken;
    if(!hasSession && payload.action==='read' && payload.collection==='settings' && payload.id==='global'){
      const stored=await env.PROFILE_INTAKE.prepare("SELECT body FROM core_documents WHERE collection_name='settings' AND id='global'").first();
      const config=JSON.parse(stored?.body || '{}');
      const publicKeys=['schoolYear','isStudentCodeEnabled','isAdminPassEnabled','isTeacherPassEnabled','extraSchoolYears','schoolClassesByYear'];
      return json(200,{records:[{id:'global',...Object.fromEntries(publicKeys.filter(key=>Object.hasOwn(config,key)).map(key=>[key,config[key]]))}],nextCursor:null,storage:'cloudflare-d1',revision:state.revision});
    }
    const identity=await authenticate(payload,{env,fetchImpl,now});
    const store=createDocumentStore(env.PROFILE_INTAKE,{root:CORE_ROOT,collections:CORE_COLLECTIONS,actorId:identity.uid,now});
    const domain=createCoreDomain({store,now});
    const actor=identity.role==='student'?await domain.resolveStudent(identity):identity;
    const result=await domain[payload.action](actor,payload);
    const after=await env.PROFILE_INTAKE.prepare('SELECT revision FROM core_state WHERE id=1').first();
    if(payload.action==='read')fail(after.revision===state.revision,409,'Dữ liệu đang thay đổi. Hãy tải lại danh sách.');
    return json(200,{...result,revision:after.revision,storage:'cloudflare-d1'});
  }catch(error){
    return json(error.status || 503,{error:error.status?error.message:'Chưa xác nhận được kết quả trên Cloudflare. Giữ nội dung và tải lại trạng thái trước khi thử lại.'});
  }
}
