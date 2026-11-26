import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createDocumentStore } from '../cloudflare/document-store.mjs';
import { createCoreDomain,CORE_COLLECTIONS,CORE_ROOT } from '../cloudflare/core-domain.mjs';
import { handleCoreData } from '../cloudflare/core-api.mjs';
import { leaveRequestId } from '../src/utils/studentLeaveRequests.js';
import { attendanceDocumentId } from '../src/utils/classNormalization.js';
import {handleProfileIntake} from '../cloudflare/profile-intake.mjs';

const pupil={id:'pupil.with.dot',accessCode:'HS26601',fullName:'Fixture A',schoolYear:'2026-2027',schoolCode:'NAN',className:'6A',status:'active'};
const admin={role:'admin',uid:'admin-fixture',expiresAt:Date.now()+60000};
const student={role:'student',uid:'student-fixture',accessCode:pupil.accessCode,schoolYear:pupil.schoolYear,schoolCode:pupil.schoolCode,className:pupil.className,expiresAt:Date.now()+60000};
function setup(){
  const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync(new URL('../cloudflare/core-data.sql',import.meta.url),'utf8'));
  let queue=Promise.resolve(),failNext=false;
  const db={prepare(sql){
    const statement=bindings=>({first:async()=>sqlite.prepare(sql).get(...bindings) || null,all:async()=>({results:sqlite.prepare(sql).all(...bindings)}),run:async()=>({meta:sqlite.prepare(sql).run(...bindings)})});
    return {...statement([]),bind:(...bindings)=>statement(bindings)};
  },batch(statements){const work=queue.then(async()=>{sqlite.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());if(failNext){failNext=false;throw new Error('fixture commit failure');}sqlite.exec('COMMIT');return results;}catch(error){sqlite.exec('ROLLBACK');throw error;}});queue=work.catch(()=>{});return work;}};
  const seed=(name,id,body)=>sqlite.prepare('INSERT INTO core_documents(collection_name,id,school_year,school_code,class_name,student_id,access_code,body) VALUES (?,?,?,?,?,?,?,?)').run(name,id,body.schoolYear || '',body.schoolCode || '',body.className || '',body.studentId || '',body.accessCode || '',JSON.stringify(body));
  seed('students',pupil.id,pupil);seed('settings','global',{schoolYear:pupil.schoolYear});sqlite.exec("UPDATE core_state SET status='ready'");
  const store=createDocumentStore(db,{root:CORE_ROOT,collections:CORE_COLLECTIONS,actorId:admin.uid});
  const domain=createCoreDomain({store,now:()=>1000});
  const get=(name,id)=>{const row=sqlite.prepare('SELECT body FROM core_documents WHERE collection_name=? AND id=?').get(name,id);return row?JSON.parse(row.body):undefined;};
  const call=async(payload,actor=admin)=>{
    const response=await handleCoreData(new Request('https://site.test/.site/core-data',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://site.test'},body:JSON.stringify(payload)}),{PROFILE_INTAKE:db},{authenticate:async()=>actor,now:()=>1000});
    return {status:response.status,body:await response.json()};
  };
  return {sqlite,db,seed,store,domain,get,call,failCommit:()=>{failNext=true;}};
}
test('admin commits require the exact revision and honor year locks, while other roles cannot mutate profiles',async()=>{
 const f=setup();try{
   const payload={action:'commit',expectedRevision:0,operations:[{collection:'students',id:pupil.id,type:'set',value:{phone:'updated'},options:{merge:true}}]};
   assert.equal((await f.call(payload,student)).status,403);
   assert.equal((await f.call(payload)).status,200);assert.equal(f.get('students',pupil.id).phone,'updated');assert.equal(f.get('students',pupil.id).fullName,pupil.fullName);
   assert.equal((await f.call(payload)).status,409);
   f.sqlite.prepare("UPDATE core_documents SET body=? WHERE collection_name='settings'").run(JSON.stringify({schoolYear:pupil.schoolYear,inputYearLocks:{[pupil.schoolYear]:true}}));
   assert.equal((await f.call({...payload,expectedRevision:1})).status,423);
 }finally{f.sqlite.close();}
});
test('approved profile changes and the durable review are committed together to the authoritative D1 profile',async()=>{
 const f=setup();try{
   f.sqlite.exec(readFileSync(new URL('../cloudflare/profile-intake.sql',import.meta.url),'utf8'));
   const call=async(payload,identity=student)=>{const response=await handleProfileIntake(new Request('https://fixture.test/.site/profile-intake',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),{PROFILE_INTAKE:f.db},{authenticate:async()=>identity});return {status:response.status,body:await response.json()};};
   await call({action:'submit',changes:{phone:'approved fixture'}});
   let row=(await call({action:'list',schoolYear:pupil.schoolYear},admin)).body.requests[0];
   row=(await call({action:'review',id:row.id,expectedHash:row.payloadHash,expectedVersion:0,decision:'approve'},admin)).body.request;
   assert.equal(f.get('students',pupil.id).phone,undefined);
   const apply={action:'apply',id:row.id,expectedHash:row.payloadHash,expectedVersion:row.review.version};
   f.failCommit();assert.equal((await call(apply,admin)).status,503);assert.equal(f.get('students',pupil.id).phone,undefined);
   assert.deepEqual(JSON.parse(f.sqlite.prepare('SELECT applied_json FROM profile_intake_reviews').get().applied_json),[]);
   assert.equal((await call(apply,admin)).status,200);assert.equal(f.get('students',pupil.id).phone,'approved fixture');assert.equal(f.get('students',pupil.id).fullName,pupil.fullName);
   assert.equal(f.sqlite.prepare('SELECT revision FROM core_state').get().revision,1);
   assert.equal((await call(apply,admin)).status,409);
 }finally{f.sqlite.close();}
});
test('D1 leave approval updates CP and the decision atomically, preserves classmates, and rejects stale versions',async()=>{
  const f=setup();try{
    const actor=await f.domain.resolveStudent(student),date='2026-10-28';
    await f.domain.submitLeaveRequest(actor,{dates:[date],reason:'Fixture absence'});
    const id=leaveRequestId({...pupil,studentId:pupil.id,date}),documentId=attendanceDocumentId([],{...pupil,date});
    f.seed('class_attendance',documentId,{schoolYear:pupil.schoolYear,schoolCode:pupil.schoolCode,className:pupil.className,date,records:{other:{status:'KP'}}});
    f.failCommit();await assert.rejects(f.domain.reviewLeaveRequest(admin,{requestId:id,expectedVersion:1,decision:'approved'}));
    assert.equal(f.get('student_leave_requests',id).status,'pending');assert.equal(f.get('class_attendance',documentId).records[pupil.id],undefined);
    await f.domain.reviewLeaveRequest(admin,{requestId:id,expectedVersion:1,decision:'approved'});
    assert.equal(f.get('student_leave_requests',id).status,'approved');assert.equal(f.get('class_attendance',documentId).records[pupil.id].status,'CP');assert.equal(f.get('class_attendance',documentId).records.other.status,'KP');
    assert.equal((await f.domain.reviewLeaveRequest(admin,{requestId:id,expectedVersion:1,decision:'approved'})).replayed,true);
    await assert.rejects(f.domain.reviewLeaveRequest(admin,{requestId:id,expectedVersion:2,decision:'rejected'}),/gửi lại/);
  }finally{f.sqlite.close();}
});
test('D1 transaction revisions retry concurrent writes and rollback an invalid batch',async()=>{
  const f=setup();try{
    const ref=f.store.doc(`${CORE_ROOT}/settings/global`);let count=0;
    await Promise.all([1,2].map(()=>f.store.runTransaction(async tx=>{count++;const before=(await tx.get(ref)).data();tx.set(ref,{...before,number:(before.number || 0)+1});})));
    assert.equal(f.get('settings','global').number,2);assert.ok(count>2,'the second transaction re-reads after the revision conflict');
    assert.equal(f.sqlite.prepare('SELECT revision FROM core_state').get().revision,2);
    f.failCommit();await assert.rejects(f.store.runTransaction(async tx=>{const before=(await tx.get(ref)).data();tx.set(ref,{...before,number:99});}));
    assert.equal(f.get('settings','global').number,2);assert.equal(f.sqlite.prepare('SELECT revision FROM core_state').get().revision,2);
  }finally{f.sqlite.close();}
});
test('multiple merged writes to one document retain earlier fields and increments within the batch',async()=>{
  const f=setup();try{
    const ref=f.store.doc(`${CORE_ROOT}/students/${pupil.id}`);
    await f.store.runTransaction(async tx=>{await tx.get(ref);tx.set(ref,{contact:{phone:'fixture'},count:{__cloudTransform:'increment',by:1}},{merge:true});tx.set(ref,{contact:{address:'fixture address'},count:{__cloudTransform:'increment',by:1}},{merge:true});});
    assert.deepEqual(f.get('students',pupil.id).contact,{phone:'fixture',address:'fixture address'});assert.equal(f.get('students',pupil.id).count,2);assert.equal(f.get('students',pupil.id).fullName,pupil.fullName);
  }finally{f.sqlite.close();}
});
test('Cloudflare API derives pupils from verified sessions and never trusts forged IDs or roles',async()=>{
  const f=setup();try{
    f.seed('students','another',{...pupil,id:'another',accessCode:'HS26602',fullName:'Private other pupil'});
    const own=await f.call({action:'read',collection:'students',studentId:'another',role:'admin'},student);
    assert.equal(own.status,200);assert.deepEqual(own.body.records.map(row=>row.id),[pupil.id]);
    assert.equal((await f.call({action:'read',collection:'class_attendance'},student)).status,403);
    assert.equal((await f.call({action:'classOps'},student)).status,403);
    assert.equal((await f.call({action:'reviewLeaveRequest',requestId:'forged',decision:'approved',expectedVersion:1},student)).status,403);
    assert.equal((await f.call({action:'read',collection:'settings'},student)).status,403);
    f.sqlite.exec("UPDATE core_state SET status='staging'");
    assert.equal((await f.call({action:'read',collection:'students'})).status,423);
  }finally{f.sqlite.close();}
});
test('class monitors see minimal roster data and admin attendance corrections preserve approved leave',async()=>{
  const f=setup();try{
    const leader={...pupil,id:'leader',accessCode:'HS26603',isClassLeader:true};f.seed('students',leader.id,leader);
    const monitor=await f.domain.resolveStudent({...student,accessCode:leader.accessCode});
    const roster=await f.domain.classOps(monitor);assert.equal(roster.students.length,2);assert.equal(roster.students[0].accessCode,undefined);
    const actor=await f.domain.resolveStudent(student),date='2026-10-28',id=leaveRequestId({...pupil,studentId:pupil.id,date});
    await f.domain.submitLeaveRequest(actor,{dates:[date],reason:'Fixture'});await f.domain.reviewLeaveRequest(admin,{requestId:id,decision:'approved',expectedVersion:1});
    const documentId=attendanceDocumentId([],{...pupil,date}),approved=f.get('class_attendance',documentId).records[pupil.id];
    const payload={...pupil,documentId,student:{id:pupil.id},date,status:'',expectedEntry:approved,overrideApprovedLeave:true};
    assert.equal((await f.domain.saveAttendance(admin,payload)).status,'');
    await assert.rejects(f.domain.saveAttendance(monitor,payload),/Chỉ admin/);
    assert.equal(f.get('student_leave_requests',id).status,'approved');
  }finally{f.sqlite.close();}
});
