import { spawnSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';

// These files read private Apps Script sources. Run them with npm test on a trusted machine.
const privateAppsScriptTests = new Set([
  'appsScriptHardening.test.js',
  'essayBridge.test.js',
  'geminiFallback.test.js',
  'geminiKeyRouting.test.js',
  'profileFileCleanupServer.test.js',
  'publicRegistration.test.js',
  'registrationLocations.test.js',
  'registrationNamedColumns.test.js',
  'registrationStudentSync.test.js',
  'serviceErrors.test.js',
  'studentLoginColumns.test.js',
  'unifiedLoginServer.test.js'
]);

const files = (await readdir('test')).filter(name => name.endsWith('.test.js'));
const tests = files.filter(name => !privateAppsScriptTests.has(name)).sort();
if (!tests.length) throw new Error('No web tests found');

const result = spawnSync(process.execPath, ['--test', '--test-concurrency=4', ...tests.map(name => `test/${name}`)], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
