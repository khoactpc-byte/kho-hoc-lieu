import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import React,{act} from 'react';
import {JSDOM} from 'jsdom';

test('password export filters teachers, requires known passwords, downloads without server mutations, and recalls only passwords issued in the current manager',async()=>{
  const directory=await mkdtemp(resolve('node_modules/.teacher-password-export-'));
  const w=new JSDOM('<div id="root"></div>',{url:'http://localhost'}).window;
  const keys=['window','document','IS_REACT_ACT_ENVIRONMENT'],previous=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));
  Object.assign(globalThis,{window:w,document:w.document,IS_REACT_ACT_ENVIRONMENT:true});
  const originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL,files=[],downloads=[];
  URL.createObjectURL=blob=>{files.push(blob);return 'blob:test';};URL.revokeObjectURL=()=>{};
  w.HTMLAnchorElement.prototype.click=function(){downloads.push(this.download);};
  let root;
  try {
    await build({entryPoints:['src/components/TeacherAccountManager.jsx'],outfile:join(directory,'fixture.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic',plugins:[{name:'no-live-api',setup(builder){builder.onResolve({filter:/utils\/helpers$/},()=>({path:'helpers',namespace:'fixture'}));builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const postAppsScript=()=>{throw new Error("Live API is disabled in this test");};',loader:'js'}));}}]});
    const Manager=(await import(pathToFileURL(join(directory,'fixture.mjs')))).default;
    const {createRoot}=await import('react-dom/client'),{Simulate}=await import('react-dom/test-utils');root=createRoot(w.document.getElementById('root'));
    let accounts=[
      {id:'one',username:'gv_one',fullName:'Giáo viên Một',schoolCode:'NAN',grades:['6'],subjects:['Toán'],isActive:true,updatedAt:1},
      {id:'two',username:'gv_two',fullName:'Giáo viên Hai',schoolCode:'TQK',grades:['6'],subjects:['Toán'],isActive:true,updatedAt:1},
      {id:'locked',username:'gv_locked',fullName:'Giáo viên Khóa',schoolCode:'NAN',grades:['6'],subjects:['Toán'],isActive:false,updatedAt:1},
      {id:'primary',username:'gv_primary',fullName:'Giáo viên Tiểu học',schoolCode:'NAN',grades:['1'],subjects:['Toán'],isActive:true,updatedAt:1}
    ];
    const requests=[],notifications=[];
    const request=async value=>{
      requests.push(value);
      if(value.action==='listTeacherAccounts')return {status:'success',accounts:accounts.map(account=>({...account}))};
      assert.equal(value.action,'saveTeacherAccount');accounts=accounts.map(account=>account.id===value.id?{...account,fullName:value.fullName,updatedAt:account.updatedAt+1}:account);
      return {status:'success',account:accounts.find(account=>account.id===value.id)};
    };
    const render=key=>act(async()=>root.render(React.createElement(Manager,{key,grades:['6'],request,showNotification:message=>notifications.push(message)})));
    const click=text=>act(async()=>[...w.document.querySelectorAll('button')].find(node=>node.textContent.trim()===text||node.getAttribute('aria-label')===text).click());
    const change=(selector,value)=>act(async()=>Simulate.change(w.document.querySelector(selector),{target:{value}}));
    const dialog=()=>w.document.querySelector('[role="dialog"]');
    const exportButton=()=>[...dialog().querySelectorAll('button')].find(node=>node.textContent.includes('(.xlsx)'));
    await render('manager');await click('Xuất danh sách mật khẩu');
    assert.ok(dialog());assert.match(dialog().textContent,/không đổi mật khẩu/);assert.equal(dialog().querySelectorAll('tbody tr').length,2);assert.equal(exportButton().disabled,true);
    assert.equal(w.document.querySelector('[aria-label="Mật khẩu xuất của Giáo viên Một"]').value,'');
    await change('[aria-label="Mật khẩu chung để điền vào file"]','TEST_Common_01');await click('Điền vào ô trống');
    assert.equal(exportButton().disabled,false);await change('[aria-label="Mật khẩu xuất của Giáo viên Một"]','=TEST_Exact_01');
    await change('[aria-label="Cơ sở xuất tài khoản"]','NAN');assert.equal(dialog().querySelectorAll('tbody tr').length,1);
    await act(async()=>exportButton().click());assert.equal(files.length,1);assert.match(downloads[0],/\.xlsx$/);
    const text=new TextDecoder().decode(await files[0].arrayBuffer());assert.match(text,/=TEST_Exact_01/);assert.match(text,/gv_one/);assert.doesNotMatch(text,/gv_two|gv_locked|gv_primary/);assert.doesNotMatch(text,/<f>/);
    assert.deepEqual(requests.map(item=>item.action),['listTeacherAccounts'],'export must never save or reset an account');assert.match(notifications.at(-1),/Đã xuất 1 tài khoản/);
    assert.equal(w.localStorage.length,0);assert.equal(w.sessionStorage.length,0);
    await click('Đóng xuất danh sách mật khẩu');await click('Xuất danh sách mật khẩu');assert.equal(w.document.querySelector('[aria-label="Mật khẩu xuất của Giáo viên Một"]').value,'','manually entered export values are cleared when the popup closes');
    await click('Đóng xuất danh sách mật khẩu');await click('Đặt lại mật khẩu cho Giáo viên Một');
    await change('input[autocomplete="new-password"]','TEST_Reset_01');
    await act(async()=>w.document.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})));
    await click('Xuất danh sách mật khẩu');assert.equal(w.document.querySelector('[aria-label="Mật khẩu xuất của Giáo viên Một"]').value,'TEST_Reset_01');assert.equal(w.document.querySelector('[aria-label="Mật khẩu xuất của Giáo viên Hai"]').value,'');
    await act(async()=>dialog().dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));assert.equal(dialog(),null);
    accounts=accounts.map(account=>account.id==='one'?{...account,updatedAt:99}:account);
    await click('Tải lại');await click('Xuất danh sách mật khẩu');assert.equal(w.document.querySelector('[aria-label="Mật khẩu xuất của Giáo viên Một"]').value,'','a later server revision invalidates a cached password');
    await render('fresh-manager');await click('Xuất danh sách mật khẩu');assert.equal(w.document.querySelector('[aria-label="Mật khẩu xuất của Giáo viên Một"]').value,'');
  } finally {
    if(root)await act(async()=>root.unmount());w.close();URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;
    for(const key of keys)if(previous[key]===undefined)delete globalThis[key];else globalThis[key]=previous[key];
    assert.ok(directory.startsWith(resolve('node_modules')+sep));await rm(directory,{recursive:true,force:true});
  }
});
