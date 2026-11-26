import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

test('student profile shows matched annual conduct, retries failed reads and ignores another student late response', async () => {
  const directory = await mkdtemp(resolve('node_modules/.profile-annual-history-'));
  const win = new JSDOM('<div id="root"></div>').window;
  const previous = Object.fromEntries(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true });
  const calls = [];
  win.historyFixture = options => new Promise((resolve, reject) => calls.push({ options, resolve, reject }));
  let root;
  try {
    const outfile = join(directory, 'history.mjs');
    await build({ stdin: { contents: "export { default as useHistory } from './src/hooks/useStudentProfileAcademicHistory.js'; export { default as Profile } from './src/components/StudentProfileModal.jsx';", resolveDir: resolve('.'), loader: 'js' }, outfile, absWorkingDir: resolve('.'), tsconfigRaw: {}, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'offline-annual-history', setup(builder) {
        builder.onResolve({ filter: /services\/studentProfileAcademicHistory$/ }, () => ({ path: 'history', namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const loadStudentProfileAcademicHistory=options=>window.historyFixture(options);', loader: 'js' }));
      } }] });
    const { useHistory, Profile } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client');
    const first = { id: 'one', fullName: 'Học sinh một', schoolYear: '2026-2027', className: '7A', entryGrade: '6', enrollmentYear: '2025-2026', classHistory: { '2025-2026': '6A' }, hocLucLop6: 'Đạt' };
    const second = { ...first, id: 'two', fullName: 'Học sinh hai' };
    const records = [first, second];
    function Harness({ student, enabled = true }) {
      const history = useHistory(enabled, student, records, '2026-2027');
      return React.createElement(Profile, { view: { activeStudentProfile: student, currentSchoolYear: '2026-2027',
        activeStudentPendingProfileRequests: [], activeStudentPendingProfileChanges: {}, activeStudentPendingProfileFieldKeys: new Set(), activeStudentPendingProfileFieldLabels: [],
        studentProfileAcademicHistory: history, studentProfileDraft: {}, studentProfileEditableFields: [], STUDENT_PROFILE_IMAGE_FIELDS: [],
        studentProfileDocumentOverrides: {}, studentProfileImagePreviews: {}, studentProfileImages: {}, studentProfileImageAppendModes: {}, setShowStudentProfileModal: () => {} } });
    }
    root = createRoot(win.document.getElementById('root'));
    const render = props => act(async () => root.render(React.createElement(Harness, props)));
    const oldRow = () => [...win.document.querySelectorAll('table[aria-label="Quá trình học tại trung tâm"] tbody tr')].find(el => el.cells[0].textContent === '2025-2026');
    const result = conduct => ({ rows: [{ schoolYear: '2025-2026', className: '6A', academic: 'Đạt', conduct, status: 'Đã học' }] });
    await render({ student: first });
    assert.match(win.document.body.textContent, /Đang đối chiếu/);
    await act(async () => calls[0].resolve(result('Tốt')));
    assert.equal(oldRow().cells[2].textContent, 'Đạt'); assert.equal(oldRow().cells[3].textContent, 'Tốt');
    await render({ student: second });
    await act(async () => calls[1].reject(new Error('Không đọc được dữ liệu')));
    assert.match(win.document.body.textContent, /Không đọc được dữ liệu/);
    assert.equal(oldRow().cells[3].textContent, '—', 'a failed read cannot invent Tốt');
    await act(async () => [...win.document.querySelectorAll('button')].find(el => el.textContent.trim() === 'Tải lại kết quả').click());
    await render({ student: first });
    assert.equal(calls[2].options.signal.aborted, true);
    await act(async () => calls[2].resolve(result('Khá')));
    assert.equal(oldRow().cells[3].textContent, '—', 'late results for the previous pupil are ignored');
    await act(async () => calls[3].resolve(result('Tốt')));
    assert.equal(oldRow().cells[3].textContent, 'Tốt');
    await render({ student: second });
    await render({ student: second, enabled: false });
    assert.equal(calls[4].options.signal.aborted, true);
    await act(async () => calls[4].resolve(result('Khá')));
    assert.equal(oldRow().cells[3].textContent, '—', 'closed profile data is not reused');
  } finally {
    if (root) await act(async () => root.unmount());
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
    win.close(); await rm(directory, { recursive: true, force: true });
  }
});
