/**
 * Gemini Screen Translator - Background Script (Ultra-Fast & Token-Efficient)
 * Compatível exclusivamente com Firefox Desktop (Manifest V3)
 * Motores suportados:
 *  - Captura Livre (Alt+Shift+T) & Zona Fixa (Alt+Shift+Q):
 *      Escolha entre Gemini 3.5 Flash Lite ou Tesseract.js Local + Google Translate Gratuito (0 Tokens)
 *  - Tradução de Imagem Nano (Alt+Shift+Z):
 *      Pipeline Híbrido In-Context: OCR Visual + Tradução em Lote (Zero HTTP 429) + Canvas Topográfico
 */

const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

const DEFAULT_TARGET_LANG = 'Português do Brasil';
const GEMINI_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest'
];

const LANG_CODE_MAP = {
  'Português do Brasil': 'pt',
  'Inglês': 'en',
  'Espanhol': 'es',
  'Francês': 'fr',
  'Alemão': 'de',
  'Japonês': 'ja'
};

// Cache em memória de ultra-baixa latência (0ms para textos e capturas repetidas)
const TRANSLATION_CACHE = new Map();
const MAX_CACHE_ENTRIES = 300;

// Circuit breaker para evitar re-tentativas em endpoints com rate-limit (HTTP 429)
let gtxCooldownUntil = 0;
let dictChromeCooldownUntil = 0;

function getCachedTranslation(key) {
  if (!TRANSLATION_CACHE.has(key)) return undefined;
  const val = TRANSLATION_CACHE.get(key);
  // Atualiza ordem LRU
  TRANSLATION_CACHE.delete(key);
  TRANSLATION_CACHE.set(key, val);
  return val;
}

function setCachedTranslation(key, value) {
  if (TRANSLATION_CACHE.has(key)) {
    TRANSLATION_CACHE.delete(key);
  } else if (TRANSLATION_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = TRANSLATION_CACHE.keys().next().value;
    if (firstKey) TRANSLATION_CACHE.delete(firstKey);
  }
  TRANSLATION_CACHE.set(key, value);
}

/**
 * Helper de fetch com timeout seguro para evitar travamentos no service worker / background
 */
async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

/**
 * Executa requisição na API Gemini com fallback automático na cadeia de modelos válidos em caso de 404
 */
async function callGeminiWithFallback(apiKey, requestBody, timeoutMs = 15000) {
  let lastResult = null;
  for (const modelName of GEMINI_MODEL_CHAIN) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey.trim()}`;
    const response = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      },
      timeoutMs
    );
    let data = {};
    try {
      data = await response.json();
    } catch (_e) {}

    lastResult = { response, data, model: modelName };
    if (response.ok || response.status !== 404) {
      return lastResult;
    }
  }
  return lastResult;
}

/**
 * Envia uma ação para a aba ativa (START_SELECTION, REPEAT_FIXED_SELECTION ou START_NANO_SELECTION)
 */
async function sendActionToActiveTab(actionName) {
  try {
    const tabs = await browserAPI.tabs.query({ active: true, currentWindow: true });
    if (!tabs || tabs.length === 0) return;

    const activeTab = tabs[0];
    if (
      !activeTab.id ||
      activeTab.url?.startsWith('about:') ||
      activeTab.url?.startsWith('moz-extension:') ||
      activeTab.url?.startsWith('chrome:')
    ) {
      console.warn('Não é possível executar captura em páginas internas do navegador.');
      return;
    }

    try {
      await browserAPI.tabs.sendMessage(activeTab.id, { action: actionName });
    } catch (_err) {
      await browserAPI.scripting.insertCSS({
        target: { tabId: activeTab.id },
        files: ['content.css']
      });
      await browserAPI.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ['content.js']
      });
      await browserAPI.tabs.sendMessage(activeTab.id, { action: actionName });
    }
  } catch (error) {
    console.error(`Erro ao disparar ${actionName}:`, error);
  }
}

// 1. Ouvinte para atalhos de teclado (commands)
browserAPI.commands.onCommand.addListener((command) => {
  if (command === 'toggle-selection') {
    sendActionToActiveTab('START_SELECTION');
  } else if (command === 'repeat-fixed-selection') {
    sendActionToActiveTab('REPEAT_FIXED_SELECTION');
  } else if (command === 'nano-image-translation') {
    sendActionToActiveTab('START_NANO_SELECTION');
  }
});

// 2. Ouvinte para o clique no ícone da barra de ferramentas
if (browserAPI.action && browserAPI.action.onClicked) {
  browserAPI.action.onClicked.addListener(() => {
    sendActionToActiveTab('START_SELECTION');
  });
}

// 3. Ouvinte de mensagens do content script e options page
browserAPI.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === 'CAPTURE_TAB') {
    handleCaptureTab().then(sendResponse).catch((err) => {
      sendResponse({ success: false, error: err.message || 'Falha ao capturar tela.' });
    });
    return true;
  }

  if (message.action === 'TRANSLATE_IMAGE') {
    handleTranslateImage(message).then(sendResponse).catch((err) => {
      sendResponse({ success: false, error: err.message || 'Erro inesperado na tradução.' });
    });
    return true;
  }

  if (message.action === 'FREE_TRANSLATE_BLOCKS') {
    handleFreeTranslateBlocks(message).then(sendResponse).catch((err) => {
      sendResponse({ success: false, error: err.message || 'Erro na tradução gratuita.' });
    });
    return true;
  }

  if (message.action === 'OCR_AND_TRANSLATE_TEXT') {
    handleOcrAndTranslateText(message).then(sendResponse).catch((err) => {
      sendResponse({ success: false, error: err.message || 'Erro no reconhecimento OCR.' });
    });
    return true;
  }

  if (message.action === 'OCR_AND_TRANSLATE_IMAGE') {
    handleOcrAndTranslateImage(message).then(sendResponse).catch((err) => {
      sendResponse({ success: false, error: err.message || 'Erro na tradução de imagem.' });
    });
    return true;
  }

  if (message.action === 'GET_COMMANDS') {
    if (browserAPI.commands && browserAPI.commands.getAll) {
      browserAPI.commands.getAll().then((commands) => {
        sendResponse({ success: true, commands });
      }).catch((err) => {
        sendResponse({ success: false, error: err.message });
      });
      return true;
    }
    sendResponse({ success: false, error: 'API commands não suportada.' });
    return false;
  }

  if (message.action === 'UPDATE_COMMAND') {
    handleUpdateCommand(message.name, message.shortcut).then(sendResponse).catch((err) => {
      sendResponse({ success: false, error: err.message });
    });
    return true;
  }

  if (message.action === 'OPEN_OPTIONS') {
    if (browserAPI.runtime.openOptionsPage) {
      browserAPI.runtime.openOptionsPage();
    }
    sendResponse({ success: true });
    return false;
  }

  if (message.action === 'TEST_API_KEY') {
    handleTestApiKey(message.apiKey).then(sendResponse).catch((err) => {
      sendResponse({ valid: false, error: err.message });
    });
    return true;
  }

  if (message.action === 'GET_AUDIT_LOGS') {
    browserAPI.storage.local.get('auditLogs').then((data) => {
      sendResponse({ success: true, logs: Array.isArray(data.auditLogs) ? data.auditLogs : [] });
    }).catch((err) => {
      sendResponse({ success: false, error: err.message, logs: [] });
    });
    return true;
  }

  if (message.action === 'CLEAR_AUDIT_LOGS') {
    browserAPI.storage.local.set({ auditLogs: [] }).then(() => {
      sendResponse({ success: true });
    }).catch((err) => {
      sendResponse({ success: false, error: err.message });
    });
    return true;
  }
});

async function addAuditLog(entry) {
  try {
    const data = await browserAPI.storage.local.get('auditLogs');
    const logs = Array.isArray(data.auditLogs) ? data.auditLogs : [];
    logs.unshift({
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      timestamp: new Date().toISOString(),
      timeFormatted: new Date().toLocaleTimeString(),
      ...entry
    });
    await browserAPI.storage.local.set({ auditLogs: logs.slice(0, 20) });
  } catch (err) {
    console.error('Falha ao gravar log de auditoria:', err);
  }
}

async function handleCaptureTab() {
  try {
    const dataUrl = await browserAPI.tabs.captureVisibleTab(null, { format: 'png' });
    if (!dataUrl) throw new Error('Nenhum dado retornado.');
    return { success: true, dataUrl };
  } catch (error) {
    console.error('Erro em captureVisibleTab:', error);
    return { success: false, error: 'Falha ao capturar tela.' };
  }
}

async function handleUpdateCommand(name, shortcut) {
  try {
    if (!browserAPI.commands || !browserAPI.commands.update) {
      throw new Error('browser.commands.update não disponível nesta versão do Firefox.');
    }
    await browserAPI.commands.update({ name, shortcut });
    const current = (await browserAPI.storage.local.get('customShortcuts')).customShortcuts || {};
    current[name] = shortcut;
    await browserAPI.storage.local.set({ customShortcuts: current });
    return { success: true };
  } catch (err) {
    console.error(`Erro ao atualizar comando ${name}:`, err);
    return { success: false, error: err.message || 'Atalho inválido ou já em uso.' };
  }
}

/**
 * ============================================================================
 * MOTOR DE TRADUÇÃO GRATUITO EM LOTE COM CASCATA ANTI-429 (0 TOKENS DE IA)
 * ============================================================================
 * Em vez de disparar N requisições simultâneas (causa principal de HTTP 429),
 * agrupa todos os blocos não-cacheados em lotes únicos (1 POST multi-q) com
 * 4 níveis automáticos de resiliência:
 *   Tier 1: Google Translate Batch POST (clients5.google.com/translate_a/t)
 *   Tier 2: Google Translate GTX Batch (com circuit breaker 5min em 429)
 *   Tier 3: MyMemory Public Translation API (fallback gratuito sem limite IP)
 *   Tier 4: Gemini Flash Lite (somente se todos os gratuitos falharem e houver API key)
 */

async function translateChunkDictChrome(texts, tl) {
  if (Date.now() < dictChromeCooldownUntil) {
    throw new Error('DICT_CHROME_COOLDOWN');
  }

  const formParams = new URLSearchParams();
  for (const t of texts) {
    formParams.append('q', t);
  }

  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(tl)}`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: formParams.toString()
    },
    8000
  );

  if (res.status === 429) {
    dictChromeCooldownUntil = Date.now() + 5 * 60 * 1000;
    throw new Error('DICT_CHROME HTTP 429');
  }
  if (!res.ok) {
    throw new Error(`DICT_CHROME HTTP ${res.status}`);
  }

  const data = await res.json();
  // Para múltiplos q=, retorna Array<[translatedText, detectedLang]> ou Array<string>
  if (Array.isArray(data) && data.length === texts.length) {
    return data.map((entry, idx) => {
      if (Array.isArray(entry) && typeof entry[0] === 'string') return entry[0].trim();
      if (typeof entry === 'string') return entry.trim();
      return texts[idx];
    });
  }
  // Caso único de 1 item em formato alternativo
  if (texts.length === 1 && Array.isArray(data) && typeof data[0] === 'string') {
    return [data[0].trim()];
  }
  throw new Error('Formato inesperado em dict-chrome-ex');
}

async function translateChunkGTX(texts, tl) {
  if (Date.now() < gtxCooldownUntil) {
    throw new Error('GTX_COOLDOWN');
  }

  // Sanitiza quebras de linha internas para preservar mapeamento 1-para-1 por linha
  const sanitized = texts.map((t) => t.replace(/\r?\n+/g, ' ').trim());
  const joined = sanitized.join('\n');

  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t`;
  const body = new URLSearchParams({ q: joined }).toString();

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body
    },
    8000
  );

  if (res.status === 429) {
    gtxCooldownUntil = Date.now() + 5 * 60 * 1000;
    throw new Error('GTX HTTP 429');
  }
  if (!res.ok) {
    throw new Error(`GTX HTTP ${res.status}`);
  }

  const data = await res.json();
  if (Array.isArray(data) && Array.isArray(data[0])) {
    const full = data[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('');
    if (texts.length === 1) return [full.trim() || texts[0]];
    const splitLines = full.split('\n').map((l) => l.trim());
    if (splitLines.length === texts.length) {
      return splitLines;
    }
    return texts.map((orig, i) => splitLines[i] || orig);
  }
  throw new Error('Resposta GTX inválida');
}

async function translateChunkMyMemory(texts, tl) {
  const results = [];
  for (const text of texts) {
    const clean = text.slice(0, 480);
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${encodeURIComponent(`Autodetect|${tl}`)}`;
    const res = await fetchWithTimeout(url, { method: 'GET' }, 8000);
    if (!res.ok) {
      throw new Error(`MyMemory HTTP ${res.status}`);
    }
    const data = await res.json();
    const translated = data?.responseData?.translatedText;
    if (translated && typeof translated === 'string' && !translated.toUpperCase().includes('MYMEMORY WARNING')) {
      results.push(translated.trim());
    } else {
      throw new Error('Cota MyMemory indisponível');
    }
  }
  return results;
}

async function translateChunkGeminiTextFallback(texts, targetLangName, apiKey) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Sem chave Gemini para fallback.');
  }
  const prompt = `Traduza cada string do array JSON abaixo para "${targetLangName}". Retorne EXCLUSIVAMENTE um array JSON com o mesmo número exato de strings traduzidas na mesma ordem.\n${JSON.stringify(texts)}`;
  const requestBody = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.0,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json'
    }
  };
  const { response, data } = await callGeminiWithFallback(apiKey, requestBody, 12000);
  if (!response.ok) throw new Error(`Gemini fallback HTTP ${response.status}`);
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed) && parsed.length === texts.length) {
    return parsed.map((s, i) => (typeof s === 'string' && s.trim() ? s.trim() : texts[i]));
  }
  throw new Error('Fallback Gemini retornou contagem incompatível.');
}

/**
 * Traduz um array de strings em lote com cache, deduplicação e cascata anti-429
 */
async function translateBatchFree(texts, targetLangName, optionalApiKey = '') {
  const tl = LANG_CODE_MAP[targetLangName] || 'pt';
  const resultList = new Array(texts.length);

  // 1. Resolve cache e deduplica textos pendentes
  const uncachedMap = new Map(); // normalizedText -> indices[]
  for (let i = 0; i < texts.length; i++) {
    const clean = (texts[i] || '').trim();
    if (!clean) {
      resultList[i] = '';
      continue;
    }
    const cacheKey = `free::${tl}::${clean}`;
    const cached = getCachedTranslation(cacheKey);
    if (cached !== undefined) {
      resultList[i] = cached;
    } else {
      if (!uncachedMap.has(clean)) uncachedMap.set(clean, []);
      uncachedMap.get(clean).push(i);
    }
  }

  const uniqueTexts = Array.from(uncachedMap.keys());
  if (uniqueTexts.length === 0) {
    return { translations: resultList, provider: 'Cache (0ms)' };
  }

  // 2. Divide em chunks seguros (máx 20 itens ou 3200 chars por requisição)
  const chunks = [];
  let currentChunk = [];
  let currentChars = 0;

  for (const item of uniqueTexts) {
    if (currentChunk.length >= 20 || (currentChars + item.length > 3200 && currentChunk.length > 0)) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentChars = 0;
    }
    currentChunk.push(item);
    currentChars += item.length;
  }
  if (currentChunk.length > 0) chunks.push(currentChunk);

  let usedProvider = 'Google Translate (Batch)';
  const translatedUnique = [];

  for (let c = 0; c < chunks.length; c++) {
    const chunk = chunks[c];
    let chunkOut = null;
    const errors = [];

    // Tier 1: Google dict-chrome-ex Batch POST (evita HTTP 429 do GTX)
    try {
      chunkOut = await translateChunkDictChrome(chunk, tl);
      usedProvider = 'Google Translate (Batch · 0T)';
    } catch (e1) {
      errors.push(e1.message);
    }

    // Tier 2: GTX Batch POST (se fora de cooldown)
    if (!chunkOut) {
      try {
        chunkOut = await translateChunkGTX(chunk, tl);
        usedProvider = 'Google GTX (Batch · 0T)';
      } catch (e2) {
        errors.push(e2.message);
      }
    }

    // Tier 3: MyMemory Public Free API
    if (!chunkOut) {
      try {
        chunkOut = await translateChunkMyMemory(chunk, tl);
        usedProvider = 'MyMemory (Fallback · 0T)';
      } catch (e3) {
        errors.push(e3.message);
      }
    }

    // Tier 4: Fallback automático Gemini se chave estiver configurada
    if (!chunkOut && optionalApiKey && optionalApiKey.trim()) {
      try {
        chunkOut = await translateChunkGeminiTextFallback(chunk, targetLangName, optionalApiKey);
        usedProvider = 'Gemini Flash Lite (Fallback)';
      } catch (e4) {
        errors.push(e4.message);
      }
    }

    if (!chunkOut) {
      throw new Error(`Limite temporário nos tradutores gratuitos (${errors[0] || '429'}). Aguarde alguns segundos ou configure sua chave Gemini.`);
    }

    translatedUnique.push(...chunkOut);

    // Pequena pausa apenas entre chunks múltiplos para evitar rajadas
    if (c < chunks.length - 1) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  // 3. Mapeia resultados de volta e grava no cache
  for (let idx = 0; idx < uniqueTexts.length; idx++) {
    const orig = uniqueTexts[idx];
    const trans = (translatedUnique[idx] || orig).trim();
    setCachedTranslation(`free::${tl}::${orig}`, trans);
    const positions = uncachedMap.get(orig) || [];
    for (const pos of positions) {
      resultList[pos] = trans;
    }
  }

  return { translations: resultList, provider: usedProvider };
}

/**
 * Processa blocos de texto em lote único (Zero Tokens de IA e Zero HTTP 429)
 */
async function handleFreeTranslateBlocks(message) {
  const { blocks = [], text = '', sizeKb = 0, isPopupText = false } = message;
  const storageData = await browserAPI.storage.local.get(['targetLanguage', 'geminiApiKey']);
  const targetLanguage = storageData.targetLanguage || DEFAULT_TARGET_LANG;
  const apiKey = storageData.geminiApiKey || '';
  const t0 = performance.now();

  if (typeof text === 'string' && text.trim()) {
    try {
      const originalText = text.trim();
      const { translations, provider } = await translateBatchFree([originalText], targetLanguage, apiKey);
      const translatedText = translations[0] || originalText;
      const elapsedMs = Math.round(performance.now() - t0);

      await addAuditLog({
        type: isPopupText ? 'FREE_TEXT_ENGINE' : 'NANO_HYBRID_PIPELINE',
        model: provider,
        status: `200 OK (${elapsedMs}ms)`,
        success: true,
        sizeKb: sizeKb || 2,
        lang: targetLanguage,
        chars: translatedText.length,
        details: isPopupText
          ? `Captura traduzida em lote (${elapsedMs}ms, 0 tokens).`
          : `Nano Híbrido traduzido em lote (${elapsedMs}ms).`
      });

      return {
        success: true,
        targetLanguage,
        translation: translatedText,
        fullText: translatedText,
        blocks: [{ text: originalText, translatedText }]
      };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  if (!Array.isArray(blocks) || blocks.length === 0) {
    return { success: false, error: 'Nenhum bloco de texto detectado na área selecionada.' };
  }

  try {
    const validBlocks = blocks.filter((b) => b && typeof b.text === 'string' && b.text.trim().length > 0);
    const rawTexts = validBlocks.map((b) => b.text.trim());

    const { translations, provider } = await translateBatchFree(rawTexts, targetLanguage, apiKey);

    const translatedBlocks = validBlocks.map((block, idx) => ({
      ...block,
      translatedText: translations[idx] || block.text.trim()
    }));

    const totalChars = translatedBlocks.reduce((acc, b) => acc + (b.translatedText?.length || 0), 0);
    const fullText = translatedBlocks.map((b) => b.translatedText).filter(Boolean).join('\n');
    const elapsedMs = Math.round(performance.now() - t0);

    await addAuditLog({
      type: isPopupText ? 'FREE_TEXT_ENGINE' : 'NANO_HYBRID_PIPELINE',
      model: provider,
      status: `200 OK (${elapsedMs}ms)`,
      success: true,
      sizeKb: sizeKb || 8,
      lang: targetLanguage,
      chars: totalChars,
      details: `${translatedBlocks.length} bloco(s) traduzidos em 1 lote (${elapsedMs}ms).`
    });

    return {
      success: true,
      targetLanguage,
      blocks: translatedBlocks,
      translation: fullText,
      fullText
    };
  } catch (err) {
    await addAuditLog({
      type: isPopupText ? 'FREE_TEXT_ENGINE' : 'NANO_HYBRID_PIPELINE',
      model: 'Motor Gratuito (Batch)',
      status: 'ERR',
      success: false,
      sizeKb: sizeKb || 0,
      lang: targetLanguage,
      details: `Falha na tradução gratuita: ${err.message}`
    });
    return {
      success: false,
      error: err.message || 'Erro ao traduzir texto gratuitamente.'
    };
  }
}

/**
 * Realiza a chamada REST ao Google Gemini 3.5 Flash Lite otimizada para resposta ultra-rápida
 */
async function handleTranslateImage(message) {
  const { imageBase64, mimeType = 'image/jpeg' } = message;

  if (!imageBase64) {
    return { success: false, error: 'Nenhuma imagem foi recebida para tradução.' };
  }
  const storageData = await browserAPI.storage.local.get(['geminiApiKey', 'targetLanguage']);
  const apiKey = storageData.geminiApiKey;
  const targetLanguage = storageData.targetLanguage || DEFAULT_TARGET_LANG;

  if (!apiKey || apiKey.trim() === '') {
    return {
      success: false,
      error: 'NO_API_KEY',
      message: 'Chave de API do Gemini não configurada. Abra as Opções ou alterne para o motor gratuito (0 Tokens).'
    };
  }

  let resolvedMime = mimeType || 'image/jpeg';
  const mimeMatch = imageBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
  if (mimeMatch && mimeMatch[1]) {
    resolvedMime = mimeMatch[1];
  }
  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').replace(/\s+/g, '');

  // Cache em memória para evitar chamadas repetidas na Zona Fixa
  const imgSignature = `gemini-txt::${targetLanguage}::${cleanBase64.length}::${cleanBase64.slice(0, 96)}::${cleanBase64.slice(-96)}`;
  const cachedResult = getCachedTranslation(imgSignature);
  if (cachedResult) {
    return {
      success: true,
      translation: cachedResult,
      targetLanguage,
      model: 'Gemini Flash Lite (Cache)'
    };
  }

  const prompt = `Traduza todo o texto visível nesta imagem diretamente para ${targetLanguage}. Preserve quebras de parágrafo naturais. Retorne APENAS a tradução final, sem introduções e sem markdown. Se não houver texto legível, retorne exatamente: [Nenhum texto detectado]`;

  const requestBody = {
    contents: [
      {
        parts: [
          {
            inlineData: {
              mimeType: resolvedMime,
              data: cleanBase64
            }
          },
          { text: prompt }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.0,
      maxOutputTokens: 512
    }
  };

  const t0 = performance.now();
  try {
    const { response, data, model } = await callGeminiWithFallback(apiKey, requestBody, 15000);
    const elapsedMs = Math.round(performance.now() - t0);

    if (!response.ok) {
      let errorMsg = `Erro na API (${response.status}): `;
      if (data?.error?.message) {
        if (response.status === 400 && data.error.message.includes('API_KEY_INVALID')) {
          errorMsg = 'A chave de API informada é inválida. Atualize-a nas Opções.';
        } else if (response.status === 429) {
          errorMsg = 'Limite de cota da API Gemini excedido (429). Aguarde ou ative o motor gratuito nas Opções.';
        } else {
          errorMsg += data.error.message;
        }
      } else {
        errorMsg += response.statusText || 'Falha desconhecida';
      }

      await addAuditLog({
        type: 'GEMINI_FLASH_LITE',
        model,
        status: `${response.status} ERR`,
        success: false,
        sizeKb: Math.round((cleanBase64.length * 0.75) / 1024),
        lang: targetLanguage,
        details: errorMsg
      });

      return { success: false, error: errorMsg };
    }

    const textPart = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!textPart) {
      return { success: false, error: 'Nenhum texto retornado pelo modelo Gemini.' };
    }

    const finalTranslation = textPart.trim();
    setCachedTranslation(imgSignature, finalTranslation);

    await addAuditLog({
      type: 'GEMINI_FLASH_LITE',
      model,
      status: `200 OK (${elapsedMs}ms)`,
      success: true,
      sizeKb: Math.round((cleanBase64.length * 0.75) / 1024),
      lang: targetLanguage,
      chars: finalTranslation.length,
      details: `Tradução concluída em ${elapsedMs}ms.`
    });

    return {
      success: true,
      translation: finalTranslation,
      targetLanguage,
      model
    };
  } catch (netError) {
    console.error('Erro de conexão Gemini:', netError);
    return {
      success: false,
      error: `Falha de rede ao conectar à API Gemini: ${netError.message}`
    };
  }
}

/**
 * Validação de chave de API
 */
async function handleTestApiKey(apiKey) {
  if (!apiKey || apiKey.trim() === '') {
    return { valid: false, error: 'Chave não informada.' };
  }

  try {
    const { response, data, model } = await callGeminiWithFallback(
      apiKey,
      {
        contents: [{ parts: [{ text: 'Ping' }] }],
        generationConfig: { temperature: 0.0, maxOutputTokens: 8 }
      },
      10000
    );

    if (response.ok) {
      return { valid: true, model };
    }
    return { valid: false, error: data?.error?.message || `HTTP ${response.status}` };
  } catch (err) {
    return { valid: false, error: err.message || 'Falha de comunicação.' };
  }
}

/**
 * Executa OCR gratuito com coordenadas 1:1 (scale=false)
 * Usa OCREngine=2 (auto-detecção de idioma e suporte superior a temas escuros/jogos/mangás)
 * com fallback automático para OCREngine=1 caso não detecte texto.
 */
async function runOcrSpaceEngine(resolvedBase64, engine, lang) {
  const formData = new URLSearchParams();
  formData.append('base64Image', resolvedBase64);
  formData.append('language', lang);
  formData.append('isOverlayRequired', 'true');
  formData.append('OCREngine', String(engine));
  formData.append('detectOrientation', 'true');
  formData.append('scale', 'false');

  const res = await fetchWithTimeout(
    'https://api.ocr.space/parse/image',
    {
      method: 'POST',
      headers: { apikey: 'K87899148888957' },
      body: formData
    },
    9000
  );

  if (!res.ok) return { success: false, fullText: '', lines: [] };
  const data = await res.json();
  if (!data || !Array.isArray(data.ParsedResults) || data.ParsedResults.length === 0) {
    return { success: false, fullText: '', lines: [] };
  }

  const result = data.ParsedResults[0];
  const fullText = (result.ParsedText || '').trim();
  const lines = [];

  if (result.TextOverlay && Array.isArray(result.TextOverlay.Lines)) {
    for (const line of result.TextOverlay.Lines) {
      const lineText = (line.LineText || '').trim();
      if (lineText && Array.isArray(line.Words) && line.Words.length > 0) {
        const minLeft = Math.min(...line.Words.map((w) => Number(w.Left) || 0));
        const minTop = Math.min(...line.Words.map((w) => Number(w.Top) || 0));
        const maxRight = Math.max(...line.Words.map((w) => (Number(w.Left) || 0) + (Number(w.Width) || 0)));
        const maxBottom = Math.max(...line.Words.map((w) => (Number(w.Top) || 0) + (Number(w.Height) || 0)));
        const lw = Math.max(18, maxRight - minLeft);
        const lh = Math.max(12, maxBottom - minTop);

        lines.push({
          text: lineText,
          x: minLeft,
          y: minTop,
          width: lw,
          height: lh,
          fontSize: Math.max(11, Math.round(lh * 0.78)),
          fontWeight: '600'
        });
      }
    }
  }

  if (lines.length > 0 || fullText) {
    return { success: true, fullText, lines };
  }
  return { success: false, fullText: '', lines: [] };
}

async function performImageOcrFree(imageBase64) {
  try {
    let resolvedBase64 = imageBase64;
    if (!resolvedBase64.startsWith('data:image/')) {
      resolvedBase64 = 'data:image/jpeg;base64,' + resolvedBase64;
    }

    // 1. Tenta OCREngine=2 com language=auto (ótimo em dark mode, fontes estilizadas e idiomas latinos)
    const primary = await runOcrSpaceEngine(resolvedBase64, 2, 'auto');
    if (primary.success && (primary.lines.length > 0 || primary.fullText)) {
      return primary;
    }

    // 2. Fallback para OCREngine=1 (inglês padrão) se Engine 2 retornar vazio
    const fallback = await runOcrSpaceEngine(resolvedBase64, 1, 'eng');
    if (fallback.success && (fallback.lines.length > 0 || fallback.fullText)) {
      return fallback;
    }
  } catch (err) {
    console.warn('OCR gratuito indisponível:', err);
  }
  return { success: false, fullText: '', lines: [] };
}

/**
 * Agrupa linhas OCR adjacentes na vertical que pertencem ao mesmo parágrafo/balão
 * para tradução mais coerente e reconstrução visual limpa
 */
function groupAdjacentOcrLines(lines) {
  if (!Array.isArray(lines) || lines.length <= 1) return lines || [];

  const sorted = [...lines].sort((a, b) => a.y - b.y || a.x - b.x);
  const groups = [];

  for (const line of sorted) {
    const prev = groups[groups.length - 1];
    if (prev) {
      const verticalGap = line.y - (prev.y + prev.height);
      const maxAllowedGap = Math.max(prev.avgLineHeight, line.height) * 0.75;
      const horizontalOverlap =
        Math.min(prev.x + prev.width, line.x + line.width) - Math.max(prev.x, line.x);
      const minWidth = Math.min(prev.width, line.width);
      const similarHeight = Math.abs(prev.avgLineHeight - line.height) <= Math.max(prev.avgLineHeight, line.height) * 0.45;

      if (verticalGap >= -4 && verticalGap <= maxAllowedGap && horizontalOverlap > minWidth * 0.25 && similarHeight) {
        const nextX = Math.min(prev.x, line.x);
        const nextY = Math.min(prev.y, line.y);
        const nextRight = Math.max(prev.x + prev.width, line.x + line.width);
        const nextBottom = Math.max(prev.y + prev.height, line.y + line.height);

        prev.text = `${prev.text} ${line.text}`.trim();
        prev.x = nextX;
        prev.y = nextY;
        prev.width = nextRight - nextX;
        prev.height = nextBottom - nextY;
        prev.lineCount += 1;
        prev.avgLineHeight = (prev.avgLineHeight + line.height) / 2;
        prev.fontSize = Math.max(11, Math.round(prev.avgLineHeight * 0.76));
        continue;
      }
    }

    groups.push({
      ...line,
      lineCount: 1,
      avgLineHeight: line.height
    });
  }

  return groups;
}

/**
 * Extrai texto de imagem via OCR e traduz para pop-up de texto
 */
async function handleOcrAndTranslateText(message) {
  const { imageBase64 } = message;
  const storageData = await browserAPI.storage.local.get(['geminiApiKey', 'targetLanguage', 'textEngine', 'geminiModel']);
  const targetLanguage = storageData.targetLanguage || DEFAULT_TARGET_LANG;
  const apiKey = storageData.geminiApiKey || '';
  const useFreeOnly =
    storageData.textEngine === 'tesseract-google-free' ||
    storageData.geminiModel === 'tesseract-google-free';

  // 1. Se motor Gemini estiver ativo e chave presente, usa visão multimodal direta
  if (!useFreeOnly && apiKey.trim()) {
    const resp = await handleTranslateImage({ imageBase64 });
    if (resp && resp.success && resp.translation && !resp.translation.includes('[Nenhum texto detectado]')) {
      return {
        success: true,
        translation: resp.translation,
        targetLanguage,
        model: resp.model || 'Gemini Flash Lite'
      };
    }
  }

  // 2. OCR gratuito + Tradução em lote anti-429 (0 Tokens)
  const t0 = performance.now();
  const ocrRes = await performImageOcrFree(imageBase64);
  if (ocrRes.success && ocrRes.fullText) {
    const { translations, provider } = await translateBatchFree([ocrRes.fullText], targetLanguage, apiKey);
    const translated = translations[0] || ocrRes.fullText;
    const elapsedMs = Math.round(performance.now() - t0);

    await addAuditLog({
      type: 'FREE_TEXT_ENGINE',
      model: `OCR + ${provider}`,
      status: `200 OK (${elapsedMs}ms)`,
      success: true,
      sizeKb: Math.round((imageBase64.length * 0.75) / 1024),
      lang: targetLanguage,
      chars: translated.length,
      details: `OCR gratuito + tradução concluída em ${elapsedMs}ms.`
    });

    return {
      success: true,
      translation: translated,
      targetLanguage,
      model: provider
    };
  }

  return {
    success: false,
    error: 'Nenhum texto legível foi detectado na área selecionada.'
  };
}

/**
 * Pipeline Híbrido Nano In-Context Image Translation (Alt+Shift+Z):
 *  - Com API Key Gemini: extração espacial estruturada JSON (box_2d [0-1000] + tradução contextual)
 *  - Sem API Key / fallback: OCR Engine 2 (scale=false) + agrupamento de parágrafos + 1 lote anti-429
 *  - Reconstrução no Canvas Topográfico (sem bgColor hardcoded, preservando amostragem real dos pixels)
 */
async function handleOcrAndTranslateImage(message) {
  const { imageBase64, cropRect } = message;
  const storageData = await browserAPI.storage.local.get(['geminiApiKey', 'targetLanguage']);
  const targetLanguage = storageData.targetLanguage || DEFAULT_TARGET_LANG;
  const apiKey = storageData.geminiApiKey || '';
  const t0 = performance.now();

  const imgW = message.imageWidth || cropRect?.width || 600;
  const imgH = message.imageHeight || cropRect?.height || 400;

  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').replace(/\s+/g, '');
  const nanoCacheKey = `nano::${targetLanguage}::${imgW}x${imgH}::${cleanBase64.length}::${cleanBase64.slice(0, 80)}::${cleanBase64.slice(-80)}`;
  const cachedBlocks = getCachedTranslation(nanoCacheKey);
  if (cachedBlocks && Array.isArray(cachedBlocks) && cachedBlocks.length > 0) {
    return {
      success: true,
      blocks: cachedBlocks,
      fullText: cachedBlocks.map((b) => b.translatedText).join('\n'),
      fromCache: true
    };
  }

  // 1. In-Context Vision com Gemini (JSON Estruturado nativo) quando API Key disponível
  if (apiKey.trim()) {
    try {
      const prompt = `Você é um motor de In-Context Image Translation de precisão cirúrgica.
Analise a imagem (${imgW}x${imgH} px).
Detecte cada bloco ou balão de texto visível que deve ser traduzido para "${targetLanguage}".
Agrupe linhas que pertencem ao mesmo parágrafo/balão em um único bloco coerente.
Para cada bloco retorne:
- "original": texto original
- "translated": tradução fluente e natural para "${targetLanguage}" mantendo concisão proporcional ao espaço
- "box_2d": [ymin, xmin, ymax, xmax] inteiros de 0 a 1000 cobrindo exatamente o texto original
- "textColor": cor hexadecimal aproximada do texto original (ex: "#ffffff" ou "#111111")
- "fontWeight": "bold" ou "normal"
- "align": "left" ou "center"

Retorne um array JSON válido. Se não houver texto legível, retorne [].`;

      const requestBody = {
        contents: [{
          parts: [
            { inlineData: { mimeType: 'image/jpeg', data: cleanBase64 } },
            { text: prompt }
          ]
        }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 2048,
          responseMimeType: 'application/json'
        }
      };

      const { response: res, data, model } = await callGeminiWithFallback(apiKey, requestBody, 18000);

      if (res.ok) {
        const rawContent = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
        const cleanedJson = rawContent.replace(/```json/gi, '').replace(/```/g, '').trim();

        let parsedItems = [];
        try {
          parsedItems = JSON.parse(cleanedJson);
        } catch (_err) {
          const jsonMatch = cleanedJson.match(/\[\s*\{[\s\S]*\}\s*\]/);
          if (jsonMatch) {
            try {
              parsedItems = JSON.parse(jsonMatch[0]);
            } catch (_e2) {
              const lastBrace = jsonMatch[0].lastIndexOf('}');
              if (lastBrace > 0) {
                try {
                  parsedItems = JSON.parse(jsonMatch[0].slice(0, lastBrace + 1) + ']');
                } catch (_e3) {}
              }
            }
          }
        }

        if (Array.isArray(parsedItems) && parsedItems.length > 0) {
          const normalizedBlocks = parsedItems
            .map((item, idx) => {
              let bx = 10;
              let by = idx * 32 + 10;
              let bw = Math.max(60, imgW - 20);
              let bh = 26;

              if (Array.isArray(item.box_2d) && item.box_2d.length === 4) {
                const ymin = Math.max(0, Math.min(995, Number(item.box_2d[0]) || 0));
                const xmin = Math.max(0, Math.min(995, Number(item.box_2d[1]) || 0));
                const ymax = Math.max(ymin + 10, Math.min(1000, Number(item.box_2d[2]) || ymin + 40));
                const xmax = Math.max(xmin + 10, Math.min(1000, Number(item.box_2d[3]) || xmin + 100));

                bx = Math.round((xmin / 1000) * imgW);
                by = Math.round((ymin / 1000) * imgH);
                bw = Math.round(((xmax - xmin) / 1000) * imgW);
                bh = Math.round(((ymax - ymin) / 1000) * imgH);
              }

              return {
                text: String(item.original || item.text || '').trim(),
                translatedText: String(item.translated || item.translatedText || item.original || '').trim(),
                x: bx,
                y: by,
                width: Math.max(20, bw),
                height: Math.max(14, bh),
                fontSize: Math.max(11, Math.min(28, Math.round(bh * 0.65))),
                fontWeight: item.fontWeight === 'bold' ? '700' : '500',
                textColor: item.textColor || null,
                bgColor: null, // Sempre usa amostragem real do Canvas Topográfico
                align: item.align === 'center' ? 'center' : 'left'
              };
            })
            .filter((b) => b.text && b.translatedText);

          if (normalizedBlocks.length > 0) {
            setCachedTranslation(nanoCacheKey, normalizedBlocks);
            const elapsed = Math.round(performance.now() - t0);
            await addAuditLog({
              type: 'NANO_HYBRID_PIPELINE',
              model: `${model} (In-Context)`,
              status: `200 OK (${elapsed}ms)`,
              success: true,
              sizeKb: Math.round((cleanBase64.length * 0.75) / 1024),
              lang: targetLanguage,
              chars: normalizedBlocks.reduce((acc, b) => acc + b.translatedText.length, 0),
              details: `${normalizedBlocks.length} bloco(s) mapeados in-context (${elapsed}ms).`
            });

            return {
              success: true,
              blocks: normalizedBlocks,
              fullText: normalizedBlocks.map((b) => b.translatedText).join('\n')
            };
          }
        }
      }
    } catch (e) {
      console.warn('Falha no Gemini Vision In-Context, usando pipeline gratuito anti-429:', e);
    }
  }

  // 2. Modo Gratuito (0 Tokens): OCR Engine 2 + Agrupamento + Tradução em Lote Único (Zero HTTP 429)
  const ocrRes = await performImageOcrFree(imageBase64);
  let detectedBlocks = [];

  if (ocrRes.success && ocrRes.lines && ocrRes.lines.length > 0) {
    detectedBlocks = groupAdjacentOcrLines(ocrRes.lines);
  } else if (ocrRes.success && ocrRes.fullText) {
    const rawLines = ocrRes.fullText.split('\n').map((l) => l.trim()).filter((l) => l.length > 1);
    const lineH = Math.max(20, Math.min(34, Math.floor((imgH - 20) / Math.max(1, rawLines.length))));
    detectedBlocks = rawLines.map((text, idx) => ({
      text,
      x: 10,
      y: idx * lineH + 10,
      width: Math.max(80, imgW - 20),
      height: Math.max(18, lineH - 4),
      fontSize: Math.max(11, Math.round(lineH * 0.65)),
      fontWeight: '600'
    }));
  }

  if (detectedBlocks.length > 0) {
    const { translations, provider } = await translateBatchFree(
      detectedBlocks.map((b) => b.text),
      targetLanguage,
      apiKey
    );

    const translatedBlocks = detectedBlocks.map((block, idx) => ({
      ...block,
      translatedText: translations[idx] || block.text,
      fontSize: block.fontSize || Math.max(11, Math.round(block.height * 0.68)),
      fontWeight: block.fontWeight || '600',
      textColor: null, // Calculado automaticamente pelo contraste real do fundo
      bgColor: null,   // Amostrado diretamente dos pixels perimetrais no Canvas Topográfico
      align: 'left'
    }));

    setCachedTranslation(nanoCacheKey, translatedBlocks);
    const elapsed = Math.round(performance.now() - t0);
    await addAuditLog({
      type: 'NANO_HYBRID_PIPELINE',
      model: `OCR + ${provider} + Canvas`,
      status: `200 OK (${elapsed}ms)`,
      success: true,
      sizeKb: Math.round((cleanBase64.length * 0.75) / 1024),
      lang: targetLanguage,
      chars: translatedBlocks.reduce((acc, b) => acc + b.translatedText.length, 0),
      details: `${translatedBlocks.length} bloco(s) reconstruídos em 1 lote (${elapsed}ms).`
    });

    return {
      success: true,
      blocks: translatedBlocks,
      fullText: translatedBlocks.map((b) => b.translatedText).join('\n')
    };
  }

  return {
    success: false,
    error: 'Nenhum texto legível foi detectado na área selecionada.'
  };
}
