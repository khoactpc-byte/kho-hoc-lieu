import { verifyStaffSession, verifyStudentSession } from '../lib/firebaseServer.mjs';
import { normalizeSchoolCode, DEFAULT_SCHOOL_CODE } from '../../src/utils/schoolClasses.js';

// Identity bridge only: never opens Firestore or writes profile data.
export function createProfileIntakeIdentityHandler({ verifyStaff=verifyStaffSession, verifyStudent=verifyStudentSession, now=Date.now }={}) {
  return async event=>{
    const reply=(statusCode,body)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(body)});
    if(event.httpMethod!=='POST')return reply(405,{error:'Chỉ nhận POST.'});
    if(event.isBase64Encoded || Buffer.byteLength(event.body || '')>12000)return reply(413,{error:'Yêu cầu quá lớn.'});
    let payload;try{payload=JSON.parse(event.body || '{}');}catch{return reply(400,{error:'JSON không hợp lệ.'});}
    if(!payload || !['student','admin','staff'].includes(payload.kind))return reply(400,{error:'Phạm vi xác thực không hợp lệ.'});
    try{
      if(['admin','staff'].includes(payload.kind)){
        if(!payload.adminSessionToken && !payload.staffSessionToken)return reply(401,{error:'Cần đăng nhập quản trị viên.'});
        const actor=await verifyStaff(payload);
        if(!['admin','teacher','thd'].includes(actor?.role) || payload.kind==='admin' && actor.role!=='admin')return reply(403,{error:'Không có quyền truy cập phạm vi này.'});
        if(!(actor.expiresAt>now()))throw new Error('expired');
        if(actor.role==='teacher' && (!['NAN','TQK'].includes(actor.schoolCode) || !Array.isArray(actor.grades) || !Array.isArray(actor.subjects)))return reply(403,{error:'Chưa có phân công giáo viên hợp lệ.'});
        return reply(200,{identity:{role:actor.role,expiresAt:actor.expiresAt,...(actor.role==='teacher'?{teacherId:actor.teacherId,schoolCode:actor.schoolCode,grades:actor.grades.map(String),subjects:actor.subjects}: {})}});
      }
      if(!payload.studentSessionToken)return reply(401,{error:'Cần đăng nhập học sinh.'});
      const actor=await verifyStudent(payload), schoolCode=normalizeSchoolCode(actor.schoolCode) || (!actor.schoolCode ? DEFAULT_SCHOOL_CODE : '');
      if(!/^HS\d{3,15}$/.test(actor.accessCode || '') || !/^20\d{2}-20\d{2}$/.test(actor.schoolYear || '') || !['NAN','TQK'].includes(schoolCode)
        || !/^[1-9]/.test(actor.className || '') || !(actor.expiresAt>now()))throw new Error('invalid student');
      return reply(200,{identity:{role:'student',accessCode:actor.accessCode,schoolCode,schoolYear:actor.schoolYear,
        className:actor.className,studentName:actor.fullName || '',expiresAt:actor.expiresAt}});
    }catch{return reply(401,{error:'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để gửi hồ sơ; nội dung đang nhập vẫn được giữ.'});}
  };
}
export const handler=createProfileIntakeIdentityHandler();
