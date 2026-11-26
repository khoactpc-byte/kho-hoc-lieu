import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore} from 'firebase/firestore';

test('moved queries use Cloudflare with public Firebase references, retain document IDs and serialize atomic mutations',async()=>{
  const dir=await mkdtemp(resolve('node_modules/.core-client-'));
  const page=new JSDOM('',{url:'https://fixture.test/'}).window;
  const previous={window:globalThis.window,fetch:globalThis.fetch};globalThis.window=page;
  const app=initializeApp({projectId:'synthetic-fixture'},`core-fixture-${Date.now()}`);
  try{
    const output=join(dir,'client.mjs');await build({entryPoints:['src/services/coreFirestore.js'],outfile:output,bundle:true,platform:'node',format:'esm',packages:'external',define:{'import.meta.env.VITE_CLOUD_CORE_ENABLED':'"true"'},tsconfigRaw:{}});
    const api=await import(pathToFileURL(output));const db=getFirestore(app),root='artifacts/synthetic/public/data';
    page.sessionStorage.setItem('khl-admin-server-session-v1','fixture-admin');
    const calls=[];let revision=4;const row={id:'legacy.id',schoolYear:'2026-2027',fullName:'Fixture',phone:'old'};
    globalThis.fetch=async(_url,options)=>{const body=JSON.parse(options.body);calls.push(body);return Response.json({storage:'cloudflare-d1',revision,...(body.action==='read'?{records:[row],nextCursor:null}:body.action==='commit'?{saved:true}:{})});};
    const source=api.query(api.collection(db,`${root}/students`),api.where('schoolYear','==','2026-2027'),api.limit(10));
    const result=await api.getDocsFromServer(source);assert.equal(result.docs[0].id,row.id);assert.equal(result.docs[0].ref.path,`${root}/students/legacy.id`);assert.equal(result.docs[0].data().id,undefined);
    assert.deepEqual(calls[0].filters,[{field:'schoolYear',op:'==',value:'2026-2027'}]);
    await api.runTransaction(db,async tx=>{const target=api.doc(db,`${root}/students/legacy.id`);await tx.get(target);tx.set(target,{phone:'new',old:api.deleteField(),count:api.increment(1)},{merge:true});});
    const commit=calls.find(call=>call.action==='commit');assert.equal(commit.expectedRevision,4);assert.equal(commit.operations[0].id,'legacy.id');assert.deepEqual(commit.operations[0].value.old,{__cloudTransform:'delete'});assert.deepEqual(commit.operations[0].value.count,{__cloudTransform:'increment',by:1});
    const previousCommits=calls.filter(call=>call.action==='commit').length;
    await assert.rejects(api.runTransaction(db,async tx=>{await tx.get(api.doc(db,`${root}/students/legacy.id`));await tx.get(api.doc(db,`${root}/scorebooks/fixture`));}),/chưa chuyển/);
    assert.equal(calls.filter(call=>call.action==='commit').length,previousCommits);
    const count=await api.getCountFromServer(source);assert.equal(count.data().count,1);
    let release;globalThis.fetch=async()=>({ok:true,json:()=>new Promise(resolve=>{release=resolve;})});
    const pending=api.getDocs(source);await new Promise(resolve=>setImmediate(resolve));page.sessionStorage.removeItem('khl-admin-server-session-v1');release({records:[row],nextCursor:null,revision,storage:'cloudflare-d1'});
    await assert.rejects(pending,{name:'AbortError'});
  }finally{globalThis.window=previous.window;globalThis.fetch=previous.fetch;page.close();await deleteApp(app);await rm(dir,{recursive:true,force:true});}
});

test('attendance and leave saves refresh only their feeds and concurrent reads retain the roster',async()=>{
  const dir=await mkdtemp(resolve('node_modules/.core-refresh-'));
  const page=new JSDOM('',{url:'https://fixture.test/',pretendToBeVisual:true}).window;
  const previous={window:globalThis.window,document:globalThis.document,fetch:globalThis.fetch};
  globalThis.window=page;globalThis.document=page.document;
  const app=initializeApp({projectId:'synthetic-fixture'},`core-refresh-${Date.now()}`);
  const stops=[],timers=[];page.setInterval=callback=>{timers.push(callback);return timers.length;};page.clearInterval=()=>{};
  const flush=async()=>{for(let i=0;i<30;i++)await new Promise(resolve=>setImmediate(resolve));};
  try{
    const output=join(dir,'client.mjs');
    await build({stdin:{contents:"export * from './coreFirestore.js'; export {requestCoreData} from './cloudCore.js';",resolveDir:resolve('src/services')},outfile:output,bundle:true,platform:'node',format:'esm',packages:'external',define:{'import.meta.env.VITE_CLOUD_CORE_ENABLED':'"true"'},tsconfigRaw:{}});
    const api=await import(pathToFileURL(output)),db=getFirestore(app),root='artifacts/synthetic/public/data';
    page.sessionStorage.setItem('khl-admin-server-session-v1','fixture-admin');
    const calls=[],snapshots={students:[],class_attendance:[],student_leave_requests:[]},errors=[];
    let revision=1,conflicts=0,alwaysConflict=false,rosterName='Fixture';
    globalThis.fetch=async(_url,options)=>{
      const body=JSON.parse(options.body);calls.push(body);
      if(body.action==='read' && body.collection==='students' && (alwaysConflict || conflicts-->0))return Response.json({error:'Dữ liệu đang thay đổi.'},{status:409});
      if(['saveAttendance','reviewLeaveRequest','submitLeaveRequest','commit'].includes(body.action))revision++;
      return Response.json({storage:'cloudflare-d1',revision,...(body.action==='read'?{records:[{id:'fixture',fullName:body.collection==='students'?rosterName:undefined,value:body.collection==='students'?0:revision}],nextCursor:null}:{})});
    };
    for(const name of Object.keys(snapshots))stops.push(api.onSnapshot(api.collection(db,`${root}/${name}`),value=>snapshots[name].push(value),error=>errors.push(error)));
    await flush();assert.equal(snapshots.students.length,1);
    const rosterReads=()=>calls.filter(call=>call.action==='read' && call.collection==='students').length;
    const initialReads=rosterReads();
    await api.requestCoreData('saveAttendance',{});await flush();
    assert.equal(rosterReads(),initialReads,'attendance does not reload the roster');
    assert.equal(snapshots.class_attendance.length,2);assert.equal(snapshots.student_leave_requests.length,1);
    await api.requestCoreData('reviewLeaveRequest',{});await flush();
    assert.equal(rosterReads(),initialReads,'leave approval does not reload the roster');
    assert.equal(snapshots.class_attendance.length,3);assert.equal(snapshots.student_leave_requests.length,2);
    conflicts=1;timers.forEach(callback=>callback());await flush();
    assert.equal(rosterReads(),initialReads+2,'a conflicting roster read restarts automatically');
    assert.equal(snapshots.students.length,1,'unchanged roster is not republished on global revision changes');
    alwaysConflict=true;revision++;timers.forEach(callback=>callback());await flush();
    assert.equal(errors.length,0,'temporary conflicts never clear a confirmed roster');assert.equal(snapshots.students.length,1);
    alwaysConflict=false;rosterName='Updated';timers.forEach(callback=>callback());await flush();
    assert.equal(snapshots.students.at(-1).docs[0].data().fullName,'Updated','poll recovers and still delivers remote profile changes');
    const before=rosterReads();
    await api.requestCoreData('commit',{operations:[{collection:'students'}]});await flush();
    assert.equal(rosterReads(),before+1,'profile commits still refresh the roster immediately');
    stops.forEach(stop=>stop());stops.length=0;
    const afterStop=calls.length;page.dispatchEvent(new page.Event('cloud-core-updated'));await flush();assert.equal(calls.length,afterStop);
    // A conflicting second page discards page one and starts again.
    let readNumber=0;
    globalThis.fetch=async(_url,options)=>{
      const body=JSON.parse(options.body);readNumber++;
      if(readNumber===2)return Response.json({error:'Dữ liệu đang thay đổi.'},{status:409});
      return Response.json({storage:'cloudflare-d1',revision:readNumber===1?1:2,records:[{id:body.after?'second':readNumber===1?'stale':'fresh'}],nextCursor:body.after?null:'page-two'});
    };
    const pages=await api.getDocs(api.collection(db,`${root}/students`));
    assert.deepEqual(pages.docs.map(item=>item.id),['fresh','second']);
    alwaysConflict=true;globalThis.fetch=async()=>Response.json({error:'Dữ liệu đang thay đổi.'},{status:409});
    await assert.rejects(api.getDocs(api.collection(db,`${root}/students`)),{status:409},'an initial load still reports exhausted retries');
  }finally{
    stops.forEach(stop=>stop());globalThis.window=previous.window;globalThis.document=previous.document;globalThis.fetch=previous.fetch;
    page.close();await deleteApp(app);await rm(dir,{recursive:true,force:true});
  }
});
