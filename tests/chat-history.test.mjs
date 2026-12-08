import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatHistoryScope, createChatHistoryStore } from '../assets/chat-history.js';

function memory() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

test('chat saving starts off and isolates members, guest, and closet owners', () => {
  const storage = memory();
  const store = createChatHistoryStore(storage);
  const guest = chatHistoryScope('device:wardrobeA', null);
  const memberA = chatHistoryScope('device:wardrobeA', 'accountA');
  const memberB = chatHistoryScope('device:wardrobeA', 'accountB');
  const newCloset = chatHistoryScope('device:wardrobeB', 'accountA');
  assert.equal(chatHistoryScope('device:wardrobeA', undefined), null);
  assert.equal(chatHistoryScope(null, null), null);
  store.append(memberA, 'user', 'off by default');
  assert.equal(storage.getItem(memberA), null);
  store.setEnabled(memberA, true);
  store.append(memberA, 'user', '내일 코디');
  store.append(memberA, 'assistant', '면접 코디예요.');
  const reloaded = createChatHistoryStore(storage);
  assert.deepEqual(reloaded.read(memberA), {
    enabled: true, sent: 1,
    messages: [{ role: 'user', text: '내일 코디' }, { role: 'assistant', text: '면접 코디예요.' }],
  });
  for (const scope of [guest, memberB, newCloset]) assert.equal(reloaded.read(scope).enabled, false);
});

test('storage is bounded and clearing a chat deletes content and usage', () => {
  const storage = memory();
  const store = createChatHistoryStore(storage);
  const scope = chatHistoryScope('device:test', null);
  store.setEnabled(scope, true);
  for (let number = 1; number <= 18; number++) store.append(scope, 'user', String(number));
  store.append(scope, 'assistant', '한'.repeat(900));
  assert.equal(store.read(scope).sent, 18);
  assert.equal(store.read(scope).messages.length, 16);
  assert.equal(store.read(scope).messages[0].text, '4');
  assert.equal(store.read(scope).messages.at(-1).text.length, 800);
  assert.deepEqual(store.clear(scope), { enabled: true, sent: 0, messages: [] });
  store.append(scope, 'user', '다시 저장');
  store.setEnabled(scope, false);
  assert.equal(storage.getItem(scope), null);
  store.append(scope, 'assistant', '저장하면 안 되는 응답');
  assert.equal(storage.getItem(scope), null);
});
