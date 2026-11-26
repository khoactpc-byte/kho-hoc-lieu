import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { openLessonWord, sliceLessonWord } from '../src/services/lessonWordFile.js';
import { wordIndexPayload, wordWeekPayload, wordFigureImages } from '../src/utils/lessonWordImport.js';
import { createPdfLessonTools, parsePdfWeek } from '../src/utils/lessonPdfImport.js';
import { createLessonPdfImportService } from '../src/services/lessonPdfImport.js';
import { lessonWordFixture, wordImage } from './fixtures/lessonWordFixture.js';
const context = { grade:'7',subject:'Toán',schoolCode:'NAN',schoolYear:'2026-2027',authorId:'teacher' };
test('DOCX preserves native formulas, table cells and embedded images, splits logical weeks and resolves exact original figures', async () => {
  const window = new JSDOM('').window;
  try {
    const word = await openLessonWord(lessonWordFixture(), window);
    assert.equal(word.kind,'docx'); assert.equal(word.pageCount,2);
    assert.match(word.sections[0].html,/\\frac\{1\}\{2\}/); assert.match(word.sections[0].html,/\{x\}\^\{2\}/);
    assert.match(word.sections[0].html,/<table>/); assert.match(word.sections[0].html,/Dữ liệu 2/);
    assert.equal(word.images['word-image-1'],'data:image/png;base64,'+wordImage);
    const index = wordIndexPayload(word,context,window), range=sliceLessonWord(word,1,1), row={week:1,title:'Số hữu tỉ',startPage:1,endPage:1};
    assert.match(index.contents[0].parts[0].text,/PHẦN 2/); assert.equal(index.contents[0].parts.some(part=>part.inlineData),false);
    const payload=wordWeekPayload(range,context,row,window);
    assert.equal(payload.contents[0].parts.find(part=>part.inlineData).inlineData.mimeType,'image/png');
    assert.match(payload.contents[0].parts[0].text,/Trả week=1/);
    const result=parsePdfWeek(JSON.stringify({week:1,title:row.title,bodyHtml:'<p>Tính \\(1+1\\).</p><img data-pdf-figure="word-image-1">',answerHtml:'<p>2</p>',complete:true,warnings:[],figures:[{id:'word-image-1',page:1,box:[0,0,1000,1000]}]}),row);
    const figures=wordFigureImages(range,result.figures,window), prepared=createPdfLessonTools(window).prepare(result,{week:1,figureImages:figures});
    assert.match(prepared.html,new RegExp(wordImage.slice(0,12))); assert.match(prepared.html,/data-student-visible="false"/);
    assert.throws(()=>wordFigureImages(range,[],window),/chưa giữ đủ hình/);
    assert.throws(()=>wordFigureImages(range,[{id:'word-image-2',page:1}],window),/sai mã/);
    assert.throws(()=>sliceLessonWord(word,0,1),/không hợp lệ/);
    let draft;
    const service=createLessonPdfImportService({context,assertScope:()=>{},hasDraft:()=>false,readNote:async()=>({content:'',layoutMode:'double'}),saveDraft:async value=>{draft=value;}});
    const base=(await service.readLessons([1]))[1];
    await service.saveLesson({...prepared,week:1,base,renderChecked:true},{fileName:word.name,sourceType:'docx',rangeUnit:'part',startPage:1,endPage:1});
    assert.equal(draft.documentSource.sourceType,'docx'); assert.equal(draft.documentSource.rangeUnit,'part'); assert.equal(draft.pdfSource,undefined);
  } finally {window.close();}
});
test('Word rejects binary DOC, invalid/oversized input and unsupported math/objects instead of silently dropping content',async()=>{
 const window=new JSDOM('').window;
 try {
  await assert.rejects(openLessonWord({name:'old.doc',size:4,arrayBuffer:async()=>new Uint8Array([208,207,17,224]).buffer},window),/Lưu thành .docx/);
  await assert.rejects(openLessonWord({name:'large.docx',size:13*1024*1024},window),/12 MB/);
  await assert.rejects(openLessonWord(lessonWordFixture({body:'<w:p><w:object/></w:p>'}),window),/đối tượng nhúng/);
  await assert.rejects(openLessonWord(lessonWordFixture({body:'<w:p><m:oMath><m:unknown/></m:oMath></w:p>'}),window),/cấu trúc công thức/);
  await assert.rejects(openLessonWord(lessonWordFixture({body:'<w:p><w:drawing/></w:p>'}),window),/biểu đồ hoặc hình vẽ/);
 } finally {window.close();}
});
