/**
 * Gemini Screen Translator - Options Page Script
 * Design: Matte Black, Zero Layout Shift, botões simbólicos quadrados
 * AMO Linter Compliant: Zero innerHTML, SVG via createElementNS.
 */

const browserAPI = typeof browser !== 'undefined' ? browser : chrome;
const SVG_NS = 'http://www.w3.org/2000/svg';

const apiKeyInput = document.getElementById('apiKey');
const targetLangSelect = document.getElementById('targetLanguage');
const modelSelect = document.getElementById('geminiModel');
const engineSpecDesc = document.getElementById('engineSpecDesc');
const engineSpecBadge = document.getElementById('engineSpecBadge');
const shortcutFreeInput = document.getElementById('shortcutFree');
const shortcutFixedInput = document.getElementById('shortcutFixed');
const shortcutNanoInput = document.getElementById('shortcutNano');
const optionsForm = document.getElementById('optionsForm');
const toggleVisBtn = document.getElementById('toggleVisibility');
const testConnectionBtn = document.getElementById('testConnectionBtn');
const saveBtn = document.getElementById('saveBtn');
const statusBox = document.getElementById('statusBox');
const statusMessage = document.getElementById('statusMessage');
const statusCloseBtn = document.getElementById('statusCloseBtn');
const statusIdle = document.getElementById('statusIdle');
const auditLogList = document.getElementById('auditLogList');
const refreshAuditBtn = document.getElementById('refreshAuditBtn');
const clearAuditBtn = document.getElementById('clearAuditBtn');
const resetShortcutsTopBtn = document.getElementById('resetShortcutsTopBtn');
const resetShortcutsCardBtn = document.getElementById('resetShortcutsCardBtn');
const addonMeta = document.getElementById('addonMeta');

function buildEyeSvg(isHidden) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');

  const p1 = document.createElementNS(SVG_NS, 'path');
  p1.setAttribute('d', 'M1.5 8s2.5-4 6.5-4 6.5 4 6.5 4-2.5 4-6.5 4-6.5-4-6.5-4Z');
  svg.appendChild(p1);

  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', '8');
  c.setAttribute('cy', '8');
  c.setAttribute('r', '1.8');
  svg.appendChild(c);

  if (!isHidden) {
    const slash = document.createElementNS(SVG_NS, 'path');
    slash.setAttribute('d', 'M2.5 13.5l11-11');
    svg.appendChild(slash);
  }
  return svg;
}

function updateEngineSpecUI(engineValue) {
  if (!engineSpecDesc || !engineSpecBadge) return;
  if (engineValue === 'tesseract-google-free') {
    engineSpecDesc.textContent =
      'Tesseract.js + Google Translate em lote · 0 tokens de IA e cascata anti-429.';
    engineSpecBadge.textContent = '0 TOKENS · LOTE';
  } else {
    engineSpecDesc.textContent =
      'Gemini 3.5 Flash Lite · Visão multimodal de baixa latência via JPEG compactado.';
    engineSpecBadge.textContent = 'NUVEM · IA';
  }
}

if (modelSelect) {
  modelSelect.addEventListener('change', () => {
    updateEngineSpecUI(modelSelect.value);
  });
}

// 1. Carrega configurações salvas e metadados
document.addEventListener('DOMContentLoaded', async () => {
  try {
    if (browserAPI.runtime && browserAPI.runtime.getManifest) {
      const manifest = browserAPI.runtime.getManifest();
      if (manifest && manifest.version && addonMeta) {
        addonMeta.textContent = `v${manifest.version} · Firefox MV3`;
      }
    }

    const data = await browserAPI.storage.local.get([
      'geminiApiKey',
      'targetLanguage',
      'geminiModel',
      'textEngine',
      'customShortcuts',
      'popupNanoTextOnly'
    ]);

    if (data.geminiApiKey) apiKeyInput.value = data.geminiApiKey;
    if (data.targetLanguage) targetLangSelect.value = data.targetLanguage;

    const resolvedEngine =
      data.textEngine === 'tesseract-google-free' ||
      data.geminiModel === 'tesseract-google-free' ||
      data.popupNanoTextOnly === true
        ? 'tesseract-google-free'
        : 'gemini-3.5-flash-lite';

    if (modelSelect) {
      modelSelect.value = resolvedEngine;
      updateEngineSpecUI(resolvedEngine);
    }

    let commands = [];
    try {
      const resp = await browserAPI.runtime.sendMessage({ action: 'GET_COMMANDS' });
      if (resp && resp.commands) commands = resp.commands;
    } catch (_e) {
      if (browserAPI.commands && browserAPI.commands.getAll) {
        commands = await browserAPI.commands.getAll();
      }
    }

    const freeCmd = commands.find((c) => c.name === 'toggle-selection');
    const fixedCmd = commands.find((c) => c.name === 'repeat-fixed-selection');
    const nanoCmd = commands.find((c) => c.name === 'nano-image-translation');

    shortcutFreeInput.value = freeCmd?.shortcut || data.customShortcuts?.['toggle-selection'] || 'Alt+Shift+T';
    shortcutFixedInput.value = fixedCmd?.shortcut || data.customShortcuts?.['repeat-fixed-selection'] || 'Alt+Shift+Q';
    if (shortcutNanoInput) {
      shortcutNanoInput.value = nanoCmd?.shortcut || data.customShortcuts?.['nano-image-translation'] || 'Alt+Shift+Z';
    }
  } catch (err) {
    console.error('Erro ao ler opções:', err);
    showStatus('Erro ao carregar configurações salvas.', 'error');
  }

  loadAuditLogs();
});

// 2. Alternar visibilidade da API Key com SVG limpo
if (toggleVisBtn) {
  toggleVisBtn.addEventListener('click', () => {
    const willReveal = apiKeyInput.type === 'password';
    apiKeyInput.type = willReveal ? 'text' : 'password';
    while (toggleVisBtn.firstChild) toggleVisBtn.removeChild(toggleVisBtn.firstChild);
    toggleVisBtn.appendChild(buildEyeSvg(!willReveal));
  });
}

// 3. Testar conexão com a API do Gemini
if (testConnectionBtn) {
  testConnectionBtn.addEventListener('click', async () => {
    const key = apiKeyInput.value.trim();
    if (!key) {
      showStatus('Informe uma chave de API para testar.', 'error');
      return;
    }

    testConnectionBtn.disabled = true;
    testConnectionBtn.textContent = 'Testando...';
    showStatus('Validando chave na API Gemini...', 'info');

    try {
      const resp = await browserAPI.runtime.sendMessage({
        action: 'TEST_API_KEY',
        apiKey: key
      });

      if (resp && resp.valid) {
        showStatus(`Conexão validada (${resp.model || 'Gemini Flash Lite'}).`, 'success');
      } else {
        showStatus(`Falha na conexão: ${resp?.error || 'Chave inválida.'}`, 'error');
      }
    } catch (err) {
      showStatus(`Falha ao conectar: ${err.message}`, 'error');
    } finally {
      testConnectionBtn.disabled = false;
      testConnectionBtn.textContent = 'Testar Conexão';
    }
  });
}

// 4. Restaurar Atalhos Padrão
function restoreDefaultShortcuts() {
  shortcutFreeInput.value = 'Alt+Shift+T';
  shortcutFixedInput.value = 'Alt+Shift+Q';
  if (shortcutNanoInput) shortcutNanoInput.value = 'Alt+Shift+Z';
  showStatus('Atalhos restaurados para Alt+Shift+T, Alt+Shift+Q e Alt+Shift+Z.', 'info');
}

if (resetShortcutsTopBtn) resetShortcutsTopBtn.addEventListener('click', restoreDefaultShortcuts);
if (resetShortcutsCardBtn) resetShortcutsCardBtn.addEventListener('click', restoreDefaultShortcuts);

// 5. Salvar configurações
optionsForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  const apiKey = apiKeyInput.value.trim();
  const targetLanguage = targetLangSelect.value;
  const selectedEngine = modelSelect.value;
  const isFreeLocalEngine = selectedEngine === 'tesseract-google-free';
  const newFreeShortcut = shortcutFreeInput.value.trim() || 'Alt+Shift+T';
  const newFixedShortcut = shortcutFixedInput.value.trim() || 'Alt+Shift+Q';
  const newNanoShortcut = (shortcutNanoInput ? shortcutNanoInput.value.trim() : '') || 'Alt+Shift+Z';

  saveBtn.disabled = true;
  saveBtn.textContent = 'Salvando...';

  try {
    const shortcutErrors = [];
    const pairs = [
      ['toggle-selection', newFreeShortcut, 'Captura Livre'],
      ['repeat-fixed-selection', newFixedShortcut, 'Zona Fixa'],
      ['nano-image-translation', newNanoShortcut, 'Nano Híbrido']
    ];

    for (const [cmdName, shortcutVal, label] of pairs) {
      if (shortcutVal) {
        const resp = await browserAPI.runtime.sendMessage({
          action: 'UPDATE_COMMAND',
          name: cmdName,
          shortcut: shortcutVal
        });
        if (!resp?.success && resp?.error) shortcutErrors.push(`${label}: ${resp.error}`);
      }
    }

    await browserAPI.storage.local.set({
      geminiApiKey: apiKey,
      targetLanguage,
      textEngine: selectedEngine,
      geminiModel: isFreeLocalEngine ? 'gemini-3.5-flash-lite' : selectedEngine,
      popupNanoTextOnly: isFreeLocalEngine,
      customShortcuts: {
        'toggle-selection': newFreeShortcut,
        'repeat-fixed-selection': newFixedShortcut,
        'nano-image-translation': newNanoShortcut
      }
    });

    if (shortcutErrors.length > 0) {
      showStatus(`Salvo com avisos (${shortcutErrors.join(' · ')})`, 'info');
    } else {
      showStatus('Preferências e atalhos salvos com sucesso.', 'success');
    }
  } catch (err) {
    showStatus(`Falha ao salvar: ${err.message}`, 'error');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = 'Salvar Preferências';
    loadAuditLogs();
  }
});

if (statusCloseBtn) {
  statusCloseBtn.addEventListener('click', () => {
    statusBox.style.display = 'none';
    if (statusIdle) statusIdle.style.display = 'flex';
  });
}

function showStatus(message, type) {
  if (statusIdle) statusIdle.style.display = 'none';
  if (statusMessage) statusMessage.textContent = message;

  statusBox.style.display = 'flex';
  statusBox.className = 'status-box';

  if (type === 'success') statusBox.classList.add('status-success');
  else if (type === 'error') statusBox.classList.add('status-error');
  else statusBox.classList.add('status-info');
}

// 6. Auditoria de requisições
async function loadAuditLogs() {
  if (!auditLogList) return;
  try {
    const resp = await browserAPI.runtime.sendMessage({ action: 'GET_AUDIT_LOGS' });
    const logs = resp?.logs || [];

    while (auditLogList.firstChild) {
      auditLogList.removeChild(auditLogList.firstChild);
    }

    if (logs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'audit-empty';
      empty.textContent = 'Nenhuma requisição registrada.';
      auditLogList.appendChild(empty);
      return;
    }

    logs.forEach((log) => {
      const row = document.createElement('div');
      row.className = 'audit-row';

      const top = document.createElement('div');
      top.className = 'audit-row-top';

      const timeSpan = document.createElement('span');
      timeSpan.textContent = log.timeFormatted || log.timestamp?.slice(11, 19) || '';
      timeSpan.style.color = '#71717a';

      const statusSpan = document.createElement('span');
      statusSpan.className = log.success ? 'audit-status-ok' : 'audit-status-err';
      statusSpan.textContent = log.status || (log.success ? '200 OK' : 'ERR');

      top.appendChild(timeSpan);
      top.appendChild(statusSpan);

      const desc = document.createElement('div');
      desc.className = 'audit-row-desc';
      desc.textContent = `${log.model || 'Gemini'} · ${log.lang || 'PT'} · ${log.sizeKb || 0} KB · ${log.details || ''}`;

      row.appendChild(top);
      row.appendChild(desc);
      auditLogList.appendChild(row);
    });
  } catch (err) {
    console.error('Falha ao ler logs de auditoria:', err);
  }
}

if (refreshAuditBtn) refreshAuditBtn.addEventListener('click', loadAuditLogs);

if (clearAuditBtn) {
  clearAuditBtn.addEventListener('click', async () => {
    try {
      await browserAPI.runtime.sendMessage({ action: 'CLEAR_AUDIT_LOGS' });
      loadAuditLogs();
      showStatus('Logs locais limpos.', 'info');
    } catch (err) {
      console.error('Falha ao limpar logs:', err);
    }
  });
}
