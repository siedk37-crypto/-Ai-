'use strict';

const MAX_MESSAGES = 30;
const MAX_MESSAGE_CHARS = 12000;
const MAX_TOTAL_CHARS = 48000;
const MAX_SYSTEM_CHARS = 12000;
const DEFAULT_MAX_TOKENS = 1400;
const MAX_OUTPUT_TOKENS = 4096;
const ALLOWED_HINTS = new Set(['auto', 'gemini', 'grok', 'groq', 'openai', 'openrouter']);

class ChatInputError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'ChatInputError';
    this.statusCode = statusCode;
  }
}

function asBoundedString(value, max, field, required = false) {
  if (value == null) {
    if (required) throw new ChatInputError(field + ' is required');
    return '';
  }
  if (typeof value !== 'string') throw new ChatInputError(field + ' must be a string');
  const normalized = value.trim();
  if (required && !normalized) throw new ChatInputError(field + ' is required');
  if (normalized.length > max) throw new ChatInputError(field + ' is too long');
  return normalized;
}

function normalizeChatRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ChatInputError('Request body must be a JSON object');
  }

  const systemPrompt = asBoundedString(body.systemPrompt, MAX_SYSTEM_CHARS, 'systemPrompt');
  let messages = [];

  if (Array.isArray(body.messages)) {
    if (body.messages.length > MAX_MESSAGES) {
      throw new ChatInputError('Too many conversation messages');
    }
    messages = body.messages.map((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new ChatInputError('Invalid message at index ' + index);
      }
      if (!['user', 'assistant'].includes(item.role)) {
        throw new ChatInputError('Only user and assistant message roles are accepted');
      }
      return {
        role: item.role,
        content: asBoundedString(item.content, MAX_MESSAGE_CHARS, 'messages[' + index + '].content', true)
      };
    });
  } else {
    const userPrompt = asBoundedString(body.userPrompt, MAX_MESSAGE_CHARS, 'userPrompt', true);
    messages = [{ role: 'user', content: userPrompt }];
  }

  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    throw new ChatInputError('The last conversation message must be from the user');
  }

  const totalChars = messages.reduce((sum, message) => sum + message.content.length, systemPrompt.length);
  if (totalChars > MAX_TOTAL_CHARS) {
    throw new ChatInputError('Conversation context is too large');
  }

  const rawTokens = Number(body.maxTokens);
  const maxTokens = Number.isFinite(rawTokens)
    ? Math.min(MAX_OUTPUT_TOKENS, Math.max(256, Math.floor(rawTokens)))
    : DEFAULT_MAX_TOKENS;

  const requestedHint = typeof body.routeHint === 'string' ? body.routeHint.toLowerCase() : 'auto';
  const routeHint = ALLOWED_HINTS.has(requestedHint) ? requestedHint : 'auto';

  return { systemPrompt, messages, maxTokens, routeHint };
}

module.exports = {
  ChatInputError,
  normalizeChatRequest,
  limits: {
    MAX_MESSAGES,
    MAX_MESSAGE_CHARS,
    MAX_TOTAL_CHARS,
    MAX_SYSTEM_CHARS,
    DEFAULT_MAX_TOKENS,
    MAX_OUTPUT_TOKENS
  }
};
