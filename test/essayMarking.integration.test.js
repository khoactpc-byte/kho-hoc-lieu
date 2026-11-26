import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React,{act,useState} from 'react';
import { JSDOM } from 'jsdom';

test('teacher can draw, undo, erase, choose points and retain marks across closing a submitted paper',async()=>{
  const dir=await mkdtemp(resolve('node_modules/.essay-marking-')),page=new JSDOM('<div id="root"></div>',{url:'http://localhost/'}).window;
  const previous={window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT};
  Object.assign(globalThis,{window:page,document:page.document,IS_REACT_ACT_ENVIRONMENT:true});let root;
  try {
    const out=join(dir,'components.mjs');
    await build({stdin:{contents:"export {default as Panel} from './src/components/EssayGradingPanel.jsx'; export {default as Returned} from './src/components/ReturnedEssayReview.jsx';",resolveDir:resolve('.')},outfile:out,bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic'});
    const {Panel,Returned}=await import(pathToFileURL(out));const {createRoot}=await import('react-dom/client');root=createRoot(page.document.getElementById('root'));
    const submission={id:'e1',fileId:'original',submittedAt:123,studentName:'Học sinh mẫu',teacherScore:0,teacherMaxScore:10,teacherComment:'Bản đã gửi',status:'teacher_reviewed',reviewedAt:456,feedbackSentReviewAt:456};
    let draft={},saved,sends=0;
    let fileLoads=0; const loadFile=async()=>{fileLoads++;return new Blob([new Uint8Array([1,2,3])],{type:'image/png'});};
    function Shell({open=true}) {const [value,setValue]=useState({});draft=value;return open?React.createElement(Panel,{submission,draft:value,loadFile,canWrite:true,onChange:(key,next)=>setValue(v=>({...v,[key]:next})),onSave:()=>{saved=value;},onSend:()=>sends++}):React.createElement('div',null,'Danh sách');}
    await act(async()=>root.render(React.createElement(Shell)));
    const tools=page.document.querySelector('.essay-view-tools');assert.ok(tools);assert.equal(tools.open,false,'paper tools start collapsed to prioritize reading feedback');
    assert.equal(page.document.querySelector('textarea').rows,18);
    assert.ok(page.document.querySelector('.essay-review-comment').compareDocumentPosition(page.document.querySelector('.essay-review-grade-options')) & page.Node.DOCUMENT_POSITION_FOLLOWING,'feedback appears above grading options');
    await act(async()=>tools.querySelector('summary').click());assert.equal(tools.open,true);
    const click=async text=>{const b=[...page.document.querySelectorAll('button')].find(button=>button.textContent===text);assert.ok(b,text);await act(async()=>b.click());return b;};
    await act(async()=>page.document.querySelector('img').dispatchEvent(new page.Event('load')));
    assert.equal(page.document.querySelector('[aria-label="Thu phóng bài làm"]').value,'fit');
    const zoomBar=page.document.querySelector('.essay-zoom-controls');
    assert.ok(page.document.querySelector('.essay-viewer').contains(zoomBar),'zoom remains above the paper even when other tools are in the sidebar');
    await click('− Thu nhỏ');assert.equal(page.document.querySelector('.essay-page-frame').style.width,'75%');
    await click('− Thu nhỏ');assert.equal(page.document.querySelector('.essay-page-frame').style.width,'67%');
    await click('Vừa trang');assert.equal(page.document.querySelector('[aria-label="Thu phóng bài làm"]').value,'fit');
    assert.equal(fileLoads,1,'zoom never reloads a file');assert.equal(draft.teacherAnnotations,undefined,'zoom does not dirty the grading draft');
    const pointer=async(type,x,y,target=page.document.querySelector('svg'))=>{const event=new page.MouseEvent(type,{bubbles:true,clientX:x,clientY:y,button:0});Object.defineProperty(event,'pointerId',{value:1});await act(async()=>target.dispatchEvent(event));};
    page.document.querySelector('svg').getBoundingClientRect=()=>({left:0,top:0,width:500,height:800});
    await click('Bút');await pointer('pointerdown',50,80);await pointer('pointermove',100,160);await pointer('pointerup',100,160);
    assert.deepEqual(draft.teacherAnnotations.pages[1][0].points,[{x:100,y:100},{x:200,y:200}]);
    await click('↷ Xoay phải'); assert.equal(page.document.querySelector('.essay-page').dataset.rotation,'90'); assert.equal(fileLoads,1);
    assert.deepEqual(draft.teacherAnnotations.pages[1][0].points,[{x:100,y:100},{x:200,y:200}],'rotating never rewrites saved coordinates');
    await pointer('pointerdown',50,80);await pointer('pointerup',50,80);assert.deepEqual(draft.teacherAnnotations.pages[1][1].points,[{x:100,y:900}]);
    await click('Hoàn tác'); await click('90°'); assert.equal(page.document.querySelector('.essay-page').dataset.rotation,'0');
    await click('✂ Cắt vùng xem');const cropOverlay=page.document.querySelector('.essay-crop-overlay');cropOverlay.getBoundingClientRect=()=>({left:0,top:0,width:500,height:800});
    await pointer('pointerdown',100,160,cropOverlay);await pointer('pointermove',400,640,cropOverlay);await pointer('pointerup',400,640,cropOverlay);await click('Áp dụng vùng cắt');
    assert.ok(page.document.querySelector('.essay-page').style.width.startsWith('166.66'));assert.equal(fileLoads,1);assert.equal(draft.teacherAnnotations.pages[1].length,1,'crop does not edit teacher annotations');
    await click('Xem toàn trang');assert.equal(page.document.querySelector('.essay-page').style.width,'100%');
    assert.equal([...page.document.querySelectorAll('button')].find(b=>b.textContent==='Đồng ý và gửi học sinh').disabled,false,'new ink re-enables sending');
    await click('Hoàn tác');assert.equal(draft.teacherAnnotations.pages[1].length,0);await click('Làm lại');assert.equal(draft.teacherAnnotations.pages[1].length,1);
    await click('Tẩy');await pointer('pointerdown',50,80,page.document.querySelector('polyline'));assert.equal(draft.teacherAnnotations.pages[1].length,0);
    await click('✓ Đúng');await pointer('pointerdown',200,240);await click('0');await click('Lưu bài chấm');assert.equal(saved.teacherScore,'0');assert.equal(saved.teacherAnnotations.pages[1][0].kind,'tick');assert.equal(sends,0);
    await act(async()=>root.render(React.createElement(Shell,{open:false})));await act(async()=>root.render(React.createElement(Shell)));
    assert.equal(page.document.querySelectorAll('g[data-mark-index]').length,1,'parent keeps the draft when the viewer closes');
    await act(async()=>root.render(React.createElement(Returned,{submission:{...submission,returnedReview:{...submission,teacherComment:'Nhận xét đã trả'},teacherComment:'PRIVATE NEW DRAFT',teacherScore:10,reviewedAt:999}})));
    assert.match(page.document.body.textContent,/Nhận xét đã trả/);assert.doesNotMatch(page.document.body.textContent,/PRIVATE NEW DRAFT/);assert.equal(page.document.querySelector('.essay-viewer'),null,'student fetches a paper only when opening it');
    assert.ok(page.document.querySelector('[aria-label="Điểm: 0 trên 10"]'),'an approved zero is displayed, not treated as missing');
  } finally {if(root)await act(async()=>root.unmount());page.close();Object.assign(globalThis,previous);await rm(dir,{recursive:true,force:true});}
});
