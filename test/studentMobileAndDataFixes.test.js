import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeEssayUploadPages,
  prepareStudentSubmissionFile,
  reorderEssayUploadPage,
  rotateEssayUploadPage
} from '../src/utils/studentEssayUpload.js';
import {
  emptyRegistration,
  isCommunelessDistrict,
  validateStep
} from '../src/features/registration/registrationModel.js';
import { normalizeSelfQuizDraft } from '../src/utils/selfQuiz.js';
import { studentWorkKey } from '../src/utils/studentRecords.js';
import { nanClass } from '../src/utils/classNormalization.js';
import { getStudentSchoolCode } from '../src/utils/schoolClasses.js';

test('studentEssayUpload merges multiple camera pages, deduplicates, reorders, rotates, and passes through single PDF', async () => {
  const page1 = new File([new Uint8Array([1, 2, 3, 4])], 'trang-1.jpg', { type: 'image/jpeg', lastModified: 1000 });
  const page2 = new File([new Uint8Array([5, 6, 7, 8])], 'trang-2.png', { type: 'image/png', lastModified: 2000 });

  const firstMerge = mergeEssayUploadPages([], [page1, page2], (() => {
    let idx = 0;
    return () => `p-${++idx}`;
  })());
  assert.equal(firstMerge.error, '');
  assert.equal(firstMerge.pages.length, 2);
  assert.deepEqual(firstMerge.pages.map(item => item.id), ['p-1', 'p-2']);

  // Duplicate camera capture is ignored cleanly
  const dupMerge = mergeEssayUploadPages(firstMerge.pages, [page1]);
  assert.equal(dupMerge.pages.length, 2);

  // Reordering and 90-degree rotation work deterministically
  const reordered = reorderEssayUploadPage(firstMerge.pages, 1, -1);
  assert.deepEqual(reordered.map(item => item.id), ['p-2', 'p-1']);
  const rotatedOnce = rotateEssayUploadPage(reordered, 'p-2', 1);
  assert.equal(rotatedOnce[0].rotation, 1);
  const rotatedFull = rotateEssayUploadPage(rotatedOnce, 'p-2', 3);
  assert.equal(rotatedFull[0].rotation, 0);

  // Single unrotated JPEG under threshold passes through without lossy re-encode
  const directImage = await prepareStudentSubmissionFile([firstMerge.pages[0]]);
  assert.equal(directImage, page1);

  // Selecting a single PDF replaces image pages with a notice and passes through
  const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'bai-lam.pdf', { type: 'application/pdf', lastModified: 3000 });
  const pdfMerge = mergeEssayUploadPages(firstMerge.pages, [pdfFile], () => 'pdf-1');
  assert.equal(pdfMerge.error, '');
  assert.equal(pdfMerge.pages.length, 1);
  assert.equal(pdfMerge.pages[0].kind, 'pdf');
  assert.match(pdfMerge.notice, /PDF/);
  const preparedPdf = await prepareStudentSubmissionFile(pdfMerge.pages);
  assert.equal(preparedPdf, pdfFile);
});

test('registrationModel exempts the 5 commune-less island districts while still requiring wards elsewhere', () => {
  assert.equal(isCommunelessDistrict('Tỉnh Quảng Ngãi', 'Huyện Lý Sơn'), true);
  assert.equal(isCommunelessDistrict('Tỉnh Bà Rịa - Vũng Tàu', 'Huyện Côn Đảo'), true);
  assert.equal(isCommunelessDistrict('Thành phố Đà Nẵng', 'Huyện Hoàng Sa'), true);
  assert.equal(isCommunelessDistrict('Thành phố Hải Phòng', 'Huyện Bạch Long Vĩ'), true);
  assert.equal(isCommunelessDistrict('Tỉnh Quảng Trị', 'Huyện Cồn Cỏ'), true);
  assert.equal(isCommunelessDistrict('Thành phố Hồ Chí Minh', 'Quận 12'), false);

  const islandDraft = {
    ...emptyRegistration(),
    birthProvince: 'Tỉnh Quảng Ngãi',
    birthDistrict: 'Huyện Lý Sơn',
    birthWard: '',
    birthRegistrationProvince: 'Tỉnh Bà Rịa - Vũng Tàu',
    birthRegistrationDistrict: 'Huyện Côn Đảo',
    birthRegistrationWard: '',
    hometownProvince: 'Thành phố Hải Phòng',
    hometownDistrict: 'Huyện Bạch Long Vĩ',
    hometownWard: '',
    tinhThanh: 'Thành phố Hồ Chí Minh',
    xaPhuong: 'Phường Trung Mỹ Tây',
    tinhThanhHK: 'Thành phố Hồ Chí Minh',
    xaPhuongHK: 'Phường Trung Mỹ Tây'
  };
  assert.deepEqual(validateStep(1, islandDraft, {}, {}), {});

  const mainlandMissingWard = {
    ...islandDraft,
    hometownProvince: 'Thành phố Đà Nẵng',
    hometownDistrict: 'Quận Hải Châu',
    hometownWard: ''
  };
  const errors = validateStep(1, mainlandMissingWard, {}, {});
  assert.ok(errors.hometownWard);
});

test('normalizeSelfQuizDraft preserves inline prose referencing Câu 1 and clamps questionCountPerAttempt', () => {
  const normalized = normalizeSelfQuizDraft({
    questionCountPerAttempt: 25,
    questions: [
      {
        id: 'q1',
        text: 'Dựa vào dữ kiện ở Câu 1: x = 2, tính giá trị biểu thức A = 3x + 1.',
        options: [
          { id: 'a', text: 'Bằng kết quả ở Câu 1: cộng thêm 5' },
          { id: 'b', text: '7' },
          { id: 'c', text: '5' },
          { id: 'd', text: '9' }
        ],
        correctOptionId: 'b',
        points: 2
      }
    ]
  });

  assert.equal(normalized.questions.length, 1);
  assert.match(normalized.questions[0].text, /ở Câu 1: x = 2, tính giá trị biểu thức/);
  assert.match(normalized.questions[0].options[0].text, /cộng thêm 5/);
  assert.equal(normalized.questionCountPerAttempt, 1);
});

test('studentWorkKey accepts Map lookup, getStudentSchoolCode is null-safe, and nanClass avoids false grade extraction from suffix', () => {
  const byId = new Map([['stu-1', { id: 'stu-1', accessCode: 'HS001', fullName: 'Nguyễn Văn A' }]]);
  assert.equal(studentWorkKey({ studentId: 'stu-1' }, byId), 'code:HS001');
  assert.equal(getStudentSchoolCode(null), 'UNKNOWN');
  assert.equal(nanClass('Lớp bồi dưỡng Q12'), 'Lớp bồi dưỡng Q12');
  assert.equal(nanClass('6A1'), '6A');
});
