import { STUDENT_UPLOAD_ACCEPT, STUDENT_UPLOAD_MAX_BYTES, studentUploadMime } from './fileUpload.js';

export const MAX_ESSAY_IMAGE_PAGES = 12;
export const ESSAY_IMAGE_OPTIMIZE_THRESHOLD_BYTES = 3.5 * 1024 * 1024;
export const ESSAY_IMAGE_MAX_DIMENSION = 2200;

export function isEssayPdfFile(file) {
  if (!file) return false;
  const mime = String(file.type || '').toLowerCase();
  const ext = String(file.name || '').split('.').at(-1)?.toLowerCase();
  return mime === 'application/pdf' || ext === 'pdf';
}

export function isEssayImageFile(file) {
  if (!file) return false;
  const mime = String(file.type || '').toLowerCase();
  const ext = String(file.name || '').split('.').at(-1)?.toLowerCase();
  return mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(ext);
}

export function normalizeQuarterTurns(turns = 0) {
  const mod = Math.round(Number(turns) || 0) % 4;
  return mod < 0 ? mod + 4 : mod;
}

export function mergeEssayUploadPages(existingPages = [], incomingFiles = [], createId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`) {
  const files = Array.from(incomingFiles || []).filter(Boolean);
  if (!files.length) return { pages: existingPages, notice: '', error: '' };

  const pdfFiles = files.filter(isEssayPdfFile);
  if (pdfFiles.length > 0) {
    if (files.length > 1) {
      return {
        pages: existingPages,
        notice: '',
        error: 'Mỗi lần chỉ nộp 1 tệp PDF (hoặc chọn nhiều ảnh bài chụp để ghép thành 1 bài).'
      };
    }
    const pdf = pdfFiles[0];
    try {
      studentUploadMime(pdf);
    } catch (err) {
      return { pages: existingPages, notice: '', error: err.message };
    }
    return {
      pages: [{ id: createId(), file: pdf, kind: 'pdf', rotation: 0 }],
      notice: existingPages.length ? 'Đã thay bằng tệp PDF mới chọn.' : '',
      error: ''
    };
  }

  const basePages = existingPages.some(page => page.kind === 'pdf') ? [] : [...existingPages];
  let replacedPdf = existingPages.some(page => page.kind === 'pdf');
  for (const file of files) {
    if (!isEssayImageFile(file)) {
      return {
        pages: existingPages,
        notice: '',
        error: 'Chỉ nhận ảnh chụp bài làm (JPG, PNG, WebP) hoặc tệp PDF.'
      };
    }
    if (!file.size) {
      return { pages: existingPages, notice: '', error: 'Ảnh bài làm đang rỗng. Em chụp hoặc chọn lại ảnh khác nhé.' };
    }
    if (file.size > STUDENT_UPLOAD_MAX_BYTES * 1.5) {
      return { pages: existingPages, notice: '', error: `Ảnh "${file.name}" quá nặng (>30 MB). Em chụp lại ở chế độ thường nhé.` };
    }
    const duplicate = basePages.some(item => (
      item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified
    ));
    if (!duplicate) {
      basePages.push({ id: createId(), file, kind: 'image', rotation: 0 });
    }
  }

  if (basePages.length > MAX_ESSAY_IMAGE_PAGES) {
    return {
      pages: basePages.slice(0, MAX_ESSAY_IMAGE_PAGES),
      notice: '',
      error: `Tối đa ${MAX_ESSAY_IMAGE_PAGES} trang ảnh cho một lần nộp bài.`
    };
  }

  return {
    pages: basePages,
    notice: replacedPdf ? 'Đã chuyển sang chế độ nộp ảnh chụp theo trang.' : '',
    error: ''
  };
}

export function reorderEssayUploadPage(pages = [], index, direction) {
  const target = index + direction;
  if (index < 0 || index >= pages.length || target < 0 || target >= pages.length) return pages;
  const next = [...pages];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function rotateEssayUploadPage(pages = [], id, deltaTurns = 1) {
  return pages.map(page => (
    page.id === id && page.kind === 'image'
      ? { ...page, rotation: normalizeQuarterTurns((page.rotation || 0) + deltaTurns) }
      : page
  ));
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    if (typeof URL === 'undefined' || typeof Image === 'undefined') {
      reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Không đọc được ảnh "${file.name || 'bài chụp'}". Em chọn ảnh JPG/PNG khác nhé.`));
    };
    img.src = url;
  });
}

async function renderNormalizedJpegBytes(file, rotation = 0, maxDimension = ESSAY_IMAGE_MAX_DIMENSION, quality = 0.86) {
  const turns = normalizeQuarterTurns(rotation);
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width || 1;
  const srcH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
  const drawW = Math.max(1, Math.round(srcW * scale));
  const drawH = Math.max(1, Math.round(srcH * scale));
  const swapped = turns % 2 === 1;
  const canvas = document.createElement('canvas');
  canvas.width = swapped ? drawH : drawW;
  canvas.height = swapped ? drawW : drawH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không khởi tạo được bộ vẽ ảnh trên thiết bị này.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (turns) ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(result => (result ? resolve(result) : reject(new Error('Không nén được ảnh bài làm.'))), 'image/jpeg', quality);
  });
  return {
    blob,
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width: canvas.width,
    height: canvas.height
  };
}

export async function prepareStudentSubmissionFile(pages = [], { onProgress } = {}) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('Chưa chọn ảnh hoặc tệp bài làm.');
  }
  if (pages.length === 1 && pages[0].kind === 'pdf') {
    studentUploadMime(pages[0].file);
    return pages[0].file;
  }
  if (pages.length === 1 && pages[0].kind === 'image') {
    const single = pages[0];
    const turns = normalizeQuarterTurns(single.rotation);
    const supportedMime = STUDENT_UPLOAD_ACCEPT.split(',').includes(String(single.file.type || '').toLowerCase());
    if (turns === 0 && supportedMime && single.file.size > 0 && single.file.size <= ESSAY_IMAGE_OPTIMIZE_THRESHOLD_BYTES) {
      studentUploadMime(single.file);
      return single.file;
    }
    onProgress?.('Đang tối ưu ảnh bài chụp cho rõ nét…');
    const rendered = await renderNormalizedJpegBytes(single.file, turns);
    const baseName = String(single.file.name || 'bai-lam').replace(/\.[^.]+$/, '') || 'bai-lam';
    const optimized = new File([rendered.blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
    studentUploadMime(optimized);
    return optimized;
  }

  onProgress?.(`Đang ghép ${pages.length} trang ảnh thành 1 tệp PDF…`);
  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  for (let index = 0; index < pages.length; index += 1) {
    onProgress?.(`Đang xử lý trang ${index + 1}/${pages.length}…`);
    const item = pages[index];
    const rendered = await renderNormalizedJpegBytes(item.file, item.rotation, 2000, 0.84);
    const embedded = await pdfDoc.embedJpg(rendered.bytes);
    const pageWidth = 595.28;
    const pageHeight = Math.max(320, Math.round((rendered.height / rendered.width) * pageWidth * 100) / 100);
    const pdfPage = pdfDoc.addPage([pageWidth, pageHeight]);
    pdfPage.drawImage(embedded, { x: 0, y: 0, width: pageWidth, height: pageHeight });
  }
  const pdfBytes = await pdfDoc.save();
  const mergedFile = new File([pdfBytes], `bai-lam-${pages.length}-trang.pdf`, {
    type: 'application/pdf',
    lastModified: Date.now()
  });
  if (mergedFile.size > STUDENT_UPLOAD_MAX_BYTES) {
    throw new Error('Tổng dung lượng các trang ảnh vượt 20 MB. Em chụp gọn từng trang hoặc giảm bớt ảnh trùng nhé.');
  }
  studentUploadMime(mergedFile);
  return mergedFile;
}
