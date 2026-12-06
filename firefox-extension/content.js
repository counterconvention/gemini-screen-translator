/**
 * Gemini Screen Translator (G.S.T) - Content Script
 * AMO Linter Compliant: Zero innerHTML, criação de SVG via createElementNS.
 * Design: Preto Fosco (Matte Black), Zero Layout Shift, botões quadrados simbólicos 20x20.
 * Suporta:
 *  - Alt+Shift+T: Captura Livre (Gemini 3.5 Flash Lite OU Tesseract/OCR + Google Translate 0T)
 *  - Alt+Shift+Q: Zona Fixa (repete na última área salva)
 *  - Alt+Shift+Z: Nano Híbrido In-Context (OCR Visual + Tradução em Lote + Canvas Topográfico)
 */

(() => {
  if (window.__geminiTranslatorInitialized) return;
  window.__geminiTranslatorInitialized = true;

  const browserAPI = typeof browser !== 'undefined' ? browser : chrome;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  let isSelecting = false;
  let selectionMode = 'free'; // 'free' | 'nano'
  let startX = 0;
  let startY = 0;
  let overlayElem = null;
  let selectionBoxElem = null;
  let floatingPanel = null;
  let panelCleanup = null;

  // Carrega posição e tamanho salvos do painel
  browserAPI.storage.local.get(['panelPos', 'panelSize']).then((data) => {
    if (data.panelPos) window.__geminiSavedPanelPos = data.panelPos;
    if (data.panelSize) window.__geminiSavedPanelSize = data.panelSize;
  }).catch(() => {});

  /**
   * Cria ícones SVG minimalistas 100% AMO-safe (sem innerHTML)
   */
  function createSvgIcon(type) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.6');
    svg.setAttribute('stroke-linecap', 'square');
    svg.setAttribute('stroke-linejoin', 'miter');
    svg.setAttribute('aria-hidden', 'true');

    const addPath = (d) => {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    };

    if (type === 'close') {
      addPath('M4 4l8 8M12 4l-8 8');
    } else if (type === 'compare') {
      // Símbolo único minimalista para alternar Original / Traduzida (split-view quadrado)
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', '2');
      rect.setAttribute('y', '2.5');
      rect.setAttribute('width', '12');
      rect.setAttribute('height', '11');
      svg.appendChild(rect);
      addPath('M8 2.5v11');
      const fillHalf = document.createElementNS(SVG_NS, 'rect');
      fillHalf.setAttribute('x', '2');
      fillHalf.setAttribute('y', '2.5');
      fillHalf.setAttribute('width', '6');
      fillHalf.setAttribute('height', '11');
      fillHalf.setAttribute('fill', 'currentColor');
      fillHalf.setAttribute('stroke', 'none');
      svg.appendChild(fillHalf);
    } else if (type === 'download') {
      // Símbolo único minimalista para Baixar PNG
      addPath('M8 2.5v7.5M5 7.5L8 10.5l3-3M2.5 13h11');
    } else if (type === 'copy') {
      const r1 = document.createElementNS(SVG_NS, 'rect');
      r1.setAttribute('x', '5.5');
      r1.setAttribute('y', '5.5');
      r1.setAttribute('width', '8');
      r1.setAttribute('height', '8');
      svg.appendChild(r1);
      addPath('M10.5 5.5V2.5h-8v8h3');
    } else if (type === 'check') {
      addPath('M3 8.5l3.2 3.2L13 4.8');
    }

    return svg;
  }

  function createActionSquareBtn(iconType, title, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gemini-trans-icon-btn';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.appendChild(createSvgIcon(iconType));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(btn);
    });
    return btn;
  }

  function waitTwoFrames() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }

  // 1. Inicia a seleção de área com overlay escurecido
  function startSelectionOverlay(mode = 'free') {
    if (isSelecting || overlayElem) cleanupOverlay();
    // Fecha painel anterior para não obstruir a seleção nem aparecer no print
    closeFloatingPanel();
    selectionMode = mode;

    overlayElem = document.createElement('div');
    overlayElem.id = 'gemini-translator-overlay';
    overlayElem.className = 'gemini-trans-overlay';

    selectionBoxElem = document.createElement('div');
    selectionBoxElem.className = 'gemini-trans-box';
    selectionBoxElem.style.display = 'none';

    overlayElem.appendChild(selectionBoxElem);
    document.body.appendChild(overlayElem);

    overlayElem.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onOverlayKeyDown);
  }

  function cleanupOverlay() {
    if (overlayElem) {
      overlayElem.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onOverlayKeyDown);
      overlayElem.remove();
      overlayElem = null;
      selectionBoxElem = null;
    }
    isSelecting = false;
  }

  function onOverlayKeyDown(e) {
    if (e.key === 'Escape') {
      cleanupOverlay();
      closeFloatingPanel();
    }
  }

  function onMouseDown(e) {
    if (e.button !== 0) return;
    handleStartSelection(e.clientX, e.clientY);
    e.preventDefault();
  }

  function onMouseMove(e) {
    if (!isSelecting) return;
    handleMoveSelection(e.clientX, e.clientY);
    e.preventDefault();
  }

  function onMouseUp(e) {
    if (!isSelecting) return;
    handleEndSelection(e.clientX, e.clientY);
  }

  function handleStartSelection(x, y) {
    isSelecting = true;
    startX = x;
    startY = y;

    if (selectionBoxElem) {
      selectionBoxElem.style.left = `${x}px`;
      selectionBoxElem.style.top = `${y}px`;
      selectionBoxElem.style.width = '0px';
      selectionBoxElem.style.height = '0px';
      selectionBoxElem.style.display = 'block';
    }
  }

  function handleMoveSelection(x, y) {
    if (!selectionBoxElem) return;

    const left = Math.min(startX, x);
    const top = Math.min(startY, y);
    const width = Math.abs(x - startX);
    const height = Math.abs(y - startY);

    selectionBoxElem.style.left = `${left}px`;
    selectionBoxElem.style.top = `${top}px`;
    selectionBoxElem.style.width = `${width}px`;
    selectionBoxElem.style.height = `${height}px`;
  }

  async function handleEndSelection(x, y) {
    isSelecting = false;

    const left = Math.min(startX, x);
    const top = Math.min(startY, y);
    const width = Math.abs(x - startX);
    const height = Math.abs(y - startY);

    if (width < 15 || height < 15) {
      cleanupOverlay();
      return;
    }

    const cropRect = { x: left, y: top, width, height };
    const activeMode = selectionMode;
    browserAPI.storage.local.set({ lastCropArea: cropRect }).catch(() => {});
    cleanupOverlay();

    if (activeMode === 'nano') {
      await executeNanoInContextFlow(cropRect);
      return;
    }

    await executePopupTextTranslation(cropRect);
  }

  /**
   * Captura limpa da tela sem overlay e sem o painel flutuante visível
   */
  async function captureCleanCroppedRegion(cropRect, upscaleSmall = false) {
    closeFloatingPanel();
    await waitTwoFrames();

    const captureResp = await browserAPI.runtime.sendMessage({ action: 'CAPTURE_TAB' });
    if (!captureResp || !captureResp.success) {
      throw new Error(captureResp?.error || 'Falha ao capturar imagem da tela.');
    }

    return cropImageWithCanvasOptimized(captureResp.dataUrl, cropRect, upscaleSmall);
  }

  /**
   * 1. Captura Livre (Alt+Shift+T) e Zona Fixa (Alt+Shift+Q)
   */
  async function executePopupTextTranslation(cropRect) {
    const domBlocks = extractVisibleTextBlocksInRect(cropRect);

    try {
      const storageData = await browserAPI.storage.local.get(['textEngine', 'geminiModel', 'popupNanoTextOnly']);
      const useLocalFreeEngine =
        storageData.textEngine === 'tesseract-google-free' ||
        storageData.geminiModel === 'tesseract-google-free' ||
        storageData.popupNanoTextOnly === true;

      if (useLocalFreeEngine) {
        // Se há nós de texto reais no DOM, traduz em lote único (0ms captura, 0 tokens)
        if (domBlocks.length > 0) {
          showFloatingPanel(cropRect, 'translating');
          const freeTransResp = await browserAPI.runtime.sendMessage({
            action: 'FREE_TRANSLATE_BLOCKS',
            blocks: domBlocks,
            isPopupText: true
          });

          if (freeTransResp && freeTransResp.success) {
            showPanelResult(freeTransResp.fullText || freeTransResp.translation, { isNano: true });
            return;
          }
          if (freeTransResp?.error) {
            showPanelError(freeTransResp.error);
            return;
          }
        }

        // Caso contrário (imagem, canvas, jogo, mangá), captura limpa ANTES de abrir o painel
        const cropped = await captureCleanCroppedRegion(cropRect, true);
        showFloatingPanel(cropRect, 'translating');

        const ocrResp = await browserAPI.runtime.sendMessage({
          action: 'OCR_AND_TRANSLATE_TEXT',
          imageBase64: cropped.dataUrl,
          cropRect
        });

        if (ocrResp && ocrResp.success && ocrResp.translation) {
          showPanelResult(ocrResp.translation, { isNano: true });
          return;
        }

        showPanelError(ocrResp?.error || 'Nenhum texto legível foi detectado na área selecionada.');
        return;
      }

      // Motor Gemini 3.5 Flash Lite: captura limpa ANTES de abrir o painel
      const cropped = await captureCleanCroppedRegion(cropRect, false);
      showFloatingPanel(cropRect, 'translating');

      const transResp = await browserAPI.runtime.sendMessage({
        action: 'TRANSLATE_IMAGE',
        imageBase64: cropped.dataUrl,
        mimeType: 'image/jpeg'
      });

      if (!transResp || !transResp.success) {
        if (transResp?.error === 'NO_API_KEY') {
          showPanelError(transResp.message, true);
        } else {
          showPanelError(transResp?.error || 'Falha ao obter tradução.');
        }
        return;
      }

      showPanelResult(transResp.translation, { isNano: false });
    } catch (err) {
      console.error('Erro no fluxo de tradução:', err);
      if (!floatingPanel) showFloatingPanel(cropRect, 'idle');
      showPanelError(err.message || 'Erro inesperado na captura/tradução.');
    }
  }

  // 2. Atalho 2: Repete tradução na última área memorizada
  async function executeFixedAreaRepeat() {
    try {
      const data = await browserAPI.storage.local.get('lastCropArea');
      const lastArea = data.lastCropArea;

      if (!lastArea || !lastArea.width || !lastArea.height) {
        showToastNotification('Nenhuma zona gravada. Use Alt+Shift+T primeiro.');
        startSelectionOverlay('free');
        return;
      }

      await executePopupTextTranslation(lastArea);
    } catch (err) {
      console.error('Erro na repetição de área fixa:', err);
      showPanelError(err.message || 'Erro ao capturar zona fixa.');
    }
  }

  // 3. Atalho 3: Pipeline Híbrido Nano In-Context (Alt+Shift+Z)
  async function executeNanoInContextFlow(cropRect) {
    try {
      // Captura limpa ANTES de exibir o painel flutuante
      const cropped = await captureCleanCroppedRegion(cropRect, true);
      showFloatingPanel(cropRect, 'translating');

      const sizeKb = Math.round((cropped.dataUrl.length * 0.75) / 1024);
      const imgDimensions = { width: cropped.width, height: cropped.height };

      const imgTransResp = await browserAPI.runtime.sendMessage({
        action: 'OCR_AND_TRANSLATE_IMAGE',
        imageBase64: cropped.dataUrl,
        cropRect,
        imageWidth: imgDimensions.width,
        imageHeight: imgDimensions.height,
        sizeKb
      });

      if (imgTransResp && imgTransResp.success && Array.isArray(imgTransResp.blocks) && imgTransResp.blocks.length > 0) {
        const reconstructedDataUrl = await reconstructTranslatedImageCanvas(
          cropped.dataUrl,
          imgTransResp.blocks,
          imgDimensions
        );
        showPanelImageResult(cropped.dataUrl, reconstructedDataUrl);
        return;
      }

      showPanelError(
        imgTransResp?.error || 'Nenhum texto legível foi detectado na área selecionada.'
      );
    } catch (err) {
      console.error('Erro na Tradução de Imagem Nano In-Context:', err);
      if (!floatingPanel) showFloatingPanel(cropRect, 'idle');
      showPanelError(err.message || 'Erro ao reconstruir imagem traduzida.');
    }
  }

  /**
   * Extrai blocos de texto visíveis do DOM estritamente dentro do retângulo selecionado
   */
  function extractVisibleTextBlocksInRect(rect) {
    const results = [];
    const seenTexts = new Set();

    // 1. Verifica seleção explícita somente se intersectar o retângulo escolhido
    try {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const selText = (sel.toString() || '').trim();
        if (selText.length >= 2) {
          const selRect = sel.getRangeAt(0).getBoundingClientRect();
          const selIntersects =
            selRect.width > 0 &&
            selRect.height > 0 &&
            selRect.right >= rect.x &&
            selRect.left <= rect.x + rect.width &&
            selRect.bottom >= rect.y &&
            selRect.top <= rect.y + rect.height;

          if (selIntersects) {
            seenTexts.add(selText);
            results.push({
              text: selText,
              x: Math.max(0, selRect.left - rect.x),
              y: Math.max(0, selRect.top - rect.y),
              width: Math.max(40, Math.min(rect.width, selRect.width)),
              height: Math.max(18, Math.min(rect.height, selRect.height))
            });
          }
        }
      }
    } catch (_e) {}

    // 2. Extração via TreeWalker de nós de texto visíveis
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    let node;

    while ((node = walker.nextNode())) {
      const text = (node.nodeValue || '').trim();
      if (!text || text.length < 2 || seenTexts.has(text)) continue;

      const parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest('#gemini-floating-panel') || parent.closest('#gemini-translator-overlay')) continue;

      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') continue;

      const style = window.getComputedStyle(parent);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) continue;

      const range = document.createRange();
      range.selectNodeContents(node);
      const clientRect = range.getBoundingClientRect();

      if (clientRect.width < 4 || clientRect.height < 4) continue;

      const intersects =
        clientRect.right >= rect.x + 2 &&
        clientRect.left <= rect.x + rect.width - 2 &&
        clientRect.bottom >= rect.y + 2 &&
        clientRect.top <= rect.y + rect.height - 2;

      if (intersects) {
        const relX = Math.max(0, clientRect.left - rect.x);
        const relY = Math.max(0, clientRect.top - rect.y);
        const relW = Math.min(rect.width - relX, clientRect.width);
        const relH = Math.min(rect.height - relY, clientRect.height);

        seenTexts.add(text);
        results.push({
          text,
          x: relX,
          y: relY,
          width: Math.max(20, relW),
          height: Math.max(16, relH)
        });
      }
    }

    // 3. Inputs, Textareas e SVG text visíveis (sem puxar container textContent)
    const inputs = document.querySelectorAll('input, textarea, svg text');
    for (const el of inputs) {
      if (el.closest('#gemini-floating-panel') || el.closest('#gemini-translator-overlay')) continue;
      const cRect = el.getBoundingClientRect();
      if (cRect.width < 4 || cRect.height < 4) continue;

      const intersects =
        cRect.right >= rect.x + 2 &&
        cRect.left <= rect.x + rect.width - 2 &&
        cRect.bottom >= rect.y + 2 &&
        cRect.top <= rect.y + rect.height - 2;

      if (intersects) {
        let elText = '';
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          elText = (el.value || el.placeholder || '').trim();
        } else {
          elText = (el.textContent || '').trim();
        }
        if (elText.length >= 2 && !seenTexts.has(elText)) {
          seenTexts.add(elText);
          results.push({
            text: elText,
            x: Math.max(0, cRect.left - rect.x),
            y: Math.max(0, cRect.top - rect.y),
            width: Math.max(24, Math.min(rect.width, cRect.width)),
            height: Math.max(16, Math.min(rect.height, cRect.height))
          });
        }
      }
    }

    // Ordena em ordem natural de leitura (topo -> base, esquerda -> direita)
    results.sort((a, b) => (Math.abs(a.y - b.y) > 8 ? a.y - b.y : a.x - b.x));
    return results.slice(0, 40);
  }

  /**
   * Calcula mediana de um array numérico para amostragem robusta de cor de fundo (rejeita pixels de glifos)
   */
  function medianChannel(values) {
    if (!values.length) return 14;
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  /**
   * Amostra pixels ao longo do perímetro externo da caixa de texto para Inpainting Topográfico fiel
   */
  function sampleTopographicPerimeter(ctx, canvasW, canvasH, bx, by, bw, bh) {
    const topR = [], topG = [], topB = [];
    const botR = [], botG = [], botB = [];

    const steps = Math.max(4, Math.min(14, Math.floor(bw / 14)));
    const yAbove = Math.max(0, Math.min(canvasH - 1, by - 2));
    const yBelow = Math.max(0, Math.min(canvasH - 1, by + bh + 2));

    for (let s = 0; s <= steps; s++) {
      const px = Math.max(0, Math.min(canvasW - 1, Math.round(bx + (bw * s) / steps)));
      try {
        const pt = ctx.getImageData(px, yAbove, 1, 1).data;
        topR.push(pt[0]); topG.push(pt[1]); topB.push(pt[2]);
        const pb = ctx.getImageData(px, yBelow, 1, 1).data;
        botR.push(pb[0]); botG.push(pb[1]); botB.push(pb[2]);
      } catch (_e) {}
    }

    const xLeft = Math.max(0, Math.min(canvasW - 1, bx - 2));
    const xRight = Math.max(0, Math.min(canvasW - 1, bx + bw + 2));
    const yMidTop = Math.max(0, Math.min(canvasH - 1, Math.round(by + bh * 0.25)));
    const yMidBot = Math.max(0, Math.min(canvasH - 1, Math.round(by + bh * 0.75)));

    try {
      const pLT = ctx.getImageData(xLeft, yMidTop, 1, 1).data;
      const pRT = ctx.getImageData(xRight, yMidTop, 1, 1).data;
      topR.push(pLT[0], pRT[0]); topG.push(pLT[1], pRT[1]); topB.push(pLT[2], pRT[2]);

      const pLB = ctx.getImageData(xLeft, yMidBot, 1, 1).data;
      const pRB = ctx.getImageData(xRight, yMidBot, 1, 1).data;
      botR.push(pLB[0], pRB[0]); botG.push(pLB[1], pRB[1]); botB.push(pLB[2], pRB[2]);
    } catch (_e) {}

    const topColor = [medianChannel(topR), medianChannel(topG), medianChannel(topB)];
    const bottomColor = [medianChannel(botR), medianChannel(botG), medianChannel(botB)];
    const avgR = (topColor[0] + bottomColor[0]) / 2;
    const avgG = (topColor[1] + bottomColor[1]) / 2;
    const avgB = (topColor[2] + bottomColor[2]) / 2;
    const luminance = 0.299 * avgR + 0.587 * avgG + 0.114 * avgB;

    return { topColor, bottomColor, luminance };
  }

  function parseHexLuminance(hex) {
    if (typeof hex !== 'string') return null;
    const m = hex.trim().match(/^#?([0-9a-f]{6})$/i);
    if (!m) return null;
    const int = parseInt(m[1], 16);
    const r = (int >> 16) & 255;
    const g = (int >> 8) & 255;
    const b = int & 255;
    return 0.299 * r + 0.587 * g + 0.114 * b;
  }

  /**
   * Reconstrói a imagem com Inpainting Topográfico real (mediana perimetral) e ajuste tipográfico adaptativo
   */
  function reconstructTranslatedImageCanvas(sourceDataUrl, translatedBlocks, baseDimensions) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;

          const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
          if (!ctx) {
            resolve(sourceDataUrl);
            return;
          }

          ctx.drawImage(img, 0, 0);

          const scaleX = baseDimensions?.width ? img.width / baseDimensions.width : 1;
          const scaleY = baseDimensions?.height ? img.height / baseDimensions.height : 1;

          for (const block of translatedBlocks) {
            const bx = Math.max(0, Math.round(block.x * scaleX));
            const by = Math.max(0, Math.round(block.y * scaleY));
            const bw = Math.min(canvas.width - bx, Math.round(block.width * scaleX));
            const bh = Math.min(canvas.height - by, Math.round(block.height * scaleY));

            if (bw <= 4 || bh <= 4) continue;

            // 1. Amostragem topográfica real do perímetro da imagem
            const { topColor, bottomColor, luminance } = sampleTopographicPerimeter(
              ctx,
              canvas.width,
              canvas.height,
              bx,
              by,
              bw,
              bh
            );

            // 2. Limpeza da superfície com gradiente vertical topográfico (sempre usa pixels reais)
            const padBg = 2;
            const maskX = Math.max(0, bx - padBg);
            const maskY = Math.max(0, by - padBg);
            const maskW = Math.min(canvas.width - maskX, bw + padBg * 2);
            const maskH = Math.min(canvas.height - maskY, bh + padBg * 2);

            const grad = ctx.createLinearGradient(0, maskY, 0, maskY + maskH);
            grad.addColorStop(0, `rgb(${topColor[0]}, ${topColor[1]}, ${topColor[2]})`);
            grad.addColorStop(1, `rgb(${bottomColor[0]}, ${bottomColor[1]}, ${bottomColor[2]})`);

            ctx.fillStyle = grad;
            ctx.fillRect(maskX, maskY, maskW, maskH);

            // 3. Auto-fit tipográfico adaptativo (calcula fonte ótima sem truncar nem vazar)
            let fontSize = Math.max(10, Math.min(34, Math.round((block.fontSize || bh * 0.65) * scaleY)));
            const words = (block.translatedText || '').trim().split(/\s+/).filter(Boolean);
            if (words.length === 0) continue;

            const padX = Math.max(2, Math.min(6, Math.round(bw * 0.03)));
            const maxW = Math.max(18, bw - padX * 2);
            const weight = block.fontWeight || '600';

            let lines = [];
            for (let attempt = 0; attempt < 7; attempt++) {
              ctx.font = `${weight} ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
              lines = [];
              let currentLine = '';

              for (let i = 0; i < words.length; i++) {
                const candidate = currentLine ? `${currentLine} ${words[i]}` : words[i];
                if (ctx.measureText(candidate).width > maxW && currentLine) {
                  lines.push(currentLine);
                  currentLine = words[i];
                } else {
                  currentLine = candidate;
                }
              }
              if (currentLine) lines.push(currentLine);

              const totalH = lines.length * (fontSize * 1.18);
              const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
              if ((totalH <= bh + 2 && widest <= maxW + 2) || fontSize <= 9) {
                break;
              }
              fontSize = Math.max(9, Math.floor(fontSize * 0.86));
            }

            // 4. Seleciona cor de texto com contraste garantido contra o fundo amostrado
            let finalTextColor = luminance > 138 ? '#0a0a0c' : '#f8fafc';
            if (block.textColor) {
              const candLum = parseHexLuminance(block.textColor);
              if (candLum !== null && Math.abs(candLum - luminance) >= 75) {
                finalTextColor = block.textColor;
              }
            }

            ctx.font = `${weight} ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
            ctx.fillStyle = finalTextColor;
            ctx.textBaseline = 'top';
            ctx.textAlign = block.align === 'center' ? 'center' : 'left';

            const lineHeight = fontSize * 1.18;
            const totalTextHeight = lines.length * lineHeight;
            const startY = by + Math.max(0, Math.round((bh - totalTextHeight) / 2));
            const drawX = block.align === 'center' ? bx + Math.round(bw / 2) : bx + padX;

            for (let l = 0; l < lines.length; l++) {
              ctx.fillText(lines[l], drawX, startY + l * lineHeight, maxW);
            }
            ctx.textAlign = 'left';
          }

          resolve(canvas.toDataURL('image/png'));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Falha ao reconstruir imagem no Canvas Topográfico.'));
      img.src = sourceDataUrl;
    });
  }

  /**
   * Recorte preciso usando escala real (img.naturalWidth / window.innerWidth)
   * com upscale suave opcional para capturas pequenas melhorarem o OCR
   */
  function cropImageWithCanvasOptimized(dataUrl, rect, upscaleSmall = false) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const naturalW = img.naturalWidth || img.width;
          const naturalH = img.naturalHeight || img.height;
          const ratioX = window.innerWidth > 0 ? naturalW / window.innerWidth : (window.devicePixelRatio || 1);
          const ratioY = window.innerHeight > 0 ? naturalH / window.innerHeight : (window.devicePixelRatio || 1);

          const sx = Math.max(0, Math.min(naturalW - 1, Math.round(rect.x * ratioX)));
          const sy = Math.max(0, Math.min(naturalH - 1, Math.round(rect.y * ratioY)));
          const sw = Math.max(1, Math.min(naturalW - sx, Math.round(rect.width * ratioX)));
          const sh = Math.max(1, Math.min(naturalH - sy, Math.round(rect.height * ratioY)));

          let finalWidth = sw;
          let finalHeight = sh;

          // Upscale suave em capturas pequenas para aumentar precisão de OCR (mantendo 1:1 com imgDimensions)
          if (upscaleSmall && finalWidth < 360 && finalHeight < 360) {
            const up = Math.min(2, 520 / Math.max(finalWidth, finalHeight));
            finalWidth = Math.round(finalWidth * up);
            finalHeight = Math.round(finalHeight * up);
          }

          // Limita eixo maior a 1280px para latência mínima e economia de payload
          if (finalWidth > 1280) {
            const scale = 1280 / finalWidth;
            finalWidth = 1280;
            finalHeight = Math.max(1, Math.round(finalHeight * scale));
          }

          const canvas = document.createElement('canvas');
          canvas.width = finalWidth;
          canvas.height = finalHeight;

          const ctx = canvas.getContext('2d', { alpha: false });
          if (!ctx) {
            reject(new Error('Contexto do canvas 2D indisponível.'));
            return;
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, finalWidth, finalHeight);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, finalWidth, finalHeight);

          resolve({
            dataUrl: canvas.toDataURL('image/jpeg', 0.88),
            width: finalWidth,
            height: finalHeight
          });
        } catch (e) {
          reject(e);
        }
      };
      img.onerror = () => reject(new Error('Falha ao decodificar imagem capturada.'));
      img.src = dataUrl;
    });
  }

  function setInteractiveTitle(containerElem, state) {
    while (containerElem.firstChild) {
      containerElem.removeChild(containerElem.firstChild);
    }

    if (state === 'translating') {
      const textSpan = document.createElement('span');
      textSpan.textContent = 'Traduzindo';
      containerElem.appendChild(textSpan);

      const dotsContainer = document.createElement('span');
      dotsContainer.className = 'gemini-trans-dots';
      for (let i = 0; i < 3; i++) {
        const d = document.createElement('span');
        d.textContent = '.';
        dotsContainer.appendChild(d);
      }
      containerElem.appendChild(dotsContainer);
    } else if (state === 'done') {
      containerElem.textContent = 'Flash Lite';
    } else if (state === 'nano-text-done') {
      containerElem.textContent = 'Local · 0T';
    } else if (state === 'nano-done') {
      containerElem.textContent = 'Nano';
    } else if (state === 'error') {
      containerElem.textContent = 'Erro';
    } else {
      containerElem.textContent = 'G.S.T';
    }
  }

  /**
   * Atualiza exclusivamente os botões simbólicos da barra superior (20x20 fixos — Zero Layout Shift)
   */
  function setHeaderContextActions(buttons = []) {
    const actionsEl = document.getElementById('gemini-header-actions');
    if (!actionsEl) return;

    while (actionsEl.firstChild) {
      actionsEl.removeChild(actionsEl.firstChild);
    }

    for (const btn of buttons) {
      actionsEl.appendChild(btn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gemini-trans-icon-btn gemini-trans-btn-close';
    closeBtn.id = 'gemini-btn-close';
    closeBtn.title = 'Fechar (ESC)';
    closeBtn.setAttribute('aria-label', 'Fechar janela');
    closeBtn.appendChild(createSvgIcon('close'));
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeFloatingPanel();
    });
    actionsEl.appendChild(closeBtn);
  }

  // 5. Janela Flutuante Ultra-Compacta (Matte Black, Barra Única 26px, Zero Layout Shift)
  function showFloatingPanel(rect, initialStatus = 'translating') {
    closeFloatingPanel();

    const panel = document.createElement('div');
    panel.id = 'gemini-floating-panel';
    panel.className = 'gemini-trans-panel';
    floatingPanel = panel;

    let panelW = 320;
    let panelH = 180;
    if (window.__geminiSavedPanelSize && typeof window.__geminiSavedPanelSize.width === 'number') {
      panelW = Math.max(172, Math.min(window.innerWidth - 16, window.__geminiSavedPanelSize.width));
      panelH = Math.max(64, Math.min(window.innerHeight - 16, window.__geminiSavedPanelSize.height));
    }
    panel.style.width = `${Math.round(panelW)}px`;
    panel.style.height = `${Math.round(panelH)}px`;

    let posX = rect.x;
    let posY = rect.y + rect.height + 8;

    if (window.__geminiSavedPanelPos && typeof window.__geminiSavedPanelPos.x === 'number') {
      posX = Math.max(8, Math.min(window.innerWidth - panelW - 8, window.__geminiSavedPanelPos.x));
      posY = Math.max(8, Math.min(window.innerHeight - panelH - 8, window.__geminiSavedPanelPos.y));
    } else {
      const padding = 10;
      if (posY + panelH > window.innerHeight) {
        posY = Math.max(padding, rect.y - panelH - padding);
      }
      if (posX + panelW > window.innerWidth) {
        posX = Math.max(padding, window.innerWidth - panelW - padding);
      }
      window.__geminiSavedPanelPos = { x: posX, y: posY };
      browserAPI.storage.local.set({ panelPos: window.__geminiSavedPanelPos }).catch(() => {});
    }

    panel.style.left = `${Math.round(posX)}px`;
    panel.style.top = `${Math.round(posY)}px`;

    const header = document.createElement('div');
    header.className = 'gemini-trans-header';
    header.id = 'gemini-trans-drag-handle';

    const titleDiv = document.createElement('div');
    titleDiv.className = 'gemini-trans-title';

    const titleInteractive = document.createElement('span');
    titleInteractive.id = 'gemini-title-interactive';
    titleInteractive.className = 'gemini-trans-interactive-name';
    setInteractiveTitle(titleInteractive, initialStatus);
    titleDiv.appendChild(titleInteractive);

    const headerActions = document.createElement('div');
    headerActions.className = 'gemini-trans-header-actions';
    headerActions.id = 'gemini-header-actions';

    header.appendChild(titleDiv);
    header.appendChild(headerActions);
    panel.appendChild(header);

    const body = document.createElement('div');
    body.className = 'gemini-trans-body';
    body.id = 'gemini-trans-body';

    const resultDiv = document.createElement('div');
    resultDiv.className = 'gemini-trans-content gemini-trans-content--loading';
    resultDiv.id = 'gemini-trans-result-text';
    resultDiv.textContent = 'Processando...';

    body.appendChild(resultDiv);
    panel.appendChild(body);

    const resizer = document.createElement('div');
    resizer.className = 'gemini-trans-resizer';
    resizer.id = 'gemini-trans-resizer';
    resizer.title = 'Redimensionar';
    panel.appendChild(resizer);

    document.body.appendChild(panel);
    setHeaderContextActions([]);

    const cleanupDrag = setupDrag(panel, header);
    const cleanupResize = setupResize(panel, resizer);
    const onPanelEsc = (e) => {
      if (e.key === 'Escape') closeFloatingPanel();
    };
    window.addEventListener('keydown', onPanelEsc);

    panelCleanup = () => {
      cleanupDrag();
      cleanupResize();
      window.removeEventListener('keydown', onPanelEsc);
    };
  }

  function showPanelResult(text, meta = {}) {
    if (!floatingPanel) return;

    const titleInteractive = document.getElementById('gemini-title-interactive');
    if (titleInteractive) {
      setInteractiveTitle(titleInteractive, meta.isNano ? 'nano-text-done' : 'done');
    }

    const body = document.getElementById('gemini-trans-body');
    if (body) body.classList.remove('gemini-trans-body--image');

    const copyBtn = createActionSquareBtn('copy', 'Copiar tradução', (btn) => {
      navigator.clipboard.writeText(text || '').then(() => {
        while (btn.firstChild) btn.removeChild(btn.firstChild);
        btn.appendChild(createSvgIcon('check'));
        btn.classList.add('is-active');
        btn.title = 'Copiado';
        setTimeout(() => {
          if (!btn.isConnected) return;
          while (btn.firstChild) btn.removeChild(btn.firstChild);
          btn.appendChild(createSvgIcon('copy'));
          btn.classList.remove('is-active');
          btn.title = 'Copiar tradução';
        }, 1200);
      }).catch(() => {});
    });

    setHeaderContextActions([copyBtn]);

    const resultDiv = document.getElementById('gemini-trans-result-text');
    if (!resultDiv) return;
    resultDiv.className = 'gemini-trans-content';
    while (resultDiv.firstChild) {
      resultDiv.removeChild(resultDiv.firstChild);
    }
    resultDiv.textContent = text || '[Nenhum texto detectado]';
  }

  /**
   * Exibe resultado de imagem Nano com botões quadrados simbólicos 20x20 na barra única:
   *  [Alternar Original/Traduzida] [Baixar PNG] [Fechar]
   * Zero barra extra, zero shift ao alternar.
   */
  function showPanelImageResult(originalUrl, translatedUrl) {
    if (!floatingPanel) return;

    const titleInteractive = document.getElementById('gemini-title-interactive');
    if (titleInteractive) {
      setInteractiveTitle(titleInteractive, 'nano-done');
    }

    const body = document.getElementById('gemini-trans-body');
    if (body) body.classList.add('gemini-trans-body--image');

    let showingTranslated = true;

    const imgPreview = document.createElement('img');
    imgPreview.src = translatedUrl;
    imgPreview.alt = 'Imagem traduzida';
    imgPreview.className = 'gemini-trans-preview-img';

    // Botão quadrado único alternável com 1 símbolo (Traduzida ↔ Original)
    const toggleBtn = createActionSquareBtn('compare', 'Ver original', (btn) => {
      showingTranslated = !showingTranslated;
      imgPreview.src = showingTranslated ? translatedUrl : originalUrl;
      btn.classList.toggle('is-active', !showingTranslated);
      btn.setAttribute('aria-pressed', String(!showingTranslated));
      btn.title = showingTranslated ? 'Ver original' : 'Ver traduzida';
      btn.setAttribute('aria-label', btn.title);
    });
    toggleBtn.setAttribute('aria-pressed', 'false');

    // Botão quadrado único de Download PNG imediatamente ao lado do botão alternável
    const downloadBtn = createActionSquareBtn('download', 'Baixar PNG', () => {
      const a = document.createElement('a');
      a.href = showingTranslated ? translatedUrl : originalUrl;
      a.download = `gst-nano-${showingTranslated ? 'traduzida' : 'original'}-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    });

    setHeaderContextActions([toggleBtn, downloadBtn]);

    const resultDiv = document.getElementById('gemini-trans-result-text');
    if (!resultDiv) return;
    resultDiv.className = 'gemini-trans-image-stage';
    while (resultDiv.firstChild) {
      resultDiv.removeChild(resultDiv.firstChild);
    }
    resultDiv.appendChild(imgPreview);
  }

  function showPanelError(errorMessage, showOptionsBtn = false) {
    if (!floatingPanel) return;

    const titleInteractive = document.getElementById('gemini-title-interactive');
    if (titleInteractive) {
      setInteractiveTitle(titleInteractive, 'error');
    }

    const body = document.getElementById('gemini-trans-body');
    if (body) body.classList.remove('gemini-trans-body--image');

    setHeaderContextActions([]);

    const resultDiv = document.getElementById('gemini-trans-result-text');
    if (!resultDiv) return;
    resultDiv.className = 'gemini-trans-content';
    while (resultDiv.firstChild) {
      resultDiv.removeChild(resultDiv.firstChild);
    }

    const errSpan = document.createElement('span');
    errSpan.className = 'gemini-trans-error-text';
    errSpan.textContent = errorMessage;
    resultDiv.appendChild(errSpan);

    if (showOptionsBtn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gemini-trans-error-btn';
      btn.textContent = 'Abrir Opções';
      btn.addEventListener('click', () => {
        browserAPI.runtime.sendMessage({ action: 'OPEN_OPTIONS' }).catch(() => {});
      });
      resultDiv.appendChild(btn);
    }
  }

  function closeFloatingPanel() {
    if (panelCleanup) {
      panelCleanup();
      panelCleanup = null;
    }
    if (floatingPanel) {
      floatingPanel.remove();
      floatingPanel = null;
    }
  }

  function setupDrag(panel, handle) {
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let initialLeft = 0;
    let initialTop = 0;

    const onDown = (e) => {
      if (e.target.closest('.gemini-trans-icon-btn')) return;
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      initialLeft = panel.offsetLeft;
      initialTop = panel.offsetTop;
      handle.style.cursor = 'grabbing';
      e.preventDefault();
    };

    const onMove = (e) => {
      if (!isDragging) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;

      const newLeft = Math.max(0, Math.min(window.innerWidth - panel.offsetWidth, initialLeft + dx));
      const newTop = Math.max(0, Math.min(window.innerHeight - panel.offsetHeight, initialTop + dy));

      panel.style.left = `${newLeft}px`;
      panel.style.top = `${newTop}px`;
    };

    const onUp = () => {
      if (!isDragging) return;
      isDragging = false;
      handle.style.cursor = 'grab';
      window.__geminiSavedPanelPos = { x: panel.offsetLeft, y: panel.offsetTop };
      browserAPI.storage.local.set({ panelPos: window.__geminiSavedPanelPos }).catch(() => {});
    };

    handle.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);

    return () => {
      handle.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }

  function setupResize(panel, resizer) {
    let isResizing = false;
    let startRX = 0;
    let startRY = 0;
    let startW = 0;
    let startH = 0;

    const onDown = (e) => {
      isResizing = true;
      startRX = e.clientX;
      startRY = e.clientY;
      startW = panel.offsetWidth;
      startH = panel.offsetHeight;
      e.stopPropagation();
      e.preventDefault();
    };

    const onMove = (e) => {
      if (!isResizing) return;
      const dx = e.clientX - startRX;
      const dy = e.clientY - startRY;

      const newW = Math.max(172, Math.min(window.innerWidth - panel.offsetLeft - 8, startW + dx));
      const newH = Math.max(64, Math.min(window.innerHeight - panel.offsetTop - 8, startH + dy));

      panel.style.width = `${Math.round(newW)}px`;
      panel.style.height = `${Math.round(newH)}px`;
    };

    const onUp = () => {
      if (!isResizing) return;
      isResizing = false;
      const finalW = Math.round(panel.offsetWidth);
      const finalH = Math.round(panel.offsetHeight);
      window.__geminiSavedPanelSize = { width: finalW, height: finalH };
      browserAPI.storage.local.set({ panelSize: window.__geminiSavedPanelSize }).catch(() => {});
    };

    resizer.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);

    return () => {
      resizer.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }

  function showToastNotification(message) {
    const existing = document.getElementById('gemini-toast-msg');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'gemini-toast-msg';
    toast.className = 'gemini-trans-toast';
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, 3000);
  }

  browserAPI.runtime.onMessage.addListener((message) => {
    if (message.action === 'START_SELECTION') {
      startSelectionOverlay('free');
    } else if (message.action === 'REPEAT_FIXED_SELECTION') {
      executeFixedAreaRepeat();
    } else if (message.action === 'START_NANO_SELECTION') {
      startSelectionOverlay('nano');
    }
  });
})();
