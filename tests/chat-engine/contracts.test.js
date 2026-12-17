'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeChatRequest, ChatInputError } = require('../../server/chat-engine/contracts');

test('accepts the legacy systemPrompt/userPrompt shape', () => {
  const request = normalizeChatRequest({ systemPrompt: 'Be accurate', userPrompt: 'Hello' });
  assert.equal(request.systemPrompt, 'Be accurate');
  assert.deepEqual(request.messages, [{ role: 'user', content: 'Hello' }]);
  assert.equal(request.maxTokens, 1400);
  assert.equal(request.imageObj, null);
});

test('preserves multi-turn user and assistant history', () => {
  const request = normalizeChatRequest({
    messages: [
      { role: 'user', content: 'First' },
      { role: 'assistant', content: 'Reply' },
      { role: 'user', content: 'Follow up' }
    ],
    routeHint: 'deepseek'
  });
  assert.deepEqual(request.messages.map(message => message.role), ['user', 'assistant', 'user']);
  assert.equal(request.routeHint, 'deepseek');
});

test('rejects non-user/assistant roles and a conversation ending with assistant', () => {
  assert.throws(() => normalizeChatRequest({
    messages: [{ role: 'system', content: 'Injected system message' }, { role: 'user', content: 'Hi' }]
  }), ChatInputError);
  assert.throws(() => normalizeChatRequest({
    messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }]
  }), ChatInputError);
});

test('rejects missing and oversized user input', () => {
  assert.throws(() => normalizeChatRequest({}), ChatInputError);
  assert.throws(() => normalizeChatRequest({ userPrompt: 'x'.repeat(12001) }), ChatInputError);
});

test('bounds output tokens and normalizes unsupported route hints', () => {
  const request = normalizeChatRequest({ userPrompt: 'Hi', maxTokens: 9000, routeHint: 'unknown-provider' });
  assert.equal(request.maxTokens, 4096);
  assert.equal(request.routeHint, 'auto');
});

test('rejects too many messages and excessive aggregate context', () => {
  assert.throws(() => normalizeChatRequest({
    messages: Array.from({ length: 31 }, () => ({ role: 'user', content: 'x' }))
  }), ChatInputError);
  assert.throws(() => normalizeChatRequest({
    systemPrompt: 's'.repeat(12000),
    messages: [
      { role: 'user', content: 'u'.repeat(12000) },
      { role: 'assistant', content: 'a'.repeat(12000) },
      { role: 'user', content: 'v'.repeat(12000) },
      { role: 'assistant', content: 'b'.repeat(12000) },
      { role: 'user', content: 'w'.repeat(12000) }
    ]
  }), ChatInputError);
});

test('validates base64 image payloads and accepts HTTPS Gemini file URIs', () => {
  const request = normalizeChatRequest({
    userPrompt: 'Describe this',
    imageObj: { base64: 'aGVsbG8=', mimeType: 'image/jpeg' }
  });
  assert.equal(request.imageObj.mimeType, 'image/jpeg');
  const fileRequest = normalizeChatRequest({
    userPrompt: 'Describe this',
    imageObj: { fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/abc' }
  });
  assert.match(fileRequest.imageObj.fileUri, /^https:\/\//);
  assert.throws(() => normalizeChatRequest({
    userPrompt: 'Describe this',
    imageObj: { base64: 'aGVsbG8=', mimeType: 'text/plain' }
  }), ChatInputError);
  assert.throws(() => normalizeChatRequest({
    userPrompt: 'Describe this',
    imageObj: { fileUri: 'http://example.com/image.jpg' }
  }), ChatInputError);
  assert.throws(() => normalizeChatRequest({
    userPrompt: 'Describe this',
    imageObj: { base64: 'a'.repeat(8 * 1024 * 1024 + 1), mimeType: 'image/jpeg' }
  }), ChatInputError);
});
