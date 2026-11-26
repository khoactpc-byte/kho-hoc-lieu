export const ADDITIONAL_STUDENT_PROFILE_FIELDS = [
  { key: 'ethnicity', label: 'Dân tộc', type: 'ethnicity' },
  { key: 'identityIssueDate', label: 'Ngày cấp CCCD', type: 'date' },
  { key: 'fatherIdentityCode', label: 'CCCD/CMND cha', inputMode: 'numeric', maxLength: 12 },
  { key: 'motherIdentityCode', label: 'CCCD/CMND mẹ', inputMode: 'numeric', maxLength: 12 }
];
export function normalizeIdentityIssueDate(value) {
  const text = String(value ?? '').trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : text;
}
export function additionalStudentProfileValues(record = {}) {
  return {
    ethnicity: String(record.ethnicity ?? record.danToc ?? '').trim(),
    identityIssueDate: normalizeIdentityIssueDate(record.identityIssueDate ?? record.ngayCapCCCD),
    fatherIdentityCode: String(record.fatherIdentityCode ?? record.cccdCha ?? '').replace(/^'/, '').replace(/\s/g, ''),
    motherIdentityCode: String(record.motherIdentityCode ?? record.cccdMe ?? '').replace(/^'/, '').replace(/\s/g, ''),
    residenceDocumentUrl: String(record.residenceDocumentUrl ?? record.anhCuTru ?? '').trim()
  };
}
export function validIdentityIssueDate(value, today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })) {
  if (!value) return true;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match || Number(match[1]) < 1900 || value > today) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() + 1 === Number(match[2]) && date.getUTCDate() === Number(match[3]);
}
export function assertStudentIdentityFields(values = {}) {
  if (!validIdentityIssueDate(values.identityIssueDate || '')) throw new Error('Ngày cấp CCCD không hợp lệ hoặc ở tương lai.');
  for (const key of ['fatherIdentityCode', 'motherIdentityCode']) {
    const value = String(values[key] || '').replace(/\s/g, '');
    if (value && !/^(?:\d{9}|\d{12})$/.test(value)) throw new Error(`${key === 'fatherIdentityCode' ? 'CCCD/CMND cha' : 'CCCD/CMND mẹ'} cần có 9 hoặc 12 số.`);
  }
}
