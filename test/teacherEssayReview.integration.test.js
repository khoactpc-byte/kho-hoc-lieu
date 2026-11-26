import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
test('AI draft is editable but never sent automatically, and an already sent approved version cannot be sent twice', async () => {
  const dir = await mkdtemp(resolve('node_modules/.essay-review-')), page = new JSDOM('<div id="root"></div>').window;
  const prior = { window:globalThis.window, document:globalThis.document, IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT };
  Object.assign(globalThis, { window:page, document:page.document, IS_REACT_ACT_ENVIRONMENT:true }); let root;
  try {
    const outfile=join(dir,'review.mjs'); await build({entryPoints:['src/components/TeacherEssayReview.jsx'],outfile,bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic'});
    const {default:Review}=await import(pathToFileURL(outfile)); const {createRoot}=await import('react-dom/client'); root=createRoot(page.document.getElementById('root'));
    let sent=0, saved=0, ai=0; const changes=[];
    const props={submission:{id:'essay',fileId:'file',aiStatus:'graded',aiScore:0,aiMaxScore:5,aiComment:'Thiếu bước thay số. Cần trình bày từng bước.'},canWrite:true,onChange:(...args)=>changes.push(args),onSave:()=>saved++,onSend:()=>sent++,onAi:()=>ai++};
    await act(async()=>root.render(React.createElement(Review,props)));
    assert.match(page.document.querySelector('textarea').value,/Thiếu bước/); assert.equal(page.document.querySelector('input').value,'0'); assert.equal(sent,0);
    const button=text=>[...page.document.querySelectorAll('button')].find(b=>b.textContent===text);
    await act(async()=>button('Lưu điểm').click()); assert.equal(saved,1); assert.equal(sent,0);
    await act(async()=>button('Chấm lại AI').click()); assert.equal(ai,1); assert.equal(sent,0);
    await act(async()=>button('Duyệt và gửi').click()); assert.equal(sent,1);
    await act(async()=>root.render(React.createElement(Review,{...props,submission:{...props.submission,status:'teacher_reviewed',teacherScore:0,teacherMaxScore:5,teacherComment:'Bản giáo viên đã duyệt',reviewedAt:100,feedbackSentReviewAt:100}})));
    assert.equal(button('Đã gửi hộp thư').disabled,true);
    assert.equal(page.document.querySelector('textarea').value,'Bản giáo viên đã duyệt');
    assert.match(page.document.querySelector('.teacher-external-ai').textContent,/Thiếu bước thay số/); assert.equal(changes.length,0);
    await act(async()=>button('Dùng nhận xét AI trong bản nháp').click()); assert.deepEqual(changes,[['teacherComment',props.submission.aiComment]]); assert.equal(saved,1); assert.equal(sent,1);
    const external=[];
    await act(async()=>root.render(React.createElement(Review,{...props,submission:{...props.submission,aiStatus:'error',aiError:'Quota hết'},onExternalAi:provider=>external.push(provider)})));
    assert.equal(external.length,0); assert.ok(page.document.querySelector('.teacher-external-ai'));
    await act(async()=>page.document.querySelector('.teacher-external-ai summary').click());
    await act(async()=>button('Mở ChatGPT').click()); assert.deepEqual(external,['chatgpt']); assert.equal(sent,1);
  } finally { if(root)await act(async()=>root.unmount());page.close();Object.assign(globalThis,prior);await rm(dir,{recursive:true,force:true}); }
});

test('compact AI action gives immediate busy/error/queued feedback without sending or changing manual grades',async()=>{
  const dir=await mkdtemp(resolve('node_modules/.essay-ai-action-')),page=new JSDOM('<div id="root"></div>').window;
  const prior={window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT};
  Object.assign(globalThis,{window:page,document:page.document,IS_REACT_ACT_ENVIRONMENT:true});let root;
  try {
    const out=join(dir,'review.mjs');await build({entryPoints:['src/components/TeacherEssayReview.jsx'],outfile:out,bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic'});
    const {default:Review}=await import(pathToFileURL(out));const {createRoot}=await import('react-dom/client');root=createRoot(page.document.getElementById('root'));
    let rejectAi,calls=0,sent=0;const pending=new Promise((_,reject)=>{rejectAi=reject;});
    const props={submission:{id:'e1',fileId:'file'},draft:{teacherScore:'8',teacherMaxScore:'10',teacherComment:'Nhận xét đang sửa tay.'},compact:true,canWrite:true,onChange:()=>{},onSave:()=>{},onSend:()=>sent++,onAi:()=>{calls++;return pending;}};
    await act(async()=>root.render(React.createElement(Review,props)));
    const button=text=>[...page.document.querySelectorAll('button')].find(node=>node.textContent===text);
    await act(async()=>button('Chấm bằng AI').click());assert.equal(calls,1);assert.equal(button('Đang gửi AI…').disabled,true);assert.match(page.document.querySelector('.essay-ai-message').textContent,/Đang gửi/);
    await act(async()=>rejectAi(new Error('Máy chủ chưa sẵn sàng.')));assert.match(page.document.querySelector('[role="alert"]').textContent,/chưa sẵn sàng/);
    assert.equal(page.document.querySelector('textarea').value,'Nhận xét đang sửa tay.');assert.equal(page.document.querySelector('[aria-label="Điểm tự luận giáo viên duyệt"]').value,'8');assert.equal(sent,0);
    await act(async()=>root.render(React.createElement(Review,{...props,onAi:async()=>({status:'queued',message:'Đã nhận bài vào hàng chờ.'})})));
    await act(async()=>button('Chấm bằng AI').click());assert.ok(button('Đang nhận bài…').disabled);assert.match(page.document.querySelector('.essay-ai-message').textContent,/Đã nhận bài/);
    await act(async()=>root.render(React.createElement(Review,{...props,submission:{...props.submission,aiStatus:'graded',aiScore:7}})));
    assert.equal(button('Chấm lại bằng AI').disabled,false);assert.equal(sent,0);
    await act(async()=>root.render(React.createElement(Review,{...props,draft:{},submission:{id:'e1',fileId:'file',aiStatus:'graded',aiAssessment:'A+',aiScore:'',aiMaxScore:'',aiComment:'Mức nhận xét đề xuất: A+\nĐúng đầy đủ.'}})));
    assert.equal(page.document.querySelector('[aria-label="Hình thức nhận xét"]').value,'qualitative');assert.equal(page.document.querySelector('[aria-label="Mức nhận xét giáo viên duyệt"]').value,'A+');
    assert.equal(page.document.querySelector('[aria-label="Điểm tự luận giáo viên duyệt"]'),null);assert.equal(page.document.querySelector('textarea').value,'Đúng đầy đủ.');assert.equal(sent,0);
    await act(async()=>button('Đồng ý và gửi học sinh').click());assert.equal(sent,1,'one teacher action approves the ready draft through the parent save-and-send callback');
  } finally {if(root)await act(async()=>root.unmount());page.close();Object.assign(globalThis,prior);await rm(dir,{recursive:true,force:true});}
});
