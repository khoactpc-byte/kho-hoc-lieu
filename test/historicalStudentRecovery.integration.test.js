import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { historicalRecoveryReportHtml } from '../src/utils/historicalRecoveryReport.js';

test('past roster preview requires selection, explains blocked pupils and preserves partial save failures for retry', async () => {
  const directory = await mkdtemp(resolve('node_modules/.historical-recovery-test-'));
  const page = new JSDOM('<div id="root"></div>').window;
  const previous = Object.fromEntries(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: true });
  const calls = [], syncing = [], busy = [], viewed = [], reports = [];
  globalThis.__historicalSave = async row => {
    calls.push(row.source.id);
    if (row.source.id === 'two') throw new Error('Hồ sơ nguồn vừa thay đổi');
    return { id: `${row.source.id}-old` };
  };
  const root = createRoot(page.document.getElementById('root'));
  try {
    const outfile = join(directory, 'recovery.mjs');
    await build({ entryPoints: ['src/components/HistoricalStudentRecovery.jsx'], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'historical-save-fixture', setup(builder) {
        builder.onResolve({ filter: /services\/historicalStudentRecovery$/ }, () => ({ path: 'save', namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const createHistoricalStudentRecord=(row)=>globalThis.__historicalSave(row);', loader: 'js' }));
      } }] });
    const { default: Recovery } = await import(pathToFileURL(outfile));
    const base = { schoolYear: '2025-2026', enrollmentYear: '2022-2023', entryGrade: '6', className: '9A', schoolCode: 'NAN' };
    const students = [{ ...base, id: 'one', accessCode: 'HS22901', fullName: 'An' },
      { ...base, id: 'two', accessCode: 'HS22902', fullName: 'Bình' },
      { ...base, id: 'blocked', accessCode: 'HS22903', fullName: 'Cường', enrollmentYear: '' }];
    await act(async () => root.render(React.createElement(Recovery, { students, schoolYear: '2023-2024', actor: 'admin',
      busy: false, onBusyChange: value => busy.push(value), onSync: value => syncing.push(value.id),
      onView: student => viewed.push(student.id), onExport: (rows, year) => reports.push({ rows, year }) })));
    assert.deepEqual(calls, [], 'viewing an old year cannot write student data');
    const button = text => [...page.document.querySelectorAll('button')].find(item => item.textContent.trim() === text);
    await act(async () => button('Bổ sung hồ sơ năm cũ').click());
    assert.match(page.document.body.textContent, /An · HS22901 → 7A/);
    assert.match(page.document.body.textContent, /Thiếu năm nhập học/);
    const inputs = [...page.document.querySelectorAll('input[type="checkbox"]')];
    assert.equal(inputs.at(-1).disabled, false, 'blocked pupils can be selected for a report');
    await act(async () => page.document.querySelector('[aria-label="Xem hồ sơ nguồn Cường"]').click());
    assert.deepEqual(viewed, ['blocked']); assert.equal(inputs.at(-1).checked, false, 'opening a profile does not change selection');
    await act(async () => button('Chọn cần đối chiếu').click());
    assert.equal(inputs.at(-1).checked, true);
    assert.equal(button('Lưu 0 hồ sơ vào 2023-2024').disabled, true, 'report selection cannot bypass class verification');
    await act(async () => button('Tải báo cáo đã chọn (1)').click());
    assert.equal(reports[0].rows[0].source.id, 'blocked'); assert.equal(reports[0].year, '2023-2024');
    assert.match(historicalRecoveryReportHtml(reports[0].rows, reports[0].year), /Cường.*HS22903/);
    await act(async () => button('Chọn đủ căn cứ').click());
    await act(async () => button('Lưu 2 hồ sơ vào 2023-2024').click());
    assert.deepEqual(calls, ['one', 'two']); assert.deepEqual(syncing, ['one-old']);
    assert.deepEqual(busy, [true, false]);
    assert.match(page.document.querySelector('[role="status"]').textContent, /Đã lưu 1 hồ sơ.*1 hồ sơ chưa lưu: Hồ sơ nguồn vừa thay đổi/);
    assert.equal(inputs[1].checked, false, 'successful pupils leave the retry selection');
    assert.equal(inputs[2].checked, true, 'failed pupils remain selected');
    assert.match(page.document.querySelector('[role="alert"]').textContent, /Bình.*Hồ sơ nguồn vừa thay đổi/);
    await act(async () => button('Tải báo cáo đã chọn (1)').click());
    assert.equal(reports.at(-1).rows[0].status, 'save_failed');
    assert.match(reports.at(-1).rows[0].reason, /vừa thay đổi/);
    await act(async () => button('Lưu 1 hồ sơ vào 2023-2024').click());
    assert.deepEqual(calls, ['one', 'two', 'two'], 'retry never resubmits the successful pupil');
    await act(async () => root.render(React.createElement(Recovery, { students: [...students,
      { ...base, id: 'primary', accessCode: 'HS23101', fullName: 'Tiểu Học', className: '3A', enrollmentYear: '2023-2024', entryGrade: '1' }],
      schoolYear: '2023-2024', educationLevel: 'thcs', busy: false, onBusyChange() {}, onView() {}, onSync() {} })));
    assert.ok(!page.document.body.textContent.includes('Tiểu Học'), 'secondary recovery cannot include primary pupils');
  } finally {
    await act(async () => root.unmount()); page.close(); delete globalThis.__historicalSave;
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
    await rm(directory, { recursive: true, force: true });
  }
});

test('reports describe actual conflicting grade evidence and escape user-supplied markup', () => {
  const row = { status: 'blocked', source: { fullName: '<script>bad()</script>', accessCode: 'HS24101' }, reason: 'Lớp 7A & 6A',
    details: ['Nhập học 2024-2025, khối 1 → khối 1.', '2025-2026: lớp 7A → khối 6.'], nextStep: 'Xác nhận lớp thực tế.' };
  const html = historicalRecoveryReportHtml([row], '2024-2025');
  assert.ok(html.includes('&lt;script&gt;bad()&lt;/script&gt;')); assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('khối 1')); assert.ok(html.includes('khối 6')); assert.ok(html.includes('chưa phải kết luận'));
});
