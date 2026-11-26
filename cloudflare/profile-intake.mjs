import { cleanIntakeChanges } from '../src/utils/profileIntakePolicy.js';
import { decideIntakeFields, intakeResolvedStatus } from '../src/utils/profileIntakeReview.js';
import { PROFILE_DOCUMENT_FIELDS, hasNewProfileFiles, replacedProfileFileIds } from '../src/utils/profileDocumentFiles.js';
import {getStudentSchoolCode, normalizeSchoolClassName} from '../src/utils/schoolClasses.js';
import { verifyWorkerIdentity } from './backend/bridge.mjs';
const fail=(ok,status,message)=>{if(!ok)throw Object.assign(new Error(message),{status});};
const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const rowView=row=>({id:row.id,schoolCode:row.school_code,schoolYear:row.school_year,grade:String(row.grade),accessCode:row.access_code,
  studentName:row.student_name,className:row.class_name,changes:JSON.parse(row.changes_json),status:row.status,
  createdAt:row.created_at,updatedAt:row.updated_at,payloadHash:row.payload_hash,storage:'cloudflare-d1',syncStatus:row.status==='synced'?'synced':'waiting',
  review:{version:row.review_version || 0,decisions:JSON.parse(row.decisions_json || '{}'),appliedFields:JSON.parse(row.applied_json || '[]'),updatedAt:row.reviewed_at || 0}});
const selectRows='SELECT p.*,r.version AS review_version,r.decisions_json,r.applied_json,r.updated_at AS reviewed_at FROM profile_intake p LEFT JOIN profile_intake_reviews r ON r.request_id=p.id';
const studentView=row=>{const view=rowView(row);view.changes=Object.fromEntries(Object.entries(view.changes).filter(([key])=>view.review.decisions[key]!=='reject' && !view.review.appliedFields.includes(key)));return view;};
const aggregateOverrides=rows=>{
  const records=new Map();
  for(const row of rows){
    const key=`${row.school_code}|${row.school_year}|${row.access_code}`;
    const item=records.get(key) || {schoolCode:row.school_code,schoolYear:row.school_year,grade:String(row.grade),accessCode:row.access_code,fields:{},updatedAt:0};
    const changes=JSON.parse(row.changes_json || '{}'),decisions=JSON.parse(row.decisions_json || '{}'),applied=JSON.parse(row.applied_json || '[]');
    for(const field of JSON.parse(row.overlay_fields || '[]'))if(decisions[field]==='approve' && applied.includes(field) && Object.hasOwn(changes,field))item.fields[field]=changes[field];
    item.updatedAt=Math.max(item.updatedAt,Number(row.overlay_created_at)||0);
    records.set(key,item);
  }
  return [...records.values()];
};
export async function handleProfileIntake(request,env,{fetchImpl=fetch,now=Date.now,authenticate=verifyWorkerIdentity}={}){
  const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  try{
    const url=new URL(request.url);
    fail(!url.search,404,'Không tìm thấy.');
    fail(request.method==='POST',405,'Chỉ nhận POST.');
    const origin=request.headers.get('origin');fail(!origin || origin===url.origin,403,'Yêu cầu không cùng địa chỉ web.');
    fail(/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || ''),415,'Chỉ nhận dữ liệu JSON.');
    const reader=request.body?.getReader();let size=0;const parts=[];
    if(reader){try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>32000){await reader.cancel();throw Object.assign(new Error('Yêu cầu quá lớn.'),{status:413});}parts.push(value);}}finally{reader.releaseLock();}}
    const bytes=new Uint8Array(size);let at=0;for(const part of parts){bytes.set(part,at);at+=part.length;}
    let payload;try{payload=JSON.parse(new TextDecoder().decode(bytes) || '{}');}catch{return reply(400,{error:'JSON không hợp lệ.'});}
    fail(payload && typeof payload==='object' && !Array.isArray(payload) && ['check','mine','submit','list','count','review','applied','apply','overrides','profile'].includes(payload.action),400,'Thao tác không hợp lệ.');
    const adminAction=['list','count','review','applied','apply','overrides'].includes(payload.action);
    const actor=await authenticate(payload,adminAction?'admin':'student',{env,fetchImpl,now});
    fail(env.PROFILE_INTAKE,503,'Nơi tiếp nhận hồ sơ chưa sẵn sàng. Nội dung đang nhập được giữ lại; hãy thử lại sau.');
    const db=env.PROFILE_INTAKE;
    if(['review','applied','apply'].includes(payload.action)){
      fail(typeof payload.id==='string' && /^intake-[\w-]+$/.test(payload.id),400,'Mã yêu cầu không hợp lệ.');
      const stored=await db.prepare(`${selectRows} WHERE p.id=?`).bind(payload.id).first();fail(stored,404,'Không tìm thấy yêu cầu.');
      fail(stored.payload_hash===payload.expectedHash,409,'Nội dung yêu cầu đã thay đổi. Tải lại để đối chiếu.');
      const row=rowView(stored),review=row.review;
      let next,keys;
      if(payload.action==='review'){
        fail(row.status==='pending' && payload.expectedVersion===review.version,409,'Yêu cầu vừa được người khác xử lý. Tải lại danh sách.');
        try{next=decideIntakeFields(row,payload.decision,payload.field);keys=next.fields;}catch(error){throw Object.assign(error,{status:409});}
      }else if(payload.action==='applied'){
        keys=payload.fields;
        fail(Array.isArray(keys) && keys.length>0 && keys.length<=50 && keys.every(key=>review.decisions[key]==='approve'),400,'Chỉ xác nhận những mục đã được quản trị viên đồng ý.');
        next={...review,appliedFields:[...new Set([...review.appliedFields,...keys])]};
      }else{
        fail(payload.expectedVersion===review.version,409,'Yêu cầu vừa được người khác xử lý. Tải lại danh sách.');
        keys=Object.keys(row.changes).filter(key=>review.decisions[key]==='approve' && !review.appliedFields.includes(key));
        fail(keys.length>0,409,'Không còn mục đã duyệt nào cần cập nhật. Tải lại danh sách.');
        next={...review,appliedFields:[...new Set([...review.appliedFields,...keys])]};
      }
      const stamp=now(),operation=crypto.randomUUID(),version=review.version+1,status=intakeResolvedStatus(row,next);
      const coreTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='core_state'").bind().first();
      const coreState=coreTable?await db.prepare('SELECT revision,status FROM core_state WHERE id=1').bind().first():null;
      fail(coreState?.status!=='frozen' || !['apply','applied'].includes(payload.action),423,'Đang đối chiếu hồ sơ để chuyển nguồn dữ liệu. Yêu cầu và quyết định duyệt được giữ lại; thử lưu sau ít phút.');
      let coreProfile;
      if(coreState?.status==='ready' && ['apply','applied'].includes(payload.action)){
        fail(payload.action==='apply',409,'Hồ sơ chính đã chuyển sang Cloudflare. Tải lại trang trước khi duyệt.');
        const candidates=await db.prepare("SELECT id,body FROM core_documents WHERE collection_name='students' AND school_year=? AND school_code=? AND access_code=? LIMIT 3").bind(row.schoolYear,row.schoolCode,row.accessCode).all();
        fail(candidates.results?.length===1,409,'Chưa xác định được duy nhất hồ sơ chính. Quyết định duyệt được giữ lại.');
        coreProfile=candidates.results[0];const body=JSON.parse(coreProfile.body);
        fail(body.status!=='dropped' && getStudentSchoolCode(body)===row.schoolCode,409,'Hồ sơ đã đổi trạng thái. Tải lại trước khi duyệt.');
        const config=JSON.parse((await db.prepare("SELECT body FROM core_documents WHERE collection_name='settings' AND id='global'").first())?.body || '{}');
        fail(!config.maintenance?.active && !config.inputYearLocks?.[row.schoolYear],423,'Hồ sơ đang bảo trì hoặc năm học đã khóa. Chưa lưu thay đổi.');
        const syncRevision=Number(body.syncRevision || 0)+1,jobId=`${coreProfile.id}--${operation}`,studentKey=body.studentKey || body.accessCode || `student-${coreProfile.id}`;
        const updatedBody={...body,...Object.fromEntries(keys.map(key=>[key,row.changes[key]])),studentKey,updatedAt:stamp,syncRevision,sheetSync:{status:body.historicalRecovery?'web_only':'pending',jobId,updatedAt:stamp}};
        const cleanupFields=PROFILE_DOCUMENT_FIELDS.flatMap(fieldKey=>{
          if(!keys.includes(fieldKey) || !hasNewProfileFiles(body[fieldKey],updatedBody[fieldKey]))return [];
          const fileIds=replacedProfileFileIds(body[fieldKey],updatedBody[fieldKey]);
          return fileIds.length?[{fieldKey,expectedValue:updatedBody[fieldKey],fileIds}]:[];
        });
        if(cleanupFields.length)updatedBody.sheetSync.cleanupJobId=jobId;
        coreProfile.next=JSON.stringify(updatedBody);
        coreProfile.syncJob=body.historicalRecovery?null:{id:jobId,body:JSON.stringify({studentId:coreProfile.id,studentKey,revision:syncRevision,status:'pending',createdAt:stamp,actor:'profile-review'})};
        coreProfile.cleanupJob=cleanupFields.length?{id:jobId,body:JSON.stringify({studentId:coreProfile.id,studentKey,studentName:updatedBody.fullName || '',schoolCode:updatedBody.schoolCode || '',className:updatedBody.className || '',grade:updatedBody.grade || '',educationLevel:updatedBody.educationLevel || '',fields:cleanupFields,fileIds:[...new Set(cleanupFields.flatMap(item=>item.fileIds))],status:'pending',createdAt:stamp,actor:'profile-review'})}:null;
        coreProfile.meta={schoolYear:updatedBody.schoolYear || '',schoolCode:getStudentSchoolCode(updatedBody),className:normalizeSchoolClassName(updatedBody.className || ''),studentId:coreProfile.id};
      }
      await db.prepare('INSERT OR IGNORE INTO profile_intake_reviews (request_id) VALUES (?)').bind(row.id).run();
      const statements=[
        db.prepare('UPDATE profile_intake_reviews SET version=?,decisions_json=?,applied_json=?,updated_at=?,last_operation=? WHERE request_id=? AND version=?')
          .bind(version,JSON.stringify(next.decisions),JSON.stringify(next.appliedFields),stamp,operation,row.id,review.version),
        db.prepare('UPDATE profile_intake SET status=?,updated_at=? WHERE id=? AND EXISTS (SELECT 1 FROM profile_intake_reviews WHERE request_id=? AND last_operation=?)').bind(status,stamp,row.id,row.id,operation),
        db.prepare('INSERT INTO profile_intake_review_events (id,request_id,version,action,fields_json,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM profile_intake_reviews WHERE request_id=? AND last_operation=?)')
          .bind(operation,row.id,version,payload.action==='review'?payload.decision:payload.action==='apply'?'cloudflare-applied':'applied',JSON.stringify(keys),stamp,row.id,operation)
      ];
      if(coreProfile){
        statements.unshift(db.prepare('INSERT INTO core_commits(id,expected_revision,valid,created_at,actor_id) VALUES (?,?,(SELECT CASE WHEN revision=? AND status=\'ready\' THEN 1 ELSE 0 END FROM core_state WHERE id=1),?,?)').bind(operation,coreState.revision,coreState.revision,stamp,'profile-review'));
        statements.push(db.prepare("UPDATE core_documents SET body=?,revision=? WHERE collection_name='students' AND id=? AND EXISTS (SELECT 1 FROM profile_intake_reviews WHERE request_id=? AND last_operation=?)").bind(coreProfile.next,coreState.revision+1,coreProfile.id,row.id,operation));
        if(coreProfile.syncJob)statements.push(db.prepare("INSERT OR REPLACE INTO core_documents(collection_name,id,school_year,school_code,class_name,student_id,access_code,body,revision) SELECT 'student_sync_jobs',?,?,?,?,?,'',?,? WHERE EXISTS (SELECT 1 FROM profile_intake_reviews WHERE request_id=? AND last_operation=?)").bind(coreProfile.syncJob.id,coreProfile.meta.schoolYear,coreProfile.meta.schoolCode,coreProfile.meta.className,coreProfile.meta.studentId,coreProfile.syncJob.body,coreState.revision+1,row.id,operation));
        if(coreProfile.cleanupJob)statements.push(db.prepare("INSERT OR REPLACE INTO core_documents(collection_name,id,school_year,school_code,class_name,student_id,access_code,body,revision) SELECT 'student_file_cleanup_jobs',?,?,?,?,?,'',?,? WHERE EXISTS (SELECT 1 FROM profile_intake_reviews WHERE request_id=? AND last_operation=?)").bind(coreProfile.cleanupJob.id,coreProfile.meta.schoolYear,coreProfile.meta.schoolCode,coreProfile.meta.className,coreProfile.meta.studentId,coreProfile.cleanupJob.body,coreState.revision+1,row.id,operation));
        statements.push(db.prepare('UPDATE core_state SET revision=revision+1 WHERE id=1 AND EXISTS (SELECT 1 FROM profile_intake_reviews WHERE request_id=? AND last_operation=?)').bind(row.id,operation));
      }
      const results=await db.batch(statements);
      fail(results[coreProfile?1:0]?.meta?.changes===1,409,'Yêu cầu vừa thay đổi. Quyết định hiện có được giữ nguyên; hãy tải lại.');
      return reply(200,{request:rowView(await db.prepare(`${selectRows} WHERE p.id=?`).bind(row.id).first())});
    }
    if(payload.action==='overrides'){
      const schoolYear=payload.schoolYear || '';
      fail(!schoolYear || /^20\d{2}-20\d{2}$/.test(schoolYear),400,'Năm học không hợp lệ.');
      const level=payload.level==='primary'?' AND grade BETWEEN 1 AND 5':payload.level==='thcs'?' AND grade BETWEEN 6 AND 9':'';
      const rows=schoolYear
        ? await db.prepare(`SELECT p.school_code,p.school_year,p.grade,p.access_code,p.changes_json,r.decisions_json,r.applied_json,e.fields_json AS overlay_fields,e.created_at AS overlay_created_at FROM profile_intake p JOIN profile_intake_reviews r ON r.request_id=p.id JOIN profile_intake_review_events e ON e.request_id=p.id WHERE p.school_year=? AND e.action='cloudflare-applied'${level} ORDER BY e.created_at ASC,e.rowid ASC LIMIT 5001`).bind(schoolYear).all()
        : await db.prepare(`SELECT p.school_code,p.school_year,p.grade,p.access_code,p.changes_json,r.decisions_json,r.applied_json,e.fields_json AS overlay_fields,e.created_at AS overlay_created_at FROM profile_intake p JOIN profile_intake_reviews r ON r.request_id=p.id JOIN profile_intake_review_events e ON e.request_id=p.id WHERE e.action='cloudflare-applied'${level} ORDER BY e.created_at ASC,e.rowid ASC LIMIT 5001`).all();
      fail((rows.results || []).length<=5000,409,'Có quá nhiều lượt cập nhật hồ sơ để tải đầy đủ trong một lần. Cần phân trang dữ liệu trước khi đối chiếu; danh sách chưa được xác nhận là đầy đủ.');
      return reply(200,{overrides:aggregateOverrides(rows.results || [])});
    }
    if(payload.action==='profile'){
      fail(actor.role==='student',403,'Chỉ học sinh mới xem được hồ sơ của mình.');
      const owner=await hash(JSON.stringify([actor.schoolCode,actor.schoolYear,actor.accessCode]));
      const rows=await db.prepare(`SELECT p.school_code,p.school_year,p.grade,p.access_code,p.changes_json,r.decisions_json,r.applied_json,e.fields_json AS overlay_fields,e.created_at AS overlay_created_at FROM profile_intake p JOIN profile_intake_reviews r ON r.request_id=p.id JOIN profile_intake_review_events e ON e.request_id=p.id WHERE p.owner_key=? AND e.action='cloudflare-applied' ORDER BY e.created_at ASC,e.rowid ASC LIMIT 501`).bind(owner).all();
      fail((rows.results || []).length<=500,409,'Chưa tải đủ lịch sử cập nhật hồ sơ. Vui lòng liên hệ nhà trường để đối chiếu.');
      const override=aggregateOverrides(rows.results || [])[0];
      return reply(200,{fields:override?.fields || {},updatedAt:override?.updatedAt || 0});
    }
    if(['list','count'].includes(payload.action)){
      fail(/^20\d{2}-20\d{2}$/.test(payload.schoolYear || ''),400,'Chọn năm học cần xem.');
      const level=payload.level==='primary'?' AND grade BETWEEN 1 AND 5':payload.level==='thcs'?' AND grade BETWEEN 6 AND 9':'';
      const cursor=payload.cursor || 0;fail(Number.isSafeInteger(cursor) && cursor>=0 && cursor<=100000,400,'Trang không hợp lệ.');
      const filter=`school_year=? AND status='pending'${level}`;
      if(payload.action==='count'){
        const counts=await db.prepare(`SELECT COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM json_each(p.changes_json) c WHERE json_extract(COALESCE(r.decisions_json,'{}'),'$.' || c.key) IS NULL) THEN 1 ELSE 0 END),0) AS pendingCount,
          COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM json_each(COALESCE(r.decisions_json,'{}')) d WHERE d.value='approve' AND NOT EXISTS (SELECT 1 FROM json_each(COALESCE(r.applied_json,'[]')) a WHERE a.value=d.key)) THEN 1 ELSE 0 END),0) AS waitingSyncCount
          FROM profile_intake p LEFT JOIN profile_intake_reviews r ON r.request_id=p.id WHERE p.${filter}`).bind(payload.schoolYear).first();
        return reply(200,counts);
      }
      const [items,count]=await Promise.all([db.prepare(`${selectRows} WHERE p.${filter} ORDER BY p.created_at DESC,p.id DESC LIMIT 100 OFFSET ?`).bind(payload.schoolYear,cursor).all(),
        db.prepare(`SELECT COUNT(*) AS count FROM profile_intake WHERE ${filter}`).bind(payload.schoolYear).first()]);
      return reply(200,{requests:(items.results || []).map(rowView),total:count.count,nextCursor:cursor+100<count.count?cursor+100:null});
    }
    const owner=await hash(JSON.stringify([actor.schoolCode,actor.schoolYear,actor.accessCode]));
    const pending=()=>db.prepare(`${selectRows} WHERE p.owner_key=? AND p.status='pending'`).bind(owner).first();
    if(payload.action!=='submit'){
      const row=await pending();return reply(200,{requests:row?[studentView(row)]:[]});
    }
    let changes;try{changes=cleanIntakeChanges(payload.changes);}catch(error){return reply(400,{error:error.message});}
    const payloadHash=await hash(JSON.stringify(changes)),stamp=now();
    // Unique partial index makes concurrent requests from two phones atomic.
    await db.prepare("INSERT OR IGNORE INTO profile_intake (id,owner_key,school_code,school_year,grade,access_code,student_name,class_name,changes_json,payload_hash,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'pending',?,?)")
      .bind(`intake-${crypto.randomUUID()}`,owner,actor.schoolCode,actor.schoolYear,Number(actor.className.match(/^\d+/)[0]),actor.accessCode,actor.studentName || '',actor.className,JSON.stringify(changes),payloadHash,stamp,stamp).run();
    const saved=await pending();fail(saved,503,'Chưa xác nhận được hồ sơ đã lưu. Giữ trang mở và thử gửi lại.');
    fail(saved.payload_hash===payloadHash,409,'Em đã có yêu cầu chờ xử lý trên Cloudflare. Vui lòng chờ quản trị viên kiểm tra trước khi gửi thay đổi khác.');
    return reply(200,{id:saved.id,status:'pending',storage:'cloudflare-d1',createdAt:saved.created_at});
  }catch(error){return reply(error.status || 503,{error:error.status?error.message:'Chưa kết nối được nơi tiếp nhận hồ sơ. Nội dung đang nhập vẫn được giữ; hãy thử lại.'});}
}
