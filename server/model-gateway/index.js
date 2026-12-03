'use strict';

const PROVIDERS = ['gemini', 'openrouter', 'grok', 'groq', 'openai'];

function providerKeys(env) {
  return {
    gemini: env.GEMINI_API_KEY || '',
    openrouter: env.OPENROUTER_API_KEY || '',
    grok: env.XAI_API_KEY || env.GROK_API_KEY || '',
    groq: env.GROQ_API_KEY || '',
    openai: env.OPENAI_API_KEY || ''
  };
}

function providerOrder(routeHint) {
  if (routeHint && routeHint !== 'auto' && PROVIDERS.includes(routeHint)) {
    return [routeHint, ...PROVIDERS.filter(name => name !== routeHint)];
  }
  return [...PROVIDERS];
}

function createAbortController(parentSignal, timeoutMs) {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(parentSignal && parentSignal.reason);
  if (parentSignal) {
    if (parentSignal.aborted) abortFromParent();
    else parentSignal.addEventListener('abort', abortFromParent, { once: true });
  }
  const timer = setTimeout(() => controller.abort(new Error('Provider request timed out')), timeoutMs);
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener('abort', abortFromParent);
    }
  };
}

async function fetchJson(fetchImpl, url, options, parentSignal, timeoutMs) {
  const scoped = createAbortController(parentSignal, timeoutMs);
  try {
    const response = await fetchImpl(url, { ...options, signal: scoped.signal });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch (_) {}
    if (!response.ok) {
      const error = new Error('HTTP ' + response.status);
      error.status = response.status;
      throw error;
    }
    return data;
  } finally {
    scoped.cleanup();
  }
}

function openAiMessages(request) {
  const messages = [];
  if (request.systemPrompt) messages.push({ role: 'system', content: request.systemPrompt });
  for (const message of request.messages) {
    messages.push({ role: message.role, content: message.content });
  }
  return messages;
}

function extractOpenAiText(data) {
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : '';
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) return content.map(part => part && part.text || '').join('').trim();
  return '';
}

function createModelGateway(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs || 25000;
  const keys = providerKeys(env);

  async function callGemini(request, signal) {
    const contents = request.messages.map(message => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }]
    }));
    const models = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];
    const errors = [];
    for (const model of models) {
      try {
        const data = await fetchJson(fetchImpl,
          'https://generativelanguage.googleapis.com/v1beta/models/' + model +
            ':generateContent?key=' + encodeURIComponent(keys.gemini),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...(request.systemPrompt ? { system_instruction: { parts: [{ text: request.systemPrompt }] } } : {}),
              contents,
              generationConfig: { temperature: 0.25, maxOutputTokens: request.maxTokens }
            })
          }, signal, timeoutMs);
        const text = (data.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('').trim();
        if (text) return { text, provider: 'Gemini (' + model + ')' };
        errors.push(model + ': empty response');
      } catch (error) {
        if (signal?.aborted) throw error;
        errors.push(model + ': HTTP ' + (error.status || 'network'));
      }
    }
    throw new Error(errors.join('; ') || 'Gemini unavailable');
  }

  async function callOpenAiCompatible(provider, request, signal) {
    const config = {
      openrouter: {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        models: ['openrouter/auto', 'google/gemma-3-27b-it:free'],
        extraHeaders: { 'HTTP-Referer': 'https://sadeem-ai-mu.vercel.app', 'X-Title': 'Sadeem AI' },
        label: 'OpenRouter'
      },
      grok: {
        url: 'https://api.x.ai/v1/chat/completions',
        models: ['grok-3-mini'],
        label: 'Grok'
      },
      groq: {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        models: ['llama-3.3-70b-versatile'],
        label: 'Groq'
      },
      openai: {
        url: 'https://api.openai.com/v1/chat/completions',
        models: ['gpt-4o-mini'],
        label: 'OpenAI'
      }
    }[provider];

    const errors = [];
    for (const model of config.models) {
      try {
        const data = await fetchJson(fetchImpl, config.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + keys[provider],
            ...(config.extraHeaders || {})
          },
          body: JSON.stringify({
            model,
            messages: openAiMessages(request),
            max_tokens: request.maxTokens,
            temperature: 0.3
          })
        }, signal, timeoutMs);
        const text = extractOpenAiText(data);
        if (text) return { text, provider: config.label + (provider === 'openrouter' ? ' (' + model + ')' : '') };
        errors.push(model + ': empty response');
      } catch (error) {
        if (signal?.aborted) throw error;
        errors.push(model + ': HTTP ' + (error.status || 'network'));
      }
    }
    throw new Error(errors.join('; ') || provider + ' unavailable');
  }

  async function complete(request, options = {}) {
    const signal = options.signal;
    const order = providerOrder(request.routeHint);
    const errors = [];
    let configured = 0;

    for (const provider of order) {
      if (!keys[provider]) continue;
      configured += 1;
      try {
        const result = provider === 'gemini'
          ? await callGemini(request, signal)
          : await callOpenAiCompatible(provider, request, signal);
        return { ...result, attempts: errors.length + 1 };
      } catch (error) {
        if (signal?.aborted) throw error;
        errors.push(provider + ': ' + error.message);
      }
    }

    const error = new Error(configured
      ? 'تعذر الرد من مزودي الذكاء الاصطناعي المتاحين.'
      : 'لم يتم إعداد أي مزود ذكاء اصطناعي على الخادم.');
    error.statusCode = configured ? 502 : 503;
    error.providerErrors = errors;
    throw error;
  }

  return {
    complete,
    getStatus() {
      return Object.fromEntries(Object.entries(keys).map(([name, key]) => [name, Boolean(key)]));
    }
  };
}

module.exports = { createModelGateway, providerOrder, providerKeys };
