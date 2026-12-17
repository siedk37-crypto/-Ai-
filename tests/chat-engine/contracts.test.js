'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeChatRequest, ChatInputError } = require('../../server/chat-engine/contracts');

test('accepts a bounded multi-turn conversation', () => {
  const request = normalizeChatRequest({
    systemPrompt: 'Be concise',
    messages: [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi' },
      { role: 'user', content: 'Continue' }
    ],
    routeHint: 'deepseek',
    maxTokens: 600
  });
  assert.equal(request.messages.length, 3);
  assert.equal(request.routeHint, 'deepseek');
  assert.equal(request.maxTokens, 600);
});

test('keeps legacy single-prompt requests compatible', () => {
  const request = normalizeChatRequest({ userPrompt: 'Hello' });
  assert.deepEqual(request.messages, [{ role: 'user', content: 'Hello' }]);
  assert.equal(request.imageObj, null);
});

test('rejects a conversation whose last message is not from the user', () => {
  assert.throws(
    () => normalizeChatRequest({ messages: [{ role: 'assistant', content: 'No user turn' }] }),
    ChatInputError
  );
});

test('rejects unsupported roles and oversized conversation context', () => {
  assert.throws(() => normalizeChatRequest({
    messages: [{ role: 'system', content: 'not allowed' }, { role: 'user', content: 'Hi' }]
  }), ChatInputError);
  assert.throws(() => normalizeChatRequest({
    messages: [{ role: 'user', content: 'x'.repeat(12001) }]
  }), ChatInputError);
});

test('validates image payloads and accepts base64 image input', () => {
  const request = normalizeChatRequest({
    userPrompt: 'Describe this',
    imageObj: { base64: 'aGVsbG8=', mimeType: 'image/jpeg' }
  });
  assert.equal(request.imageObj.mimeType, 'image/jpeg');
  assert.throws(() => normalizeChatRequest({
    userPrompt: 'Describe this',
    imageObj: { base64: 'aGVsbG8=', mimeType: 'text/plain' }
  }), ChatInputError);
  assert.throws(() => normalizeChatRequest({
    userPrompt: 'Describe this',
    imageObj: { fileUri: 'http://example.com/image.jpg' }
  }), ChatInputError);
});
