'use strict';

const MAX_MESSAGES = 30;
const MAX_MESSAGE_CHARS = 12000;
const MAX_TOTAL_CHARS = 48000;
const MAX_SYSTEM_CHARS = 12000;
const MAX_IMAGE_BASE64_CHARS = 8 * 1024 * 1024;
const MAX_IMAGE_FILE_URI_CHARS = 2048;
const DEFAULT_MAX_TOKENS = 1400;
const MAX_OUTPUT_TOKENS = 4096;
const ALLOWED_HINTS = new Set(['auto', 'gemini', 'deepseek', 'grok', 'groq', 'openai', 'openrouter']);
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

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

function normalizeImage(imageObj) {
  if (imageObj == null) return null;
  if (!imageObj || typeof imageObj !== 'object' || Array.isArray(imageObj)) {
    throw new ChatInputError('imageObj must be an object');
  }

  const base64 = asBoundedString(imageObj.base64, MAX_IMAGE_BASE64_CHARS, 'imageObj.base64');
  const fileUri = asBoundedString(imageObj.fileUri, MAX_IMAGE_FILE_URI_CHARS, 'imageObj.fileUri');
  const mimeType = asBoundedString(imageObj.mimeType, 100, 'imageObj.mimeType').toLowerCase();

  if (!base64 && !fileUri) throw new ChatInputError('imageObj must contain base64 data or fileUri');
  if (base64 && !mimeType) throw new ChatInputError('imageObj.mimeType is required with base64 data');
  if (base64 && !ALLOWED_IMAGE_TYPES.has(mimeType)) throw new ChatInputError('Unsupported image MIME type');
  if (fileUri && !/^https:\/\//i.test(fileUri)) throw new ChatInputError('imageObj.fileUri must use HTTPS');

  return { ...(base64 ? { base64, mimeType } : {}), ...(fileUri ? { fileUri } : {}) };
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

  const imageObj = normalizeImage(body.imageObj);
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

  return { systemPrompt, messages, imageObj, maxTokens, routeHint };
}

module.exports = {
  ChatInputError,
  normalizeChatRequest,
  limits: {
    MAX_MESSAGES,
    MAX_MESSAGE_CHARS,
    MAX_TOTAL_CHARS,
    MAX_SYSTEM_CHARS,
    MAX_IMAGE_BASE64_CHARS,
    DEFAULT_MAX_TOKENS,
    MAX_OUTPUT_TOKENS
  }
};
