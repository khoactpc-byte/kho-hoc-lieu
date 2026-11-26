import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, CheckCircle2, Eye, FileText, Image as ImageIcon, Plus, RotateCw, Trash2 } from 'lucide-react';
import { STUDENT_UPLOAD_ACCEPT } from '../utils/fileUpload';
import { MAX_ESSAY_IMAGE_PAGES } from '../utils/studentEssayUpload';

function formatSize(bytes = 0) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.ceil(value / 1024))} KB`;
}

function EssayPagePreview({ page, index, total, disabled, onMove, onRotate, onRemove }) {
  const [previewUrl, setPreviewUrl] = useState('');
  useEffect(() => {
    if (!page?.file || typeof URL?.createObjectURL !== 'function') return undefined;
    const url = URL.createObjectURL(page.file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [page?.file]);

  if (page.kind === 'pdf') {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="truncate text-xs sm:text-sm font-bold text-emerald-950">
              Đã chọn PDF: <span className="text-emerald-700">{page.file.name}</span> ({formatSize(page.file.size)})
            </span>
          </div>
          <div className="flex items-center gap-2">
            {previewUrl && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800"
              >
                <Eye className="h-3.5 w-3.5" /> Mở xem
              </a>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRemove(page.id)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-600 hover:text-white disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Chọn lại
            </button>
          </div>
        </div>
        {previewUrl && (
          <iframe src={previewUrl} title="Xem lại bài làm PDF" className="h-[300px] sm:h-[360px] w-full rounded-xl border border-emerald-100 bg-white" />
        )}
      </div>
    );
  }

  const rotationDeg = ((page.rotation || 0) % 4) * 90;
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-sky-600 px-1.5 text-[11px] font-bold text-white">
            {index + 1}
          </span>
          Trang {index + 1}/{total}
          <small className="font-normal text-slate-500">({formatSize(page.file.size)})</small>
        </span>
        <div className="flex items-center gap-1">
          {total > 1 && (
            <>
              <button
                type="button"
                disabled={disabled || index === 0}
                onClick={() => onMove(index, -1)}
                aria-label={`Đưa trang ${index + 1} lên trước`}
                title="Đưa lên trang trước"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-35"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={disabled || index === total - 1}
                onClick={() => onMove(index, 1)}
                aria-label={`Đưa trang ${index + 1} xuống sau`}
                title="Đưa xuống trang sau"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-35"
              >
                <ArrowDown className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => onRotate(page.id)}
            aria-label={`Xoay trang ${index + 1} 90 độ`}
            title="Xoay ảnh 90°"
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            <RotateCw className="h-3.5 w-3.5" /> Xoay
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onRemove(page.id)}
            aria-label={`Xóa trang ${index + 1}`}
            title="Xóa trang này"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="relative flex min-h-[180px] max-h-[300px] items-center justify-center overflow-hidden bg-slate-100 p-2">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={`Trang ${index + 1} bài làm`}
            style={rotationDeg ? { transform: `rotate(${rotationDeg}deg)` } : undefined}
            className="max-h-[276px] max-w-full rounded-lg bg-white object-contain transition-transform"
          />
        ) : (
          <FileText className="h-8 w-8 text-slate-400" />
        )}
      </div>
    </div>
  );
}

export default function StudentEssayUploadBox({
  pages = [],
  disabled = false,
  onMarkPickerActive,
  onAddFiles,
  onMovePage,
  onRotatePage,
  onRemovePage,
  onClearAll
}) {
  const hasPdf = pages.some(page => page.kind === 'pdf');
  const canAddMoreImages = !disabled && !hasPdf && pages.length < MAX_ESSAY_IMAGE_PAGES;

  const handleInputChange = event => {
    const incoming = Array.from(event.target.files || []);
    if (incoming.length) onAddFiles(incoming);
    event.target.value = '';
  };

  return (
    <div className="student-essay-upload-box space-y-3">
      <div className="grid grid-cols-1 gap-2.5 min-[380px]:grid-cols-2">
        <label
          htmlFor="student-camera-upload"
          onPointerDown={onMarkPickerActive}
          onClick={onMarkPickerActive}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-sky-200 bg-sky-600 px-3.5 py-3 text-center text-sm font-semibold text-white shadow-sm transition-colors ${disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer hover:bg-sky-700 active:scale-[0.99]'}`}
        >
          <Camera className="h-5 w-5 shrink-0" />
          <span>{pages.length && !hasPdf ? 'Chụp thêm trang' : 'Chụp trang bài làm'}</span>
          <input
            id="student-camera-upload"
            type="file"
            accept="image/*"
            capture="environment"
            disabled={disabled}
            onClick={onMarkPickerActive}
            onChange={handleInputChange}
            className="hidden"
          />
        </label>

        <label
          htmlFor="student-file-upload"
          onPointerDown={onMarkPickerActive}
          onClick={onMarkPickerActive}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-dashed border-sky-300 bg-sky-50/80 px-3.5 py-3 text-center text-sm font-semibold text-sky-900 transition-colors ${disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer hover:bg-sky-100 active:scale-[0.99]'}`}
        >
          {pages.length && !hasPdf ? <Plus className="h-5 w-5 shrink-0 text-sky-700" /> : <ImageIcon className="h-5 w-5 shrink-0 text-sky-700" />}
          <span>{pages.length && !hasPdf ? 'Chọn thêm ảnh / PDF' : 'Chọn ảnh hoặc PDF'}</span>
          <input
            id="student-file-upload"
            type="file"
            accept={STUDENT_UPLOAD_ACCEPT}
            multiple
            disabled={disabled}
            onClick={onMarkPickerActive}
            onChange={handleInputChange}
            className="hidden"
          />
        </label>
      </div>

      <p className="text-xs leading-relaxed text-slate-500">
        Có thể chụp lần lượt nhiều trang vở (tối đa {MAX_ESSAY_IMAGE_PAGES} trang); hệ thống tự xoay chỉnh và ghép thành 1 bài PDF rõ nét trước khi gửi.
      </p>

      {pages.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-emerald-100 bg-emerald-50/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                {hasPdf
                  ? 'Đã sẵn sàng nộp 1 tệp PDF'
                  : `Đã chọn ${pages.length} trang ảnh${pages.length > 1 ? ' (sẽ tự ghép thành 1 PDF theo thứ tự bên dưới)' : ''}`}
              </span>
            </div>
            {pages.length > 1 && (
              <button
                type="button"
                disabled={disabled}
                onClick={onClearAll}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Xóa tất cả
              </button>
            )}
          </div>

          <div className={`grid grid-cols-1 gap-3 ${!hasPdf && pages.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {pages.map((page, index) => (
              <EssayPagePreview
                key={page.id}
                page={page}
                index={index}
                total={pages.length}
                disabled={disabled}
                onMove={onMovePage}
                onRotate={onRotatePage}
                onRemove={onRemovePage}
              />
            ))}
          </div>

          {canAddMoreImages && (
            <div className="text-xs text-emerald-800">
              Còn thiếu trang tiếp theo? Bấm <strong>Chụp thêm trang</strong> hoặc <strong>Chọn thêm ảnh / PDF</strong> ở trên trước khi bấm Nộp bài.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
