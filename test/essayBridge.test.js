import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync('apps-script/code_hoclieu.gs', 'utf8');
function server() {
  const output = value => ({ value, setMimeType() { return this; } });
  const context = vm.createContext({ ContentService: { createTextOutput: output, MimeType: { JSON: 'json' } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => key === 'APP_IDENTITY_BRIDGE_TOKEN' ? 'bridge-fixture' : '' }) } });
  vm.runInContext(source, context); return context;
}
test('server-only essay bridge never accepts public client credentials as staff authority', () => {
  const s = server(); assert.throws(() => s.handleGradeQueuedEssay_({}), /Không có quyền máy chủ/);
  assert.throws(() => s.handleDeliverEssayFeedback_({}), /Không có quyền máy chủ/);
  assert.throws(() => s.getEssaySubmissionFile_({}), /Không có quyền máy chủ/);
});

test('file preview only reads bounded chunks of an approved submission file',()=>{
  const s=server();let name='[NAN]_[2026-2027]_[K6]_[Toán]_[B1]_work.pdf',folder=s.APPKHOBAI_STUDENT_SUBMISSION_FOLDER_ID,reads=0;
  s.DriveApp={getFileById:()=>({getName:()=>name,isTrashed:()=>false,getMimeType:()=> 'application/pdf',getSize:()=>4,getBlob:()=>({getBytes:()=>{reads++;return [1,2,3,4];}}),getId:()=> 'file',getParents:()=>{let left=true;return {hasNext:()=>left,next:()=>{left=false;return {getId:()=>folder};}};}})};
  s.Utilities={base64Encode:bytes=>Buffer.from(bytes).toString('base64')};
  const payload={identityBridgeToken:'bridge-fixture',fileId:'file',schoolCode:'NAN',schoolYear:'2026-2027',grade:'6',subject:'Toán',offset:0};
  const result=JSON.parse(s.getEssaySubmissionFile_(payload).value);assert.equal(result.base64,'AQIDBA==');assert.equal(result.size,4);
  assert.throws(()=>s.getEssaySubmissionFile_({...payload,offset:1}),/Vị trí/);
  name='[TQK]_[2026-2027]_[K6]_[Toán]_[B1]_work.pdf';assert.throws(()=>s.getEssaySubmissionFile_(payload),/phạm vi/);
  folder='other-folder';assert.throws(()=>s.getEssaySubmissionFile_(payload),/phạm vi/);assert.equal(reads,1);
});
test('grading validates folder, campus, year, class and subject before forwarding to existing model/key fallback', () => {
  const s = server(); let called = false;
  const data = { identityBridgeToken: 'bridge-fixture', fileId:'file', schoolCode:'NAN', schoolYear:'2026-2027', grade:'6', subject:'Toán' };
  let fileName='[NAN]_[2026-2027]_[K6]_[Toán]_[B1]_work.pdf';
  s.DriveApp={getFileById:()=>({getName:()=>fileName,getParents:()=>{let left=true;return{hasNext:()=>left,next:()=>{left=false;return{getId:()=>s.APPKHOBAI_STUDENT_SUBMISSION_FOLDER_ID};}};}})};
  s.handleAskAI_=request=>{ called = request.mode === 'gradeStudentWork';return 'draft'; };
  assert.equal(s.handleGradeQueuedEssay_(data),'draft'); assert.equal(called,true);
  fileName='[TQK]_[2026-2027]_[K6]_[Toán]_[B1]_work.pdf'; assert.throws(()=>s.handleGradeQueuedEssay_(data),/không khớp/);
});
test('approved feedback bridge is idempotent and keeps formula-like input literal', () => {
  const s=server(), rows=[];let flushed=false;
  s.LockService={getScriptLock:()=>({waitLock(){},releaseLock(){assert.equal(flushed,true);}})};s.SpreadsheetApp={flush(){flushed=true;}};
  s.getStudentMailboxSheet_=()=>({getLastRow:()=>rows.length+1,getRange:()=>({getValues:()=>rows.map(r=>[r[0]])}),appendRow:r=>rows.push(r)});s.appendAuditLog_=()=>{};
  const data={identityBridgeToken:'bridge-fixture',messageId:'essay-'+'a'.repeat(64),recipientValue:'HS0001',schoolYear:'2026-2027',title:'=2+2',body:'=IMPORTDATA("url")',sender:'GV'};
  s.handleDeliverEssayFeedback_(data);s.handleDeliverEssayFeedback_(data);assert.equal(rows.length,1);assert.equal(rows[0][4],'HS0001');assert.equal(rows[0][7],"'=2+2");
});

test('ordinary grading files use inline bytes without uploads, with bounded thinking per model', () => {
  const s = server(), requests = [];
  s.getGeminiKeyCandidates_ = () => [{ apiKey: 'fixture' }];
  s.markGeminiKeyUsed_ = () => {}; s.Utilities = { base64Encode: bytes => Buffer.from(bytes).toString('base64') };
  s.uploadGeminiFile_ = () => { throw new Error('unexpected upload'); };
  s.callGeminiPayload_ = (payload, model) => { requests.push([payload, model]); return { candidates: [{ content: { parts: [{ text: 'Chưa đủ căn cứ để cho điểm' }] } }] }; };
  const prepared = { name: 'fixture.png', mimeType: 'image/png', bytes: [1, 2, 3] };
  for (const model of ['gemini-3.5-flash-lite', 'gemini-2.5-flash']) {
    const result = s.callGeminiWithFileFallback_('Đáp án và biểu điểm', prepared, [model], 'gradeStudentWork', { mode: 'gradeStudentWork' });
    assert.match(result.result, /Chưa đủ căn cứ/);
    const payload = requests.at(-1)[0]; assert.equal(payload.contents[0].parts[1].inline_data.data, 'AQID');
    assert.equal(payload.generationConfig.thinkingConfig[model.includes('2.5') ? 'thinkingBudget' : 'thinkingLevel'], model.includes('2.5') ? 1024 : 'low');
    assert.match(payload.systemInstruction.parts[0].text, /không tự thay đáp án/);
    assert.match(payload.systemInstruction.parts[0].text, /Không có biểu điểm thì nhận xét bài ôn tập/);
  }
  assert.equal(s.getGeminiModelOrder_('', null, { mode: 'gradeStudentWork' })[0], 'gemini-3.5-flash-lite');
  assert.equal(s.getGeminiModelOrder_('', null, {})[0], 'gemini-3.8-flash');
});

test('uploaded PDFs wait for processing and failed files never reach generation', () => {
  const s = server(); let polls = 0;
  s.Utilities = { sleep: () => {} };
  s.UrlFetchApp = { fetch: () => { polls++; return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ name: 'files/fixture', state: 'ACTIVE', uri: 'fixture' }) }; } };
  assert.equal(s.waitForGeminiFile_({ name: 'files/fixture', state: 'PROCESSING' }, 'fixture').state, 'ACTIVE'); assert.equal(polls, 1);
  assert.throws(() => s.waitForGeminiFile_({ state: 'FAILED' }, 'fixture'), /không đọc/);
});
