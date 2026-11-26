import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import React,{act} from 'react';
import {JSDOM} from 'jsdom';
import {essayFeedbackBody} from '../src/utils/essayGrading.js';

test('student sees an approved handwritten grade, concise feedback and the returned paper, never teacher-only analysis or a later draft',async()=>{
  const dir=await mkdtemp(resolve('node_modules/.student-essay-')),page=new JSDOM('<div id="root"></div>',{url:'http://localhost/'}).window;
  const prior={window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT};
  Object.assign(globalThis,{window:page,document:page.document,IS_REACT_ACT_ENVIRONMENT:true});let root;
  try{
    const out=join(dir,'message.mjs');await build({entryPoints:['src/components/StudentEssayMessage.jsx'],outfile:out,bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic'});
    const {default:Message}=await import(pathToFileURL(out));const {createRoot}=await import('react-dom/client');root=createRoot(page.document.getElementById('root'));
    const review={fileId:'fixture-file',submittedAt:12,reviewedAt:22,teacherScore:9,teacherMaxScore:10,teacherComment:'Em thực hiện đúng phép tính. Giữ rõ dấu bằng.'};
    const submission={id:'fixture',fileId:'fixture-file',submittedAt:12,studentName:'Học sinh mẫu',returnedReview:review,aiScore:10,aiComment:'PRIVATE_DRAFT',teacherScore:1};
    const message={id:'essay-'+'a'.repeat(64),body:essayFeedbackBody({...review,subject:'Toán',lesson:1,schoolYear:'2026-2027',grade:6},{fullName:'Học sinh mẫu',className:'6A'})};
    const loadReview=async()=>({submission}),loadFile=async()=>new Blob([new Uint8Array([1,2])],{type:'image/png'});
    await act(async()=>root.render(React.createElement(Message,{message,loadReview,loadFile})));
    assert.ok(page.document.querySelector('[aria-label="Điểm: 9 trên 10"]'));assert.doesNotMatch(page.document.body.textContent,/PRIVATE_DRAFT/);
    await act(async()=>[...page.document.querySelectorAll('button')].find(b=>b.textContent==='Xem bài và nét chấm của giáo viên').click());
    assert.ok(page.document.querySelector('.essay-page-frame .essay-paper-grade[aria-label="Điểm: 9 trên 10"]'));
    assert.equal(page.document.querySelector('.essay-paper-grade span').textContent,'9');
    const legacy={id:'essay-'+'b'.repeat(64),body:message.body.replace(review.teacherComment,'Mức nhận xét đề xuất: Cần giáo viên kiểm tra\n\nNhận xét sơ bộ: Giáo viên chưa cung cấp biểu điểm.\n\nCâu 1: Em tính đúng.\n\nĐiều giáo viên cần kiểm tra lại: PRIVATE_OLD_NOTE')};
    await act(async()=>root.render(React.createElement(Message,{key:legacy.id,message:legacy,loadReview:async()=>({submission:null})})));
    assert.match(page.document.body.textContent,/Em tính đúng/);assert.doesNotMatch(page.document.body.textContent,/biểu điểm|PRIVATE_OLD_NOTE|đề xuất/);
    await act(async()=>root.render(React.createElement(Message,{key:'letter',message:{id:'letter',body:essayFeedbackBody({...review,teacherAssessment:'A+',lesson:1},{fullName:'Học sinh mẫu'})}})));
    assert.ok(page.document.querySelector('[aria-label="Mức nhận xét: A+"]'));assert.equal(page.document.querySelector('.essay-grade-stamp small'),null);
    await act(async()=>root.render(React.createElement(Message,{message:{id:'general',body:'Thông báo chung nguyên văn.'}})));
    assert.equal(page.document.body.textContent,'Thông báo chung nguyên văn.');assert.equal(page.document.querySelector('.essay-grade-stamp'),null);
  }finally{if(root)await act(async()=>root.unmount());page.close();Object.assign(globalThis,prior);await rm(dir,{recursive:true,force:true});}
});
