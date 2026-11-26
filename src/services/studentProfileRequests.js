import { additionalStudentProfileValues, assertStudentIdentityFields } from '../utils/studentIdentityFields';
import { SCOPED_AUTH_ENABLED } from './scopedIdentity';
import { requestPrivateApi } from './serverQuizClient';
import { postAppsScript } from '../utils/helpers';
import { studentUploadMime, readFileBase64 } from '../utils/fileUpload';
import { assertNoPendingProfileRequest, createPendingProfileRequest } from './profileRequestGate';
import { PROFILE_REQUEST_PENDING_MESSAGE } from '../utils/profileRequestPolicy';
import { assertStudentProfileProvinceChanges } from '../utils/studentProfileProvinces';
import { assertStudentProfileAddressChanges } from './studentProfileLocations';
import { PROFILE_INTAKE_ENABLED } from './profileIntake';

export async function submitStudentProfileChange({ activeStudentProfile, isSubmittingProfileRequest, activeStudentIsReadOnly, showNotification, activeStudentReadOnlyReason, studentRequestScopeRef, setIsSubmittingProfileRequest, STUDENT_PROFILE_IMAGE_FIELDS, studentProfileImages, studentProfileDocumentOverrides, activeStudentPendingProfileChanges, studentProfileImageAppendModes, studentProfileEditableFields, studentProfileProvinceOptions, studentProfileLocationLookup, normalizeStudentResultRating, studentProfileDraft, activeStudentPendingProfileRequests, currentSchoolYear, setShowStudentProfileModal, IMAGE_DRIVE_FOLDER_ID }) {
  const fileToBase64Payload = async (file, field = {}) => {
    const mimeType = studentUploadMime(file);
    const filenameTag = field.filename || field.key || 'anh';
    return {
      filename: `[HS_${activeStudentProfile?.accessCode || activeStudentProfile?.id || 'hoc-sinh'}]_${filenameTag}_${file.name}`,
      mimeType,
      base64: await readFileBase64(file),
      folderId: IMAGE_DRIVE_FOLDER_ID
    };
  };

    if (!activeStudentProfile?.id || isSubmittingProfileRequest) return;
    if (activeStudentPendingProfileRequests.length > 0) {
      showNotification(PROFILE_REQUEST_PENDING_MESSAGE, 'error');
      return;
    }
    if (activeStudentIsReadOnly) {
      showNotification(activeStudentReadOnlyReason || 'Hồ sơ này đang ở chế độ chỉ xem.', 'error');
      return;
    }
    try {
      assertStudentIdentityFields(studentProfileDraft);
      assertStudentProfileProvinceChanges({ draft: studentProfileDraft, current: activeStudentProfile,
        optionsByField: studentProfileProvinceOptions, editableFields: studentProfileEditableFields });
    } catch (error) {
      showNotification(error.message, 'error');
      return;
    }
    const request = studentRequestScopeRef.current.begin('profile');
    if (!request) return;
    setIsSubmittingProfileRequest(true);
    try {
      await assertStudentProfileAddressChanges({ draft: studentProfileDraft, current: activeStudentProfile,
        optionsByField: studentProfileProvinceOptions, editableFields: studentProfileEditableFields, lookup: studentProfileLocationLookup });
      if (!studentRequestScopeRef.current.isCurrent(request)) return;
      await assertNoPendingProfileRequest(activeStudentProfile.id);
      if (!studentRequestScopeRef.current.isCurrent(request)) return;
      const uploadedImageChanges = {};
      for (const field of STUDENT_PROFILE_IMAGE_FIELDS) {
        const imageFiles = Array.isArray(studentProfileImages[field.key])
          ? studentProfileImages[field.key]
          : (studentProfileImages[field.key] ? [studentProfileImages[field.key]] : []);
        if (!imageFiles.length) continue;
        if (['transcriptUrl', 'residenceDocumentUrl'].includes(field.key)) {
          const uploadedUrls = [];
          for (const imageFile of imageFiles) {
            const uploadPayload = await fileToBase64Payload(imageFile, field);
            if (!studentRequestScopeRef.current.isCurrent(request)) return;
            const uploadRes = await postAppsScript(uploadPayload);
            if (!studentRequestScopeRef.current.isCurrent(request)) return;
            if (uploadRes.status !== 'success') throw new Error(uploadRes.message || `Chưa tải được ${field.label.toLowerCase()}`);
            uploadedUrls.push(uploadRes.webViewLink || uploadRes.url || (uploadRes.fileId ? `https://drive.google.com/file/d/${uploadRes.fileId}/view` : ''));
          }
          const hasDocumentOverride = Object.prototype.hasOwnProperty.call(studentProfileDocumentOverrides, field.key);
          const currentDocumentValue = hasDocumentOverride
            ? studentProfileDocumentOverrides[field.key]
            : (activeStudentPendingProfileChanges[field.key] || activeStudentProfile[field.key] || '');
          const existingDocumentUrls = String(currentDocumentValue || '')
            .split(/\s*,\s*|\n+/)
            .map(item => item.trim())
            .filter(Boolean);
          uploadedImageChanges[field.key] = studentProfileImageAppendModes[field.key] && existingDocumentUrls.length
            ? [...existingDocumentUrls, ...uploadedUrls].filter(Boolean).join('\n')
            : uploadedUrls.filter(Boolean).join('\n');
          continue;
        }
        const imageFile = imageFiles[0];
        if (!imageFile) continue;
        const uploadPayload = await fileToBase64Payload(imageFile, field);
        if (!studentRequestScopeRef.current.isCurrent(request)) return;
        const uploadRes = await postAppsScript(uploadPayload);
        if (!studentRequestScopeRef.current.isCurrent(request)) return;
        if (uploadRes.status !== 'success') throw new Error(uploadRes.message || `Chưa tải được ${field.label.toLowerCase()}`);
        uploadedImageChanges[field.key] = uploadRes.webViewLink || uploadRes.url || (uploadRes.fileId ? `https://drive.google.com/file/d/${uploadRes.fileId}/view` : '');
      }
      const changes = {};
      const profileValues = { ...activeStudentProfile, ...additionalStudentProfileValues(activeStudentProfile) };
      studentProfileEditableFields.forEach(field => {
        const currentValue = field.type === 'select'
          ? normalizeStudentResultRating(profileValues[field.key] || '')
          : String(profileValues[field.key] || '').trim();
        const nextValue = field.type === 'select'
          ? normalizeStudentResultRating(studentProfileDraft[field.key] || '')
          : String(studentProfileDraft[field.key] || '').trim();
        if (nextValue !== currentValue) changes[field.key] = nextValue;
      });
      Object.assign(changes, uploadedImageChanges);
      STUDENT_PROFILE_IMAGE_FIELDS.forEach(field => {
        if (!Object.prototype.hasOwnProperty.call(studentProfileDocumentOverrides, field.key) || uploadedImageChanges[field.key]) return;
        const currentValue = String(activeStudentPendingProfileChanges[field.key] || activeStudentProfile[field.key] || '').trim();
        const nextValue = String(studentProfileDocumentOverrides[field.key] || '').trim();
        if (nextValue !== currentValue) changes[field.key] = nextValue;
      });
      if (Object.keys(changes).length === 0) {
        showNotification('Chưa có thông tin nào thay đổi.', 'error');
        return;
      }
      const requestPayload = {
        studentId: activeStudentProfile.id,
        studentName: activeStudentProfile.fullName || '',
        accessCode: activeStudentProfile.accessCode || '',
        className: activeStudentProfile.className || '',
        schoolYear: activeStudentProfile.schoolYear || currentSchoolYear,
        changes,
        status: 'pending',
        updatedAt: Date.now()
      };
      if (SCOPED_AUTH_ENABLED && !PROFILE_INTAKE_ENABLED) {
        await requestPrivateApi('data', 'profileRequest', { changes: requestPayload.changes }, { signal: request.signal });
      } else {
        await assertNoPendingProfileRequest(activeStudentProfile.id);
        if (!studentRequestScopeRef.current.isCurrent(request)) return;
        await createPendingProfileRequest(requestPayload);
      }
      if (!studentRequestScopeRef.current.isCurrent(request)) return;
      setShowStudentProfileModal(false);
      showNotification(PROFILE_INTAKE_ENABLED ? 'Đã tiếp nhận yêu cầu trên Cloudflare. Vui lòng chờ quản trị viên xử lý và cập nhật hồ sơ chính.' : 'Đã gửi yêu cầu chỉnh sửa hồ sơ. Vui lòng chờ quản trị viên duyệt trước khi gửi chỉnh sửa mới.');
    } catch (error) {
      const permissionDenied = /permission-denied|insufficient permissions|missing or insufficient/i.test(`${error.code || ''} ${error.message || ''}`);
      const message = permissionDenied
        ? 'Chưa gửi được yêu cầu sửa do quyền truy cập. Nội dung đang nhập vẫn được giữ. Vui lòng tải lại trang và đăng nhập lại để dùng phiên bản mới.'
        : `Chưa gửi được yêu cầu sửa: ${error.message}`;
      if (studentRequestScopeRef.current.isCurrent(request)) showNotification(message, 'error');
    } finally {
      if (studentRequestScopeRef.current.finish(request)) setIsSubmittingProfileRequest(false);
    }
  
}
