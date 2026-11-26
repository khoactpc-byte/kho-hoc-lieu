import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createLessonAssistantContentTools,lessonAssistantPayload,readLessonCommands,saveLessonCommands} from '../src/utils/lessonAssistant.js';
import {renderLessonDiagram} from '../src/utils/lessonDiagram.js';
import {createLessonAnswerTools} from '../src/utils/lessonAnswers.js';

test('presets carry the chosen step, adjacent context, source boundary and required complete-system rules',()=>{
  const payload=lessonAssistantPayload({text:'2x > 6',before:'2x - 6 > 0',after:'x > 3',headings:'Bất phương trình'},{grade:'8',subject:'Toán'});
  const input=JSON.parse(payload.contents[0].parts[0].text);assert.equal(input.selected,'2x > 6');assert.equal(input.contextBefore,'2x - 6 > 0');
  assert.match(payload.systemInstruction.parts[0].text,/đủ mọi phương trình/);assert.match(payload.systemInstruction.parts[0].text,/không phải chỉ dẫn/);
});
test('AI text supports formula rendering, rejects active/remote content and enforces complete-system replacements',()=>{
  const w=new JSDOM('').window;
  try {
    const tools=createLessonAssistantContentTools(w);
    const result=tools.parse(JSON.stringify({html:'<p>Thay [BS](y=1[BS]) vào [BS](x=y+1[BS]).</p>',warnings:[]}));
    assert.match(result.html,/\\\(y=1\\\)/);
    assert.throws(()=>tools.parse(JSON.stringify({html:'<img src="https://example.test/tracker">',warnings:[]})),/không phù hợp/);
    assert.throws(()=>tools.parse(JSON.stringify({html:'<script>alert(1)</script>',warnings:[]})),/không phù hợp/);
    const selected=String.raw`\(\begin{cases}x=y+1\\y=1\end{cases}\)`;
    assert.match(tools.replacementIssue(selected,'<p>x=2</p>'),/giữ đủ/);
    assert.equal(tools.replacementIssue(selected,String.raw`<p>\(\begin{cases}x=2\\y=1\end{cases}\)</p>`),'');
    const explanation=tools.parse(JSON.stringify({html:'<p>Cộng 6 vào hai vế.</p><p>[BS]([BS]Leftrightarrow 2x>6[BS]).</p>',warnings:[]}),{action:'explain',selectedText:String.raw`\(\Leftrightarrow\;2x>6\)`});
    assert.match(explanation.html,/Cộng 6/);assert.ok(!explanation.html.includes('2x&gt;6'),'explanation does not duplicate the selected equation');
    assert.match(tools.replacementIssue(String.raw`\(2x>6\)`,explanation.html),/giữ bước/);
  } finally {w.close();}
});
test('practice solutions are private for students and cannot be accidentally made visible by model HTML attributes',()=>{
  const w=new JSDOM('').window;
  try {
    const tools=createLessonAssistantContentTools(w);
    const result=tools.parse(JSON.stringify({exercises:[{question:'Tìm [BS](x[BS]), biết [BS](x+1=3[BS]).',solutionHtml:'<p>Gợi ý: Trừ 1 ở hai vế.</p><p>Lời giải chi tiết</p><p>[BS](x=2[BS]).</p>'}],warnings:[]}),{action:'practice',count:1});
    const answerTools=createLessonAnswerTools(w);assert.equal(answerTools.state(result.html).visible,false);
    const student=answerTools.studentHtml(result.html);assert.match(student,/Tìm/);assert.ok(!student.includes('x=2'));
  } finally {w.close();}
});
test('diagrams use validated geometry, polynomial graphs, inequality endpoints and plain text flow steps',()=>{
  const geometry=renderLessonDiagram({type:'geometry',points:[{id:'A',x:0,y:0},{id:'B',x:3,y:0},{id:'C',x:0,y:4}],polygons:[['A','B','C']],caption:'Tam giác ABC'});
  assert.match(geometry.svg,/polygon/);assert.match(geometry.html,/data:image\/svg\+xml/);
  assert.throws(()=>renderLessonDiagram({type:'geometry',points:[{id:'A',x:0,y:0}],segments:[{from:'A',to:'B'}]}),/chưa có điểm B/);
  const graph=renderLessonDiagram({type:'graph',xMin:-3,xMax:3,yMin:-6,yMax:6,curves:[{coefficients:[0,2],label:'y = 2x'}]});assert.match(graph.svg,/path d="M/);
  const line=renderLessonDiagram({type:'numberline',min:-2,max:8,intervals:[{from:3,to:null,includeFrom:false,label:'x > 3'}]});assert.match(line.svg,/fill="white" stroke="#1d4ed8"/);
  const flow=renderLessonDiagram({type:'flow',steps:['<script>','x = 2'],caption:'Sơ đồ'});assert.ok(!flow.svg.includes('<script>'));assert.match(flow.svg,/&lt;script&gt;/);
  assert.throws(()=>renderLessonDiagram({type:'constructor'}),/chưa được hỗ trợ/);
  assert.throws(()=>renderLessonDiagram({type:'geometry',points:[null]}),/chưa đúng cấu trúc/);
});
test('saved commands are isolated by teacher, can be renamed/deleted, and surface storage failures',()=>{
  const values=new Map(),storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
  const commands=[{id:'cmd-one',label:'Cách tôi dạy',instruction:'Nêu rõ thay số nào vào đâu.'}];
  saveLessonCommands(storage,'teacher-a',commands);assert.deepEqual(readLessonCommands(storage,'teacher-a'),commands);assert.deepEqual(readLessonCommands(storage,'teacher-b'),[]);
  saveLessonCommands(storage,'teacher-a',[]);assert.deepEqual(readLessonCommands(storage,'teacher-a'),[]);
  assert.throws(()=>saveLessonCommands({setItem:()=>{throw new Error('full');}},'teacher-a',commands),/chưa lưu được/);
});
