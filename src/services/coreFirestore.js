import * as firebase from 'firebase/firestore';
import { CLOUD_CORE_ENABLED,CLOUD_CORE_COLLECTIONS,getCoreSession,requestCoreData } from './cloudCore';
export * from 'firebase/firestore';

// Keep public reference objects compatible with existing screens. Moved records
// use the D1 API; other collections retain their existing implementation.
const constraints=new WeakMap(),queries=new WeakMap(),fields=new WeakMap();
const legacy=Symbol('legacy-transaction'),retry=Symbol('retry-transaction');
const scope=ref=>{
  if(queries.has(ref))return queries.get(ref).target;
  const parts=String(ref?.path || '').split('/');
  if(!CLOUD_CORE_ENABLED || parts.length<5 || parts[0]!=='artifacts' || parts[2]!=='public' || parts[3]!=='data' || !CLOUD_CORE_COLLECTIONS.has(parts[4]))return null;
  if(parts[4]==='settings' && (parts.length!==6 || parts[5]!=='global'))return null;
  if(parts.length>6)throw new Error('Danh mục con này chưa chuyển sang Cloudflare.');
  return {collection:parts[4],...(parts[5]?{id:parts[5]}:{})};
};
const serialize=value=>{
  if(value && typeof value==='object'){
    if(fields.has(value))return fields.get(value);
    if(Array.isArray(value))return value.map(serialize);
    return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,serialize(item)]));
  }
  return value;
};
const fieldName=value=>typeof value==='string'?value:value?.isEqual?.(firebase.documentId())?'__name__':null;
export const collection=(...args)=>firebase.collection(...args);
export const doc=(...args)=>firebase.doc(...args);
export function where(field,op,value){const ref=firebase.where(field,op,value);constraints.set(ref,{type:'where',field:fieldName(field),op,value});return ref;}
export function limit(value){const ref=firebase.limit(value);constraints.set(ref,{type:'limit',value});return ref;}
export function orderBy(field,direction='asc'){const ref=firebase.orderBy(field,direction);constraints.set(ref,{type:'order',field:fieldName(field),direction});return ref;}
export function query(ref,...items){const result=firebase.query(ref,...items);const target=scope(ref);if(target)queries.set(result,{target,base:queries.get(ref)?.base || ref,items:[...(queries.get(ref)?.items || []),...items.map(item=>constraints.get(item) || {type:'unsupported'})]});return result;}
const metadata={hasPendingWrites:false,fromCache:false};
const documentSnapshot=(ref,row,revision)=>({id:ref.id,ref,metadata,revision,exists:()=>Boolean(row),data:()=>row?Object.fromEntries(Object.entries(row).filter(([key])=>key!=='id')):undefined});
async function read(ref,{signal,expectedSession=getCoreSession(),attempt=0}={}){
  try{return await readOnce(ref,{signal,expectedSession});}
  catch(error){
    // Restart the entire read so records from different revisions never mix.
    if(error.status===409 && attempt<3 && !signal?.aborted)return read(ref,{signal,expectedSession,attempt:attempt+1});
    throw error;
  }
}
async function readOnce(ref,{signal,expectedSession}={}){
  const target=scope(ref),items=queries.get(ref)?.items || [];
  if(items.some(item=>item.type==='unsupported' || (item.type==='where' || item.type==='order') && !item.field))throw new Error('Điều kiện truy vấn hồ sơ chưa được hỗ trợ.');
  const filters=items.filter(item=>item.type==='where').map(({field,op,value})=>({field,op,value}));
  let records=[],after='',revision;
  for(;;){
    const data=await requestCoreData('read',{...target,filters,after},{signal,expectedSession});
    if(revision!==undefined && revision!==data.revision)throw Object.assign(new Error('Dữ liệu vừa thay đổi trong khi tải. Hãy tải lại.'),{status:409});
    if(!Array.isArray(data.records))throw new Error('Máy chủ chưa trả đủ hồ sơ.');
    revision=data.revision;records.push(...data.records);
    if(!data.nextCursor)break;
    if(data.nextCursor===after || records.length>20000)throw new Error('Chưa tải đầy đủ danh sách hồ sơ.');
    after=data.nextCursor;
  }
  if(target.id)return documentSnapshot(ref,records.find(row=>row.id===target.id),revision);
  const orders=items.filter(item=>item.type==='order');
  if(orders.length)records.sort((a,b)=>{for(const {field,direction} of orders){const x=field==='__name__'?a.id:a[field],y=field==='__name__'?b.id:b[field];if(x===y)continue;if(x==null || y==null)return (x==null?-1:1)*(direction==='desc'?-1:1);return (x<y?-1:1)*(direction==='desc'?-1:1);}return a.id.localeCompare(b.id);});
  const maximum=[...items].reverse().find(item=>item.type==='limit')?.value;
  if(maximum!==undefined)records=records.slice(0,maximum);
  const docs=records.map(row=>documentSnapshot(firebase.doc(queries.get(ref)?.base || ref,row.id),row,revision));
  return {docs,size:docs.length,empty:!docs.length,metadata,revision,forEach:callback=>docs.forEach(callback)};
}
export const getDocFromServer=ref=>scope(ref)?read(ref):firebase.getDocFromServer(ref);
export const getDoc=ref=>scope(ref)?read(ref):firebase.getDoc(ref);
export const getDocsFromServer=ref=>scope(ref)?read(ref):firebase.getDocsFromServer(ref);
export const getDocs=ref=>scope(ref)?read(ref):firebase.getDocs(ref);
export const getCountFromServer=async ref=>{if(!scope(ref))return firebase.getCountFromServer(ref);const snapshot=await read(ref);return {data:()=>({count:snapshot.size})};};
// One tab needs only one revision check, regardless of the number of open feeds.
const coreListeners = new Set();
let stopCorePolling;

function observeCoreStatus(listener) {
  coreListeners.add(listener);
  if (!stopCorePolling) {
    const controller = new AbortController();
    let busy = false;
    const poll = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      let state, error;
      try {
        state = await requestCoreData('status', {}, { signal: controller.signal });
      } catch (problem) {
        error = problem;
      } finally {
        busy = false;
      }
      if (controller.signal.aborted) return;
      for (const notify of coreListeners) notify(state, error);
    };
    const timer = window.setInterval(poll, 30000);
    document.addEventListener('visibilitychange', poll);
    stopCorePolling = () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }
  return () => {
    coreListeners.delete(listener);
    if (coreListeners.size > 0) return;
    stopCorePolling();
    stopCorePolling = undefined;
  };
}

export function onSnapshot(ref, ...args) {
  const target = scope(ref);
  if (!target) return firebase.onSnapshot(ref, ...args);
  const observer = args.find(item => typeof item === 'function' || typeof item?.next === 'function');
  const next = typeof observer === 'function' ? observer : value => observer.next(value);
  const onError = typeof observer === 'function'
    ? args.slice(args.indexOf(observer) + 1).find(item => typeof item === 'function')
    : problem => observer?.error?.(problem);
  const controller = new AbortController();
  let busy = false, needsRead = true, lastRevision, lastSession, lastContent;

  const handleError = problem => {
    if (controller.signal.aborted || problem.name === 'AbortError') return;
    lastRevision = undefined;
    const transient = problem instanceof TypeError || problem.name === 'TimeoutError' || [409, 429, 500, 502, 503, 504].includes(problem.status);
    if (lastContent !== undefined && transient) return;
    lastContent = undefined;
    onError?.(problem);
  };

  const refresh = async () => {
    if (controller.signal.aborted || document.visibilityState === 'hidden' || busy) return;
    busy = true;
    needsRead = false;
    const expectedSession = getCoreSession();
    const sessionKey = JSON.stringify(expectedSession);
    try {
      const result = await read(ref, { signal: controller.signal, expectedSession });
      if (controller.signal.aborted || sessionKey !== JSON.stringify(getCoreSession())) return;
      const content = JSON.stringify(result.docs ? result.docs.map(item => [item.id, item.data()]) : [result.id, result.data()]);
      const changed = lastContent !== content || lastSession !== sessionKey;
      lastRevision = result.revision;
      lastSession = sessionKey;
      lastContent = content;
      if (changed) next(result);
    } catch (problem) {
      handleError(problem);
    } finally {
      busy = false;
      if (needsRead && !controller.signal.aborted) void refresh();
    }
  };
  const stopPolling = observeCoreStatus((state, error) => {
    if (error) {
      if (!busy) handleError(error);
      return;
    }
    if (needsRead || state.revision !== lastRevision || lastSession !== JSON.stringify(getCoreSession())) void refresh();
  });
  const changed = event => {
    const collections = event.detail?.collections;
    if (Array.isArray(collections) && !collections.includes(target.collection)) return;
    needsRead = true;
    void refresh();
  };
  window.addEventListener('cloud-core-updated', changed);
  window.addEventListener('profile-intake-updated', changed);
  void refresh();
  return () => {
    controller.abort();
    stopPolling();
    window.removeEventListener('cloud-core-updated', changed);
    window.removeEventListener('profile-intake-updated', changed);
  };
}
export async function runTransaction(db,callback,options){
  if(!CLOUD_CORE_ENABLED)return firebase.runTransaction(db,callback,options);
  for(let attempt=0;attempt<5;attempt++){
    let mode,revision;const operations=[];
    const tx={
      async get(ref){
        if(!scope(ref)){if(mode==='core')throw new Error('Giao dịch liên quan dữ liệu chưa chuyển. Chưa ghi thay đổi.');throw legacy;}
        if(operations.length)throw new Error('Giao dịch phải đọc trước khi ghi.');mode='core';
        const result=await read(ref);if(revision!==undefined && revision!==result.revision)throw retry;revision=result.revision;return result;
      },
      set(ref,value,writeOptions){if(!scope(ref)){if(mode==='core')throw new Error('Không thể ghi giao dịch qua hai nguồn dữ liệu.');throw legacy;}mode='core';operations.push({...scope(ref),type:'set',value:serialize(value),...(writeOptions?{options:writeOptions}:{})});return tx;},
      delete(ref){if(!scope(ref)){if(mode==='core')throw new Error('Không thể ghi giao dịch qua hai nguồn dữ liệu.');throw legacy;}mode='core';operations.push({...scope(ref),type:'delete'});return tx;}
    };
    try{
      const result=await callback(tx);if(!operations.length)return result;
      if(revision===undefined)revision=(await requestCoreData('status')).revision;
      await requestCoreData('commit',{expectedRevision:revision,operations});return result;
    }catch(error){if(error===legacy)return firebase.runTransaction(db,callback,options);if((error===retry || error.status===409) && attempt<4)continue;throw error;}
  }
}
export async function setDoc(ref,value,options){if(!scope(ref))return firebase.setDoc(ref,value,options);return runTransaction(null,async tx=>{await tx.get(ref);tx.set(ref,value,options);});}
export async function deleteDoc(ref){if(!scope(ref))return firebase.deleteDoc(ref);return runTransaction(null,async tx=>{await tx.get(ref);tx.delete(ref);});}
export async function updateDoc(ref,patch){if(!scope(ref))return firebase.updateDoc(ref,patch);return runTransaction(null,async tx=>{const before=await tx.get(ref);if(!before.exists())throw new Error('Không tìm thấy hồ sơ.');tx.set(ref,{...before.data(),...patch});});}
export async function addDoc(ref,value){if(!scope(ref))return firebase.addDoc(ref,value);const target=doc(ref);await setDoc(target,value);return target;}
export function writeBatch(db){
  if(!CLOUD_CORE_ENABLED)return firebase.writeBatch(db);
  const pending=[];const batch={set:(ref,value,options)=>{pending.push({ref,value,options,type:'set'});return batch;},delete:ref=>{pending.push({ref,type:'delete'});return batch;},update:(ref,value)=>{pending.push({ref,value,type:'update'});return batch;},async commit(){
    if(!pending.some(item=>scope(item.ref))){const original=firebase.writeBatch(db);for(const item of pending)original[item.type](item.ref,...(item.type==='delete'?[]:[item.value,...(item.options?[item.options]:[])]));return original.commit();}
    if(pending.some(item=>!scope(item.ref)))throw new Error('Không thể ghi lô qua hai nguồn dữ liệu. Chưa lưu thay đổi.');
    return runTransaction(db,async tx=>{const current=await Promise.all(pending.map(item=>tx.get(item.ref)));pending.forEach((item,index)=>{if(item.type==='delete')tx.delete(item.ref);else if(item.type==='update'){if(!current[index].exists())throw new Error('Không tìm thấy hồ sơ.');tx.set(item.ref,{...current[index].data(),...item.value});}else tx.set(item.ref,item.value,item.options);});});
  }};return batch;
}
export function deleteField(){const value=firebase.deleteField();fields.set(value,{__cloudTransform:'delete'});return value;}
export function serverTimestamp(){const value=firebase.serverTimestamp();fields.set(value,{__cloudTransform:'timestamp'});return value;}
export function increment(by){const value=firebase.increment(by);fields.set(value,{__cloudTransform:'increment',by});return value;}
