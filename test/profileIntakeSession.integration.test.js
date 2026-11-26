import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

test('profile responses from a changed login, cancelled screen or malformed server reply never emit success', async () => {
  const directory=await mkdtemp(resolve('node_modules/.profile-session-'));
  const page=new JSDOM('',{url:'https://audit.test/'}).window,previous=globalThis.window;
  globalThis.window=page;
  try {
    const outfile=join(directory,'api.mjs');
    await build({entryPoints:['src/services/profileIntake.js'],outfile,bundle:true,platform:'node',format:'esm',packages:'external',tsconfigRaw:{}});
    const {requestProfileIntake}=await import(pathToFileURL(outfile));
    const key='khl-student-server-session-v1';page.sessionStorage.setItem(key,'old-session');
    let events=0,calls=0;page.addEventListener('profile-intake-updated',()=>events++);
    let release;
    const pending=requestProfileIntake('submit',{changes:{phone:'123'}},{fetchImpl:async(_url,options)=>{calls++;assert.equal(JSON.parse(options.body).studentSessionToken,'old-session');return {ok:true,json:()=>new Promise(resolve=>{release=resolve;})};}});
    await new Promise(resolve=>setImmediate(resolve));
    page.sessionStorage.setItem(key,'new-session');release({id:'intake-old',status:'pending'});
    await assert.rejects(pending,{name:'AbortError'});assert.equal(events,0);
    const controller=new AbortController();controller.abort();
    await assert.rejects(requestProfileIntake('mine',{}, {signal:controller.signal,fetchImpl:async()=>{calls++;return Response.json({});}}),{name:'AbortError'});
    assert.equal(calls,1,'an already closed screen must not send a request');
    await assert.rejects(requestProfileIntake('submit',{}, {fetchImpl:async()=>Response.json(null)}),/phản hồi đúng/);assert.equal(events,0);
    await assert.rejects(requestProfileIntake('submit',{}, {fetchImpl:async()=>Response.json({})}),/chưa trả đủ/);
    await assert.rejects(requestProfileIntake('overrides',{}, {fetchImpl:async()=>Response.json({})}),/chưa trả đủ/);
    await assert.rejects(requestProfileIntake('profile',{}, {fetchImpl:async()=>Response.json({})}),/chưa trả đủ/);
    const good=await requestProfileIntake('submit',{}, {fetchImpl:async()=>Response.json({id:'intake-new',status:'pending'})});
    assert.equal(good.id,'intake-new');assert.equal(events,1);
  } finally {globalThis.window=previous;page.close();await rm(directory,{recursive:true,force:true});}
});

test('Cloudflare application stops between reads and writes after cancellation, and requires an authoritative acknowledgement', async () => {
  const directory=await mkdtemp(resolve('node_modules/.profile-apply-'));
  try {
    const outfile=join(directory,'apply.mjs');
    await build({entryPoints:['src/services/applyProfileIntake.js'],outfile,bundle:true,platform:'node',format:'esm',packages:'external',tsconfigRaw:{},plugins:[{name:'offline',setup(builder){
      builder.onResolve({filter:/^firebase\/firestore$|config\/firebase$/},args=>({path:args.path,namespace:'fixture'}));
      builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='firebase/firestore'?`const fail=()=>{throw new Error('Unexpected Firestore call');};export const collection=fail,doc=fail,getDocFromServer=fail,getDocsFromServer=fail,limit=fail,query=fail,where=fail;`:'export const db={},appId="test";'}));
    }}]});
    const {applyProfileIntakeToCloud}=await import(pathToFileURL(outfile));
    const row={id:'intake-test',payloadHash:'hash',accessCode:'HS26601',schoolCode:'NAN',schoolYear:'2026-2027',changes:{phone:'456'},review:{version:1,decisions:{phone:'approve'},appliedFields:[]}};
    const before={id:'real',accessCode:row.accessCode,schoolCode:row.schoolCode,schoolYear:row.schoolYear,phone:'123'};
    let writes=0,release;
    const controller=new AbortController(),options={signal:controller.signal,read:()=>new Promise(resolve=>{release=resolve;}),settings:async()=>({}),request:async()=>{writes++;return {};}};
    const pending=applyProfileIntakeToCloud(row,options);controller.abort();release(before);
    await assert.rejects(pending,{name:'AbortError'});assert.equal(writes,0);
    const ordinary={read:async()=>before,settings:async()=>({}),request:async()=>({})};
    await assert.rejects(applyProfileIntakeToCloud(row,ordinary),/chưa xác nhận đủ/);
    const result=await applyProfileIntakeToCloud(row,{...ordinary,request:async()=>({request:{...row,review:{...row.review,appliedFields:['phone']}}})});
    assert.equal(result.saved,true);assert.deepEqual(result.fields,['phone']);
  } finally {await rm(directory,{recursive:true,force:true});}
});
