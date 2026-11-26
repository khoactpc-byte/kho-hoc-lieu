import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

test('conversation UI preserves failed drafts, retries once and replies to the selected student only', async () => {
  const dir = await mkdtemp(resolve('node_modules/.conversation-ui-'));
  const win = new JSDOM('<div id="root"></div>').window;
  const previous = Object.fromEntries(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true });
  const sends = [], reads = [], listeners = [], subscriptions = [], openedProfiles = [];
  let failSend = true, root;
  const first = { id: 'HS001', accessCode: 'HS001', studentId: 's1', studentName: 'Học sinh một', className: '7A', lastSequence: 1, lastAdminSequence: 1 };
  const second = { ...first, id: 'HS002', accessCode: 'HS002', studentId: 's2', studentName: 'Học sinh hai' };
  win.chatFixture = {
    subscribeMessages(id, count, next) {
      const entry = { id, count, next, closed: false }; listeners.push(entry);
      next([{ id: `${id}-first`, body: `Tin riêng ${id}`, sequence: 1, senderRole: 'admin', senderLabel: 'Admin', createdAt: 1 }]);
      return () => { entry.closed = true; };
    },
    subscribeInbox(options, next) { const entry = { options, next, closed: false }; subscriptions.push(entry); return () => { entry.closed = true; }; },
    async send(context, payload) { sends.push({ context, payload }); if (failSend) throw new Error('Mất mạng'); return { messageId: payload.messageId }; },
    async read(context, payload) { reads.push({ context, payload }); }
  };
  try {
    const outfile = join(dir, 'chat.mjs');
    await build({ stdin: { contents: "export { default as Dialog } from './src/components/StudentConversationsDialog.jsx'; export { default as useInbox } from './src/hooks/useStudentConversations.js';", loader: 'js', resolveDir: resolve('.') }, outfile, absWorkingDir: resolve('.'), tsconfigRaw: {}, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', plugins: [{ name: 'fake-conversation-service', setup(builder) {
      builder.onResolve({ filter: /services\/studentConversations$/ }, () => ({ path: 'chat', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const subscribeConversationMessages=(...a)=>window.chatFixture.subscribeMessages(...a); export const subscribeConversations=(...a)=>window.chatFixture.subscribeInbox(...a); export const sendConversationMessage=(...a)=>window.chatFixture.send(...a); export const markConversationRead=(...a)=>window.chatFixture.read(...a);', loader: 'js' }));
    } }] });
    const { Dialog, useInbox } = await import(pathToFileURL(outfile));
    const { createRoot } = await import('react-dom/client');
    root = createRoot(win.document.getElementById('root'));
    const inbox = { threads: [first, second], status: 'ready', unreadCount: 1, retry() {} };
    const student = { id: 's1', accessCode: 'HS001', schoolCode: 'NAN' };
    const render = props => act(async () => root.render(React.createElement(Dialog, { inbox, student, identityKey: 'student:s1', onClose() {}, onOpenStudentProfile: thread => openedProfiles.push(thread), ...props })));
    const button = text => [...win.document.querySelectorAll('button')].find(el => el.textContent.trim() === text);
    const fill = async text => act(async () => {
      const input = win.document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value').set.call(input, text);
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
    });
    await render({ role: 'student', replyTo: { id: 'old-letter', title: 'Bổ sung hồ sơ' } });
    assert.equal(listeners[0].id, 'HS001');
    assert.equal(reads[0].payload.throughSequence, 1);
    assert.match(win.document.body.textContent, /Trả lời thư: Bổ sung hồ sơ/);
    await fill('Em đã bổ sung ảnh.');
    await act(async () => button('Gửi').click());
    assert.match(win.document.body.textContent, /Mất mạng/);
    assert.equal(win.document.querySelector('textarea').value, 'Em đã bổ sung ảnh.');
    failSend = false;
    await act(async () => button('Gửi').click());
    assert.equal(sends[0].payload.messageId, sends[1].payload.messageId);
    assert.equal(sends[1].payload.studentId, 's1');
    assert.equal(sends[1].payload.replyTo.id, 'old-letter');
    assert.equal(win.document.querySelector('textarea').value, '');
    assert.match(win.document.body.textContent, /Đã gửi tin cho admin/);

    await render({ key: 'admin', role: 'admin', identityKey: 'admin' });
    assert.equal(win.document.querySelector('textarea'), null, 'no recipient, no send box');
    await act(async () => [...win.document.querySelectorAll('button')].find(el => el.textContent.includes('Học sinh hai')).click());
    await fill('Câu trả lời cho em hai');
    await act(async () => button('Gửi').click());
    assert.equal(sends.at(-1).payload.studentId, 's2');
    assert.equal(sends.at(-1).context.role, 'admin');
    await fill('Bản nháp riêng em hai');
    await act(async () => [...win.document.querySelectorAll('button')].find(el => el.textContent.includes('Học sinh một')).click());
    assert.equal(win.document.querySelector('textarea').value, '');
    const former = listeners.at(-2);
    await act(async () => former.next([{ id: 'late-private', body: 'Không hiện tin học sinh hai', sequence: 4 }]));
    assert.equal(win.document.body.textContent.includes('Không hiện tin học sinh hai'), false);
    await act(async () => [...win.document.querySelectorAll('button')].find(el => el.textContent.includes('Học sinh hai')).click());
    assert.equal(win.document.querySelector('textarea').value, 'Bản nháp riêng em hai');

    await act(async () => [...win.document.querySelectorAll('aside button')].find(el => el.textContent.includes('Học sinh hai'))
      .dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true })));
    assert.equal(openedProfiles.at(-1).studentId, 's2');
    assert.equal(openedProfiles.at(-1).accessCode, 'HS002');
    assert.equal(win.document.querySelector('textarea').value, 'Bản nháp riêng em hai', 'opening a profile preserves the reply draft');
    await act(async () => win.document.querySelector('button[aria-label="Mở hồ sơ học sinh"]').click());
    assert.equal(openedProfiles.length, 2, 'the explicit profile button also works for touch and keyboard users');
    assert.equal(openedProfiles.at(-1).studentId, 's2');
    assert.equal(sends.length, 3, 'opening a profile never sends a message');

    let scrolls = 0;
    win.HTMLElement.prototype.scrollIntoView = () => { scrolls++; };
    win.chatFixture.subscribeMessages = (id, count, next) => {
      next(Array.from({ length: Math.min(count, 100) }, (_, index) => ({ id: `older-${101 - Math.min(count, 100) + index}`,
        body: 'Lịch sử trao đổi', sequence: 101 - Math.min(count, 100) + index, senderRole: 'student', senderLabel: 'Học sinh một' })));
      return () => {};
    };
    await render({ key: 'paging', role: 'student' });
    const initialScrolls = scrolls;
    assert.equal(win.document.querySelectorAll('article').length, 50);
    await act(async () => button('Xem tin trước').click());
    assert.equal(win.document.querySelectorAll('article').length, 100);
    assert.equal(scrolls, initialScrolls, 'loading older history must not force the reader back to the newest message');

    function InboxHarness({ accessCode }) {
      const state = useInbox({ enabled: true, role: 'student', accessCode, identityKey: accessCode });
      return React.createElement('p', null, state.threads.map(item => item.studentName).join(','));
    }
    await act(async () => root.render(React.createElement(InboxHarness, { accessCode: 'HS001' })));
    await act(async () => subscriptions[0].next([first]));
    assert.match(win.document.body.textContent, /Học sinh một/);
    await act(async () => root.render(React.createElement(InboxHarness, { accessCode: 'HS002' })));
    assert.equal(subscriptions[0].closed, true);
    await act(async () => subscriptions[0].next([first]));
    assert.equal(win.document.body.textContent.includes('Học sinh một'), false);
    await act(async () => subscriptions[1].next([second]));
    assert.match(win.document.body.textContent, /Học sinh hai/);
  } finally {
    if (root) await act(async () => root.unmount());
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
    win.close(); await rm(dir, { recursive: true, force: true });
  }
});
