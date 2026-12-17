// Vercel Serverless Function: /api/ai.js (v29)
const { isOwnerRequest, isSameOrigin } = require('../server/owner-session');
const { createChatEngine } = require('../server/chat-engine');
// Smart Auto-Router & Failover Proxy:
// Gemini + Grok (xAI) + Groq + OpenAI + Tavily + Nano Banana 2.1 + HF FLUX.1 Fallback + Google Veo


async function callAutonomousMind(endpoint, payload = null, method = "POST") {
  const baseUrl = String(process.env.MIND_API_URL || process.env.AUTONOMOUS_MIND_API_URL || '').replace(/\/+$/, '');
  const apiKey = String(process.env.MIND_API_KEY || process.env.AUTONOMOUS_MIND_API_TOKEN || '');

  if (!baseUrl || !apiKey) throw new Error("إعدادات العقل المستقل غير مكتملة في البيئة.");

  const verb = String(method || 'POST').toUpperCase();
  if (!['GET', 'POST'].includes(verb)) throw new Error('طريقة طلب غير مدعومة للعقل المستقل.');

  let base;
  let target;
  try {
    base = new URL(baseUrl);
    target = new URL(String(endpoint || ''), baseUrl + '/');
  } catch (_) {
    throw new Error('رابط العقل المستقل غير صالح.');
  }

  const allowedMethods = { '/goals/execute': 'POST', '/episodes': 'GET', '/policy': 'GET' };
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash ||
      target.origin !== base.origin || !Object.prototype.hasOwnProperty.call(allowedMethods, target.pathname) ||
      allowedMethods[target.pathname] !== verb || target.hash) {
    throw new Error('مسار أو رابط العقل المستقل غير مسموح.');
  }
  if (target.pathname === '/episodes') {
    const keys = Array.from(target.searchParams.keys());
    const limit = target.searchParams.get('limit');
    if (keys.some(key => key !== 'limit') ||
        (limit !== null && (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100))) {
      throw new Error('حد نتائج الذاكرة يجب أن يكون بين 1 و100.');
    }
  } else if (target.search) {
    throw new Error('المعاملات غير مسموح بها لهذا المسار.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(target.toString(), {
      method: verb,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'X-API-Key': apiKey
      },
      body: verb !== 'GET' && payload !== null ? JSON.stringify(payload) : undefined,
      signal: controller.signal
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error('فشل التحقق من مفتاح العقل المستقل (تأكد من API Key).');
    }
    if (!res.ok) throw new Error(`خطأ من العقل المستقل: HTTP ${res.status}`);
    try {
      return await res.json();
    } catch (_) {
      throw new Error('استجابة العقل المستقل ليست JSON صالحًا.');
    }
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = async function handler(req, res) {
  // CORS is browser policy, not authentication. Configure exact frontend origins in
  // SADEEM_ALLOWED_ORIGINS (comma-separated); same-origin requests need no CORS header.
  const origin = String(req.headers.origin || '');
  const allowedOrigins = String(process.env.SADEEM_ALLOWED_ORIGINS || '')
    .split(',').map(value => value.trim()).filter(Boolean);
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    if (origin && !allowedOrigins.includes(origin)) return res.status(403).end();
    return res.status(204).end();
  }
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  // Best-effort per-instance abuse guard. For durable/global quotas, configure
  // Vercel Firewall or an external rate-limit store; serverless memory is not shared.
  const now = Date.now();
  const clientKey = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown').split(',')[0].trim();
  globalThis.__sadeemAiRateLimit ||= new Map();
  const rateStore = globalThis.__sadeemAiRateLimit;
  const rateEntry = rateStore.get(clientKey) || { start: now, count: 0 };
  if (now - rateEntry.start > 60_000) { rateEntry.start = now; rateEntry.count = 0; }
  rateEntry.count += 1;
  rateStore.set(clientKey, rateEntry);
  if (rateEntry.count > 30) return res.status(429).json({ ok: false, error: 'طلبات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.' });
  if (rateStore.size > 5000) {
    for (const [key, value] of rateStore) if (now - value.start > 60_000) rateStore.delete(key);
  }

  const env = {
    gemini: process.env.GEMINI_API_KEY || '',
    grok: process.env.XAI_API_KEY || process.env.GROK_API_KEY || '',
    groq: process.env.GROQ_API_KEY || '',
    openai: process.env.OPENAI_API_KEY || '',
    tavily: process.env.TAVILY_API_KEY || '',
    hf: process.env.HF_TOKEN || process.env.HUGGINGFACE_TOKEN || '',
    openrouter: process.env.OPENROUTER_API_KEY || '',
    // Keep the existing Vercel `Deep` variable as a backward-compatible alias.
    deepseek: process.env.DEEPSEEK_API_KEY || process.env.Deep || ''
  };

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ ok: false, error: 'Invalid request body' });
    }
    const action = body.action || 'chat';
    const allowedActions = new Set(['status', 'tavily_search', 'tavily_extract', 'embed', 'tts', 'image', 'video', 'video_status', 'chat']);
    if (!allowedActions.has(action)) return res.status(400).json({ ok: false, error: 'Unsupported action' });

    // Expensive media/extraction operations are private owner capabilities.
    // Normal chat, status, web search, and local-search embeddings remain available.
    const ownerOnlyActions = new Set(['tavily_extract', 'tts', 'image', 'video', 'video_status']);
    if (ownerOnlyActions.has(action)) {
      if (!isSameOrigin(req)) return res.status(403).json({ ok: false, error: 'طلب غير موثوق المصدر.' });
      if (!isOwnerRequest(req)) {
        return res.status(401).json({ ok: false, error: 'سجّل دخول المالك أولًا لاستخدام أدوات الوسائط والاستخراج.' });
      }
    }
    const textFields = ['query', 'url', 'text', 'scriptText', 'prompt', 'systemPrompt', 'userPrompt', 'operationName'];
    for (const field of textFields) {
      if (body[field] !== undefined && typeof body[field] !== 'string') {
        return res.status(400).json({ ok: false, error: 'Invalid ' + field });
      }
      if (typeof body[field] === 'string' && body[field].length > 20_000) {
        return res.status(413).json({ ok: false, error: field + ' is too long' });
      }
    }
    const maxTokensInput = Number(body.maxTokens || 1400);
    if (!Number.isFinite(maxTokensInput) || maxTokensInput < 1) {
      return res.status(400).json({ ok: false, error: 'Invalid maxTokens' });
    }
    body.maxTokens = Math.min(Math.floor(maxTokensInput), 2048);
    if (body.maxResults !== undefined) {
      const maxResults = Number(body.maxResults);
      if (!Number.isFinite(maxResults) || maxResults < 1) return res.status(400).json({ ok: false, error: 'Invalid maxResults' });
      body.maxResults = Math.min(Math.floor(maxResults), 5);
    }
    if (body.topic !== undefined && !['general', 'news', 'finance'].includes(body.topic)) {
      return res.status(400).json({ ok: false, error: 'Invalid topic' });
    }
    if (body.days !== undefined) {
      const days = Number(body.days);
      if (!Number.isInteger(days) || days < 1 || days > 365) return res.status(400).json({ ok: false, error: 'Invalid days' });
      body.days = days;
    }
    if (body.timeRange !== undefined && !['day', 'week', 'month', 'year'].includes(body.timeRange)) {
      return res.status(400).json({ ok: false, error: 'Invalid timeRange' });
    }
    if (action === 'image' && String(body.prompt || '').length > 4000) {
      return res.status(413).json({ ok: false, error: 'Image prompt is too long' });
    }
    if (action === 'video' && String(body.prompt || '').length > 4000) {
      return res.status(413).json({ ok: false, error: 'Video prompt is too long' });
    }

    if (action === 'status') {
      return res.status(200).json({
        ok: true,
        providers: {
          gemini: Boolean(env.gemini),
          grok: Boolean(env.grok),
          groq: Boolean(env.groq),
          openai: Boolean(env.openai),
          tavily: Boolean(env.tavily),
          hf_image: Boolean(env.hf),
          openrouter: Boolean(env.openrouter),
          deepseek: Boolean(env.deepseek),
          video: Boolean(env.gemini)
        }
      });
    }

    if (action === 'tavily_search') {
      if (!env.tavily) return res.status(400).json({ ok: false, error: 'TAVILY_API_KEY not configured on server' });
      const r = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: env.tavily,
          query: body.query || '',
          search_depth: 'advanced',
          max_results: body.maxResults || 4,
          include_answer: false,
          ...(body.topic ? { topic: body.topic } : {}),
          ...(body.days ? { days: body.days } : {}),
          ...(body.timeRange ? { time_range: body.timeRange } : {})
        })
      });
      const data = await r.json();
      if (!r.ok) return res.status(r.status).json({ ok: false, error: data.detail || 'Tavily search error' });
      return res.status(200).json({ ok: true, results: data.results || [] });
    }

    if (action === 'tavily_extract') {
      if (!env.tavily) return res.status(400).json({ ok: false, error: 'TAVILY_API_KEY not configured on server' });
      const r = await fetch('https://api.tavily.com/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: env.tavily,
          urls: [body.url],
          extract_depth: 'basic',
          format: 'text'
        })
      });
      const data = await r.json();
      if (!r.ok) return res.status(r.status).json({ ok: false, error: data.detail || 'Tavily extract error' });
      return res.status(200).json({ ok: true, results: data.results || [] });
    }

    if (action === 'embed') {
      if (!env.gemini) return res.status(400).json({ ok: false, error: 'GEMINI_API_KEY not configured' });
      for (const m of ['gemini-embedding-001', 'gemini-embedding-2']) {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:embedContent?key=${encodeURIComponent(env.gemini)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: { parts: [{ text: String(body.text || '').slice(0, 2000) }] },
            outputDimensionality: 768
          })
        });
        if (r.ok) {
          const d = await r.json();
          if (d.embedding?.values) return res.status(200).json({ ok: true, values: d.embedding.values });
        }
      }
      return res.status(502).json({ ok: false, error: 'Embedding failed' });
    }

    if (action === 'tts') {
      if (!env.gemini) return res.status(400).json({ ok: false, error: 'GEMINI_API_KEY not configured' });
      for (const m of ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts']) {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(env.gemini)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: body.scriptText || '' }] }],
            generationConfig: { responseModalities: ['AUDIO'], speechConfig: body.speechConfig }
          })
        });
        if (r.ok) {
          const d = await r.json();
          const part = (d.candidates?.[0]?.content?.parts || []).find(pt => pt.inlineData && pt.inlineData.data);
          if (part) return res.status(200).json({ ok: true, inlineData: part.inlineData, provider: 'gemini-tts' });
        }
      }
      return res.status(502).json({ ok: false, error: 'توليد الصوت غير متاح على هذا المفتاح حالياً.' });
    }

    if (action === 'image') {
      const refImg = body.referenceImage || null;
      const parts = [{ text: body.prompt || 'Create a high quality visual' }];
      if (refImg && refImg.base64) {
        parts.push({ inline_data: { mime_type: refImg.mimeType || 'image/jpeg', data: refImg.base64 } });
      }

      let lastErr = '';
      if (env.gemini) {
        const nanoModels = [
          'gemini-nano-banana-2.1',
          'gemini-3.1-flash-lite-image',
          'gemini-2.5-flash-image',
          'gemini-3-pro-image'
        ];
        for (const im of nanoModels) {
          try {
            const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${im}:generateContent?key=${encodeURIComponent(env.gemini)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ role: 'user', parts }],
                generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
              })
            });
            if (r.ok) {
              const d = await r.json();
              const imgPart = (d.candidates?.[0]?.content?.parts || []).find(p => p.inlineData && p.inlineData.data);
              if (imgPart) {
                return res.status(200).json({
                  ok: true,
                  base64: imgPart.inlineData.data,
                  mimeType: imgPart.inlineData.mimeType || 'image/png',
                  provider: 'Nano Banana (' + im + ')'
                });
              }
            } else {
              const eTxt = await r.text().catch(() => '');
              lastErr = `${r.status}: ${eTxt.slice(0, 120)}`;
            }
          } catch (e) {
            lastErr = e.message;
          }
        }
      }

      // Automatic Failover to Hugging Face FLUX.1-schnell for text-to-image when Nano Banana returns 429/unavailable
      if (env.hf && !(refImg && refImg.base64)) {
        try {
          const hfResp = await fetch('https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${env.hf}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ inputs: body.prompt || 'A clean high quality photo' })
          });
          if (hfResp.ok) {
            const arrBuf = await hfResp.arrayBuffer();
            const b64 = Buffer.from(arrBuf).toString('base64');
            const ct = hfResp.headers.get('content-type') || 'image/png';
            if (b64) {
              return res.status(200).json({
                ok: true,
                base64: b64,
                mimeType: ct,
                provider: 'FLUX.1-schnell (HF Failover)'
              });
            }
          } else {
            lastErr += ` | HF ${hfResp.status}`;
          }
        } catch (e) {
          lastErr += ' | HF: ' + e.message;
        }
      }

      return res.status(502).json({
        ok: false,
        error: refImg && refImg.base64
          ? 'تعديل الصور الشخصية عبر نانو بنانا يحتاج تفعيل الباقة المدفوعة على مفتاح Gemini (حصة المجاني 429).'
          : `تعذر توليد الصورة (${lastErr || 'أضف HF_TOKEN مجاني في Vercel أو فعّل الدفع على Gemini'}).`
      });
    }

    if (action === 'video') {
      if (env.gemini) {
        for (const vm of ['veo-3.0-generate-preview', 'veo-2.0-generate-001']) {
          try {
            const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${vm}:predictLongRunning?key=${encodeURIComponent(env.gemini)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                instances: [{ prompt: body.prompt || '' }],
                parameters: { aspectRatio: body.aspectRatio || '9:16', personGeneration: 'allow_adult' }
              })
            });
            if (r.ok) {
              const d = await r.json();
              if (d.name) {
                return res.status(200).json({ ok: true, operationName: d.name, provider: 'Google Veo (' + vm + ')' });
              }
            }
          } catch (e) {}
        }
      }
      return res.status(200).json({
        ok: false,
        needsUpgrade: true,
        error: 'توليد الفيديو المباشر (Google Veo) يحتاج تفعيل الدفع على مفتاح Gemini — تم تجهيز السيناريو وبرومبت الفيديو جاهزاً.'
      });
    }

    if (action === 'video_status') {
      if (!env.gemini || !body.operationName) return res.status(400).json({ ok: false, error: 'Missing operationName' });
      const opUrl = `https://generativelanguage.googleapis.com/v1beta/${body.operationName}?key=${encodeURIComponent(env.gemini)}`;
      const r = await fetch(opUrl);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(r.status).json({ ok: false, error: d.error?.message || 'Status check failed' });
      const uri = d.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri || '';
      return res.status(200).json({ ok: true, done: Boolean(d.done), videoUri: uri });
    }

    // Unified chat runtime: keep /api/ai compatible while routing chat through
    // the same validated multi-message engine exposed by /api/chat.
    if (action === 'chat') {
      try {
        const engine = createChatEngine();
        const result = await engine.run({
          systemPrompt: body.systemPrompt || '',
          ...(Array.isArray(body.messages) ? { messages: body.messages } : { userPrompt: body.userPrompt || '' }),
          imageObj: body.imageObj || null,
          routeHint: body.routeHint || 'auto',
          maxTokens: body.maxTokens || 1400
        });
        return res.status(200).json({
          ok: true,
          text: result.text,
          provider: result.provider,
          meta: result.meta
        });
      } catch (error) {
        const status = Number.isInteger(error.statusCode) ? error.statusCode
          : Number.isInteger(error.status) ? error.status : 502;
        const safeStatus = status >= 400 && status <= 599 ? status : 502;
        const message = safeStatus === 400
          ? error.message
          : safeStatus === 503
            ? 'لم يتم إعداد مزود متوافق مع هذا الطلب على الخادم.'
            : 'تعذر الرد من مزودي الذكاء الاصطناعي المتاحين. راجع إعدادات المزود وسجلات التشغيل.';
        return res.status(safeStatus).json({ ok: false, error: message });
      }
    }

    // ACTION: chat — Smart Auto-Routing + Automatic Failover
    const systemPrompt = body.systemPrompt || '';
    const userPrompt = body.userPrompt || '';
    const maxTokens = body.maxTokens || 1400;
    const imageObj = body.imageObj || null;
    const hasMedia = Boolean(imageObj && (imageObj.base64 || imageObj.fileUri));
    const routeHint = body.routeHint || 'gemini';

    const order = hasMedia
      ? ['gemini', 'openai', 'openrouter', 'grok', 'groq']
      : (routeHint === 'deepseek'
          ? ['deepseek', 'gemini', 'openrouter', 'grok', 'groq', 'openai']
          : routeHint === 'grok'
            ? ['grok', 'openrouter', 'gemini', 'deepseek', 'groq', 'openai']
            : ['gemini', 'deepseek', 'openrouter', 'grok', 'groq', 'openai']);

    const errors = [];

    for (const provider of order) {
      if (provider === 'gemini' && env.gemini) {
        try {
          const userParts = [{ text: userPrompt }];
          if (imageObj?.fileUri) userParts.push({ file_data: { file_uri: imageObj.fileUri } });
          else if (imageObj?.base64 && imageObj?.mimeType) userParts.push({ inline_data: { mime_type: imageObj.mimeType, data: imageObj.base64 } });

          const geminiModels = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];
          for (const gm of geminiModels) {
            const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent?key=${encodeURIComponent(env.gemini)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                system_instruction: { parts: [{ text: systemPrompt }] },
                contents: [{ role: 'user', parts: userParts }],
                generationConfig: { temperature: 0.25, maxOutputTokens: maxTokens }
              })
            });
            if (r.ok) {
              const d = await r.json();
              const text = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
              if (text) return res.status(200).json({ ok: true, text, provider: 'Gemini (' + gm + ')' });
              errors.push('gemini ' + gm + ': empty response');
            } else {
              const detail = await r.text().catch(() => '');
              errors.push('gemini ' + gm + ' HTTP ' + r.status + (detail ? ': ' + detail.slice(0, 220) : ''));
              // A 404 is model-specific; try the next configured candidate. A 429/503 may also
              // affect other models, but allow the short fallback list to be tested.
            }
          }
        } catch (e) { errors.push('gemini: ' + e.message); }
      }

      if (provider === 'deepseek' && env.deepseek && !hasMedia) {
        try {
          const r = await fetch('https://api.deepseek.com/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${env.deepseek}`
            },
            body: JSON.stringify({
              model: 'deepseek-flash',
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
              ],
              max_tokens: maxTokens,
              temperature: 0.3,
              thinking: { type: 'disabled' },
              stream: false
            })
          });
          if (r.ok) {
            const d = await r.json();
            const text = (d.choices?.[0]?.message?.content || '').trim();
            if (text) return res.status(200).json({ ok: true, text, provider: 'DeepSeek (deepseek-flash)' });
            errors.push('deepseek: empty response');
          } else {
            const detail = await r.text().catch(() => '');
            errors.push('deepseek HTTP ' + r.status + (detail ? ': ' + detail.slice(0, 220) : ''));
          }
        } catch (e) { errors.push('deepseek: ' + e.message); }
      }

      if (provider === 'grok' && env.grok && !hasMedia) {
        try {
          const r = await fetch('https://api.x.ai/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${env.grok}` },
            body: JSON.stringify({
              model: 'grok-3-mini',
              messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
              max_tokens: maxTokens,
              temperature: 0.3
            })
          });
          if (r.ok) {
            const d = await r.json();
            const text = (d.choices?.[0]?.message?.content || '').trim();
            if (text) return res.status(200).json({ ok: true, text, provider: 'Grok' });
          }
          errors.push('grok error ' + r.status);
        } catch (e) { errors.push('grok: ' + e.message); }
      }

      if (provider === 'openrouter' && env.openrouter && (!hasMedia || (imageObj?.base64 && imageObj?.mimeType?.startsWith('image/')))) {
        // Use OpenRouter's auto router first so it can select a currently available
        // model; image requests are sent as OpenAI-compatible multimodal content.
        const orModels = ['openrouter/auto', 'google/gemma-3-27b-it:free'];
        for (const orm of orModels) {
          try {
            const userContent = imageObj?.base64 && imageObj?.mimeType?.startsWith('image/')
              ? [
                  { type: 'text', text: userPrompt },
                  { type: 'image_url', image_url: { url: `data:${imageObj.mimeType};base64,${imageObj.base64}` } }
                ]
              : userPrompt;
            const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${env.openrouter}`,
                'HTTP-Referer': 'https://sadeem-ai-mu.vercel.app',
                'X-Title': 'Sadeem AI'
              },
              body: JSON.stringify({
                model: orm,
                messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
                max_tokens: maxTokens,
                temperature: 0.3
              })
            });
            if (r.ok) {
              const d = await r.json();
              const raw = d.choices?.[0]?.message?.content || '';
              const text = (typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.map(p => p.text || '').join('') : '').trim();
              if (text) return res.status(200).json({ ok: true, text, provider: 'OpenRouter (' + orm + ')' });
              errors.push('openrouter ' + orm + ': empty response');
            } else {
              const detail = await r.text().catch(() => '');
              errors.push('openrouter ' + orm + ' HTTP ' + r.status + (detail ? ': ' + detail.slice(0, 220) : ''));
            }
          } catch (e) { errors.push('openrouter ' + orm + ': ' + e.message); }
        }
      }

      if (provider === 'groq' && env.groq && !hasMedia) {
        try {
          const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${env.groq}` },
            body: JSON.stringify({
              model: 'llama-3.3-70b-versatile',
              messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
              max_tokens: maxTokens,
              temperature: 0.3
            })
          });
          if (r.ok) {
            const d = await r.json();
            const text = (d.choices?.[0]?.message?.content || '').trim();
            if (text) return res.status(200).json({ ok: true, text, provider: 'Groq' });
          }
          errors.push('groq error ' + r.status);
        } catch (e) { errors.push('groq: ' + e.message); }
      }

      if (provider === 'openai' && env.openai) {
        try {
          const content = imageObj?.base64 && imageObj?.mimeType?.startsWith('image/')
            ? [{ type: 'text', text: userPrompt }, { type: 'image_url', image_url: { url: `data:${imageObj.mimeType};base64,${imageObj.base64}` } }]
            : userPrompt;
          const r = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${env.openai}` },
            body: JSON.stringify({
              model: 'gpt-4o-mini',
              messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content }],
              max_tokens: maxTokens,
              temperature: 0.3
            })
          });
          if (r.ok) {
            const d = await r.json();
            const text = (d.choices?.[0]?.message?.content || '').trim();
            if (text) return res.status(200).json({ ok: true, text, provider: 'OpenAI' });
          }
          errors.push('openai error ' + r.status);
        } catch (e) { errors.push('openai: ' + e.message); }
      }
    }

    return res.status(502).json({
      ok: false,
      error: errors.length ? `تعذر الرد من المزودين المتاحين (${errors.join(', ')})` : 'لم يتم إضافة مفاتيح API على سيرفر Vercel بعد.'
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};

module.exports.callAutonomousMind = callAutonomousMind;
