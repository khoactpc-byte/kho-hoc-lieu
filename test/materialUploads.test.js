import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { uploadMaterialBatch } from '../src/services/materialUploads.js';

test('failed pins reuse confirmed Drive receipts; oversize and rejected uploads never report success', async () => {
  const tasks = ['good','retry','rejected','oversize'].map(key => ({key,file:{name:key,size:key==='oversize'?31*1024*1024:20}}));
  const uploads=[], receipts=new WeakMap(); let failPin=true;
  const upload=async task=>{uploads.push(task.key);return task.key==='rejected'?{status:'error',message:'Không có quyền'}:{status:'success',fileId:task.key,url:'https://drive.test/'+task.key};};
  const pin=async task=>{if(task.key==='retry'&&failPin)throw new Error('Chưa ghim được');};
  const first=await uploadMaterialBatch(tasks,{receipts,upload,pin});
  assert.deepEqual(first.succeeded.map(t=>t.key),['good']); assert.equal(first.failed.length,3);
  assert.deepEqual(uploads,['good','retry','rejected']); assert.match(first.failed[2].error.message,/30 MB/);
  failPin=false;const retry=await uploadMaterialBatch([tasks[1]],{receipts,upload,pin});
  assert.equal(retry.succeeded.length,1);assert.deepEqual(uploads,['good','retry','rejected'],'pin retry does not upload twice');
});

test('actual upload UI retains failed selections, rejects locked years and reports link failures', async()=>{
  const source=readFileSync('src/App.jsx','utf8'), start=source.indexOf('  const handleGlobalUpload = async');
  const handler=source.slice(start,source.indexOf('  const handleInlineLinkSubmit',start));
  const file={name:'fixture.pdf',size:20,type:'application/pdf'}, notices=[],saved=[];let remaining,closed=false;
  const scope={user:{uid:'fixture'},isSubmitting:false,materialUploadBusyRef:{current:false},materialUploadReceiptsRef:{current:new WeakMap()},uploadTab:'manual',manualFiles:[file],lessonFilesMap:{},selectedGrade:'6',selectedSubject:'Toán',activeSchoolYear:'2026-2027',currentContentSchoolCode:'NAN',canWriteCurrentSchoolYear:true,teacherCanUseScope:()=>true,uploadMaterialBatch,
    showNotification:(...a)=>notices.push(a),setIsSubmitting:()=>{},setUploadProgress:()=>{},setManualFiles:v=>{remaining=v;},setLessonFilesMap:()=>{},setShowBulkUpload:()=>{closed=true;},fetchDriveData:async()=>{},readFileBase64:async()=> 'fixture-only',MASTER_DRIVE_FOLDER_ID:'fixture',postAppsScript:async()=>({status:'error',message:'Máy chủ từ chối'}),
    collection:()=>null,db:{},appId:'fixture',addDoc:async(_ref,value)=>saved.push(value),getDriveDisplayName:v=>v,linkData:{url:'https://example.test/',title:'',lesson:'1',type:'link'},getDefaultLinkTitle:()=> 'Liên kết',setLinkData:()=>{}};
  const create=()=>Function(...Object.keys(scope), handler+';return handleGlobalUpload;')(...Object.values(scope));
  await create()({preventDefault(){}});assert.deepEqual(remaining,[file]);assert.equal(closed,false);assert.match(notices.at(-1)[0],/0[/]1/);assert.match(notices.at(-1)[0],/Máy chủ từ chối/);
  scope.uploadTab='bylesson';scope.canWriteCurrentSchoolYear=false;await create()({preventDefault(){}});assert.equal(saved.length,0);assert.match(notices.at(-1)[0],/khóa/);
  scope.uploadTab='link';scope.canWriteCurrentSchoolYear=true;scope.addDoc=async()=>{throw new Error('Mất kết nối');};await create()({preventDefault(){}});assert.deepEqual(notices.at(-1),['Mất kết nối','error']);assert.equal(closed,false);
});
