import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React,{act} from 'react';
import { JSDOM } from 'jsdom';

test('failed route chunks display a recovery action instead of a blank app',async()=>{
  const dir=await mkdtemp(resolve('node_modules/.route-boundary-')),page=new JSDOM('<div id="root"></div>');
  const keys=['window','document','IS_REACT_ACT_ENVIRONMENT'],before=Object.fromEntries(keys.map(k=>[k,globalThis[k]]));
  Object.assign(globalThis,{window:page.window,document:page.window.document,IS_REACT_ACT_ENVIRONMENT:true});
  const document = page.window.document; let root;const original=console.error;console.error=()=>{};
  try {
    const outfile=join(dir,'boundary.mjs');await build({entryPoints:[resolve('src/components/PageLoadBoundary.jsx')],outfile,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
    const Boundary=(await import(pathToFileURL(outfile))).default,{createRoot}=await import('react-dom/client');root=createRoot(document.getElementById('root'));
    const Unavailable=React.lazy(()=>Promise.reject(new Error('Failed to fetch dynamically imported module')));
    await act(async()=>root.render(React.createElement(Boundary,{key:'app'},React.createElement(React.Suspense,{fallback:'Đang mở'},React.createElement(Unavailable)))));
    assert.match(document.querySelector('[role="alert"]').textContent,/Chưa mở được trang/);assert.equal(document.querySelector('button').textContent,'Tải lại trang');
    await act(async()=>root.render(React.createElement(Boundary,{key:'registration'},React.createElement('p',null,'Trang đăng ký'))));assert.equal(document.querySelector('[role="alert"]'),null);assert.match(document.body.textContent,/Trang đăng ký/);
  } finally {if(root)await act(async()=>root.unmount());console.error=original;for(const k of keys){if(before[k]===undefined)delete globalThis[k];else globalThis[k]=before[k];}page.window.close();await rm(dir,{recursive:true,force:true});}
});
