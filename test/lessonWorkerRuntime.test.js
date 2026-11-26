import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('scheduled worker loads with Lambda ESM require disabled and needs no Auth dependency', () => {
  const output = execFileSync(process.execPath, ['--no-experimental-require-module', '--input-type=module', '-e',
    "process.env.KHL_LESSON_SYNC_ENABLED='false'; const {default:worker}=await import('./netlify/functions/lesson-sync-scheduled.mjs'); await worker(); console.log('worker-load-ok');"],
  { cwd: process.cwd(), encoding: 'utf8', timeout: 15000, windowsHide: true });
  assert.match(output, /worker-load-ok/);
});
