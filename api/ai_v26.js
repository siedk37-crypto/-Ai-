// Vercel Serverless Function: /api/ai.js (v26)
// Smart Auto-Router & Failover Proxy:
// Gemini + Grok (xAI) + Groq + OpenAI + Tavily + Nano Banana 2.1 + Veo

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  const env = {
    gemini: process.env.GEMINI_API_KEY || '',
    grok: process.env.XAI_API_KEY || process.env.GROK_API_KEY || '',
    groq: process.env.GROQ_API_KEY || '',
    openai: process.env.OPENAI_API_KEY || '',
    tavily: process.env.TAVILY_API_KEY || '',
    fal: process.env.FAL_KEY || ''
  };

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const action = body.action || 'chat';

    if (action === 'status') {
      return res.status(200).json({
        ok: true,
        providers: {
          gemini: Boolean(env.gemini),
          grok: Boolean(env.grok),
          groq: Boolean(env.groq),
          openai: Boolean(env.openai),
          tavily: Boolean(env.tavily),
          video: Boolean(env.gemini || env.fal)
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
          include_answer: false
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
      if (!env.gemini) return res.status(400).json({ ok: false, error: 'GEMINI_API_KEY not configured' });
      const refImg = body.referenceImage || null;
      const parts = [{ text: body.prompt || 'Create a high quality visual' }];
      if (refImg && refImg.base64) {
        parts.push({ inline_data: { mime_type: refImg.mimeType || 'image/jpeg', data: refImg.base64 } });
      }

      // Nano Banana 2.1 -> Nano Banana 2 Lite -> Nano Banana (2.5 Flash Image) -> Nano Banana Pro
      const nanoModels = [
        'gemini-nano-banana-2.1',
        'gemini-3.1-flash-lite-image',
        'gemini-2.5-flash-image',
        'gemini-3-pro-image'
      ];
      let lastErr = '';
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
                provider: 'nano-banana (' + im + ')'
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
      return res.status(502).json({
        ok: false,
        error: `تعذر توليد الصورة عبر نانو بنانا (${lastErr || 'تأكد من تفعيل الباقة المدفوعة على مفتاح Gemini'}).`
      });
    }

    if (action === 'video') {
      // Attempt Google Veo via Gemini API if enabled on key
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
                return res.status(200).json({ ok: true, operationName: d.name, provider: 'google-veo (' + vm + ')' });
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

    // ACTION: chat — Smart Auto-Routing + Automatic Failover
    const systemPrompt = body.systemPrompt || '';
    const userPrompt = body.userPrompt || '';
    const maxTokens = body.maxTokens || 1400;
    const imageObj = body.imageObj || null;
    const hasMedia = Boolean(imageObj && (imageObj.base64 || imageObj.fileUri));
    const routeHint = body.routeHint || 'gemini';

    const order = hasMedia
      ? ['gemini', 'openai', 'grok', 'groq']
      : (routeHint === 'grok' ? ['grok', 'gemini', 'groq', 'openai'] : ['gemini', 'grok', 'groq', 'openai']);

    const errors = [];

    for (const provider of order) {
      if (provider === 'gemini' && env.gemini) {
        try {
          const userParts = [{ text: userPrompt }];
          if (imageObj?.fileUri) userParts.push({ file_data: { file_uri: imageObj.fileUri } });
          else if (imageObj?.base64 && imageObj?.mimeType) userParts.push({ inline_data: { mime_type: imageObj.mimeType, data: imageObj.base64 } });

          for (const gm of ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-2.5-flash']) {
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
              if (text) return res.status(200).json({ ok: true, text, provider: 'Gemini' });
            }
          }
          errors.push('gemini quota/error');
        } catch (e) { errors.push('gemini: ' + e.message); }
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
