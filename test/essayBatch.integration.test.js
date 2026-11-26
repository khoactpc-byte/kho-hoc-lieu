import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import React,{act} from 'react';
import {JSDOM} from 'jsdom';

test('teacher checks only visible eligible essays, sees batch progress and retries failures; changing filters or a file clears that selection',async()=>{
  const dir=await mkdtemp(resolve('node_modules/.essay-batch-')),page=new JSDOM('<div id="root"></div>',{url:'http://localhost/'}).window;
  const prior={window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT};
  Object.assign(globalThis,{window:page,document:page.document,IS_REACT_ACT_ENVIRONMENT:true});let root;
  try{
    const out=join(dir,'inbox.mjs');await build({entryPoints:['src/components/TeacherSubmissionInbox.jsx'],outfile:out,bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic'});
    const {default:Inbox}=await import(pathToFileURL(out));const {createRoot}=await import('react-dom/client');root=createRoot(page.document.getElementById('root'));
    const base={grade:'6',subject:'Toán',lesson:'1',kind:'essay',title:'Bài mẫu',receiptKeys:[],status:'Chờ chấm',pending:true};
    const rows=[['Alpha',{}],['Beta',{}],['Approved',{status:'teacher_reviewed'}],['Running',{aiStatus:'grading',aiStartedAt:Date.now()}]].map(([name,patch])=>({...base,key:name,student:{fullName:name},essay:{id:name,fileId:'file-'+name,submittedAt:1,...patch}}));
    rows.push({...base,key:'MC',kind:'review',student:{fullName:'MC'},result:{score:10},essay:null});
    let release;const gate=new Promise(resolve=>{release=resolve;});const calls=[],seen=[];
    const props={rows,profile:{grades:['6']},seen:new Set(),onSeen:items=>seen.push(...items),batchScope:'NAN/2026-2027/6A/Toán/1',renderWork:()=>React.createElement('p',null,'Mẫu'),onAiGrade:async(essay,options)=>{calls.push({essay,options});await gate;return essay.id==='Beta'?{status:'error',message:'Mẫu lỗi kết nối'}:{status:'queued'};}};
    await act(async()=>root.render(React.createElement(Inbox,props)));
    const checkbox=name=>page.document.querySelector(`input[aria-label="Chọn bài của ${name}"]`);
    assert.equal(checkbox('MC').disabled,true);assert.equal(checkbox('Approved').disabled,true);assert.equal(checkbox('Running').disabled,true);
    await act(async()=>page.document.querySelector('[aria-label="Chọn tất cả bài tự luận theo bộ lọc"]').click());
    assert.equal(checkbox('Alpha').checked,true);assert.equal(checkbox('Beta').checked,true);
    const start=[...page.document.querySelectorAll('button')].find(button=>button.textContent==='Chấm AI các bài đã chọn (2)');
    await act(async()=>start.click());assert.equal(calls.length,2);assert.equal(start.disabled,true);
    await act(async()=>start.click());assert.equal(calls.length,2,'double clicks cannot queue duplicates');
    await act(async()=>release());assert.match(page.document.body.textContent,/Máy chủ đã nhận 1\/2 bài/);assert.match(page.document.body.textContent,/1 bài chưa gửi được/);
    assert.equal(checkbox('Alpha').checked,false);assert.equal(checkbox('Beta').checked,true);assert.equal(seen.length,0,'AI batching does not mark a paper viewed');
    await act(async()=>[...page.document.querySelectorAll('button')].find(button=>button.textContent==='Xem bài').click());
    await act(async()=>page.document.querySelector('[aria-label="Đóng bài làm"]').click());
    assert.equal(page.document.querySelector('[aria-label="Chọn tất cả bài tự luận theo bộ lọc"]').indeterminate,true,'partial selection is restored after viewing a paper');
    assert.deepEqual(calls.map(call=>call.options),[{silent:true,retry:false,batch:true},{silent:true,retry:false,batch:true}]);
    await act(async()=>root.render(React.createElement(Inbox,{...props,rows:rows.map(row=>row.key==='Beta'?{...row,essay:{...row.essay,fileId:'replaced'}}:row)})));
    assert.equal(checkbox('Beta').checked,false,'a replaced file is not selected through an old checkbox identity');
    const filter=page.document.querySelector('[aria-label="Loại bài nộp"]');await act(async()=>{filter.value='review';filter.dispatchEvent(new page.Event('change',{bubbles:true}));});
    assert.match(page.document.body.textContent,/Đã chọn 0 bài/);assert.equal(checkbox('Alpha'),null);
    await act(async()=>root.render(React.createElement(Inbox,{...props,canAiGrade:false,batchScope:'NAN/2025-2026'})));
    assert.match(page.document.body.textContent,/Năm học đang khóa/);
  }finally{if(root)await act(async()=>root.unmount());page.close();Object.assign(globalThis,prior);await rm(dir,{recursive:true,force:true});}
});
