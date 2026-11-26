import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act, useState } from 'react';
import { JSDOM } from 'jsdom';

test('paper reader removes surrounding UI, navigates unread papers, retains drafts and closes only the reader',async()=>{
  const dir=await mkdtemp(resolve('node_modules/.paper-reader-')),page=new JSDOM('<div id="root"></div>',{url:'http://localhost/'}).window;
  const prior={window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT};
  Object.assign(globalThis,{window:page,document:page.document,IS_REACT_ACT_ENVIRONMENT:true});let root;
  try {
    const out=join(dir,'inbox.mjs');await build({entryPoints:['src/components/TeacherSubmissionInbox.jsx'],outfile:out,bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic'});
    const {default:Inbox}=await import(pathToFileURL(out));const {createRoot}=await import('react-dom/client');root=createRoot(page.document.getElementById('root'));
    const rows=[1,2,3].map(i=>({key:'row'+i,student:{fullName:'Mẫu '+i,accessCode:'HS'+i},grade:'6',subject:'Toán',lesson:'1',title:'Tự luận',kind:'essay',essay:{},receiptKeys:['receipt'+i],submittedAt:123+i,status:'Chờ chấm',pending:true}));
    let parentEscapes=0;
    function Shell(){const [seen,setSeen]=useState(new Set()),[draft,setDraft]=useState({});return React.createElement('main',{onKeyDown:e=>{if(e.key==='Escape')parentEscapes++;}},React.createElement('h1',null,'Phần đầu không được chiếm chỗ khi mở bài'),React.createElement(Inbox,{rows,profile:{schoolCode:'NAN',grades:['6']},seen,onSeen:items=>setSeen(current=>new Set([...current,...items.flatMap(row=>row.receiptKeys)])),renderWork:row=>React.createElement('div',null,React.createElement('p',{'data-active':true},row.student.fullName),React.createElement('button',{onClick:()=>setDraft(current=>({...current,[row.key]:'Đã vẽ'}))},'Vẽ mẫu'),React.createElement('output',null,draft[row.key] || 'Chưa vẽ'))}));}
    await act(async()=>root.render(React.createElement(Shell)));
    const button=text=>[...page.document.querySelectorAll('button')].find(node=>node.textContent===text || node.getAttribute('aria-label')===text);
    const click=async text=>{assert.ok(button(text),text);await act(async()=>button(text).click());};
    const state=page.document.querySelector('[aria-label="Trạng thái bài nộp"]');await act(async()=>{state.value='unread';state.dispatchEvent(new page.Event('change',{bubbles:true}));});
    await click('Xem bài');assert.ok(page.document.querySelector('[role="dialog"]'));assert.equal(page.document.getElementById('root').getAttribute('aria-hidden'),'true');
    await click('Vẽ mẫu');assert.equal(page.document.querySelector('output').textContent,'Đã vẽ');
    await click('Bài tiếp →');assert.equal(page.document.querySelector('[data-active]').textContent,'Mẫu 2');
    await click('← Bài trước');assert.equal(page.document.querySelector('output').textContent,'Đã vẽ','seen filter must not strand the current paper or discard drafts');
    await act(async()=>page.document.querySelector('[role="dialog"]').dispatchEvent(new page.KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
    assert.equal(parentEscapes,0);assert.equal(page.document.querySelector('[role="dialog"]'),null);assert.equal(page.document.getElementById('root').getAttribute('aria-hidden'),null);
    await click('Xem bài');await click('Đóng bài làm');assert.equal(page.document.querySelector('[role="dialog"]'),null);
  } finally {if(root)await act(async()=>root.unmount());page.close();Object.assign(globalThis,prior);await rm(dir,{recursive:true,force:true});}
});
