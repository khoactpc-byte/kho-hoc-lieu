import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {buildTeacherCredentialRows,buildTeacherCredentialWorkbook,downloadTeacherCredentials,reconcileIssuedTeacherPasswords,teacherAccountRevision} from '../src/utils/teacherAccountExport.js';

const accounts=[{id:'teacher-1',username:'gv_mau',fullName:'Giáo viên minh họa',schoolCode:'NAN',grades:['6','9'],subjects:['Toán','Chủ nhiệm'],isActive:true,updatedAt:1,passwordHash:'NEVER_EXPORT_HASH',salt:'NEVER_EXPORT_SALT'}];
function storedZipEntries(buffer) {
  const bytes=new Uint8Array(buffer),view=new DataView(buffer),decoder=new TextDecoder(),files=new Map();let offset=0;
  while(view.getUint32(offset,true)===0x04034b50) {
    const length=view.getUint32(offset+18,true),nameLength=view.getUint16(offset+26,true),extra=view.getUint16(offset+28,true),start=offset+30+nameLength+extra;
    files.set(decoder.decode(bytes.slice(offset+30,offset+30+nameLength)),decoder.decode(bytes.slice(start,start+length)));offset=start+length;
  }
  assert.equal(view.getUint32(offset,true),0x02014b50);
  return files;
}

test('Excel exports exact password strings, leading zeros, Vietnamese and formula-like values as text without private server fields',async()=>{
  const w=new JSDOM('').window;
  try {
    for(const password of ['001234','=1+1','+SUM(A1:A2)',' Mật khẩu <&> 🔒 ']) {
      const blob=buildTeacherCredentialWorkbook(accounts,{'teacher-1':password});
      assert.equal(blob.type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      const files=storedZipEntries(await blob.arrayBuffer());assert.equal(files.size,6);
      const doc=new w.DOMParser().parseFromString(files.get('xl/worksheets/sheet1.xml'),'application/xml');assert.equal(doc.querySelector('parsererror'),null);
      assert.equal(doc.querySelector('c[r="D2"] t').textContent,password);assert.equal(doc.querySelector('c[r="D2"]').getAttribute('t'),'inlineStr');assert.equal(doc.querySelector('f'),null);
      assert.equal(doc.querySelector('c[r="B2"] t').textContent,accounts[0].fullName);
      assert.equal(doc.querySelector('pane').getAttribute('state'),'frozen');assert.ok(doc.querySelector('autoFilter'));
      assert.ok(![...files.values()].join('').includes('NEVER_EXPORT'));
      for(const [name,source] of files){assert.equal(new w.DOMParser().parseFromString(source,'application/xml').querySelector('parsererror'),null,name);}
    }
    assert.throws(()=>buildTeacherCredentialRows(accounts,{}),/Chưa nhập mật khẩu/);
    assert.throws(()=>buildTeacherCredentialRows([],{}),/Chọn ít nhất/);
    assert.throws(()=>buildTeacherCredentialWorkbook(accounts,{'teacher-1':'abc\u0000def'}),/ký tự/);
  } finally {w.close();}
});

test('passwords issued in memory are invalidated after external changes or account removal',()=>{
  const cache=new Map([['gv_mau',{password:'LOCAL_TEST',revision:null}]]);
  const ready=reconcileIssuedTeacherPasswords(cache,accounts);assert.equal(ready.get('gv_mau').revision,teacherAccountRevision(accounts[0]));
  assert.equal(reconcileIssuedTeacherPasswords(ready,accounts).get('gv_mau').password,'LOCAL_TEST');
  assert.equal(reconcileIssuedTeacherPasswords(ready,[{...accounts[0],updatedAt:2}]).size,0);
  assert.equal(reconcileIssuedTeacherPasswords(ready,[]).size,0);
});

test('download is local, uses the Vietnam date and releases its temporary link',()=>{
  const w=new JSDOM('',{url:'http://localhost'}).window,urls=[],downloads=[];
  w.HTMLAnchorElement.prototype.click=function(){downloads.push({name:this.download,url:this.href});};
  try {
    downloadTeacherCredentials(accounts,{'teacher-1':'LOCAL_TEST'},{documentObject:w.document,urlObject:{createObjectURL:blob=>{urls.push(blob);return 'blob:test';},revokeObjectURL:()=>{}},now:new Date('2026-10-19T18:00:00Z')});
    assert.equal(urls.length,1);assert.deepEqual(downloads,[{name:'danh-sach-mat-khau-giao-vien-2026-10-20.xlsx',url:'blob:test'}]);assert.equal(w.document.querySelector('a'),null);
    assert.equal(w.localStorage?.length||0,0);
  } finally {w.close();}
});
