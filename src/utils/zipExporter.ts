import JSZip from 'jszip';
import { EXTENSION_FILES } from '../extensionFiles';
import {
  BASE64_ICON_16,
  BASE64_ICON_32,
  BASE64_ICON_48,
  BASE64_ICON_96,
  BASE64_ICON_128
} from './iconAssets';
import { getExtensionConfig, ExtensionConfig } from './extensionConfig';

const SVG_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <rect width="96" height="96" fill="#121214"/>
  <text x="48" y="28" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-weight="900" font-size="13" fill="#FFFFFF" text-anchor="middle" letter-spacing="1.5">G.S.T</text>
  <circle cx="48" cy="50" r="16" fill="#FFFFFF"/>
  <circle cx="53" cy="48" r="4" fill="#FF0040"/>
</svg>`;

const README_CONTENT = (
  version: string,
  id: string,
  freeKey: string,
  fixedKey: string,
  nanoKey: string,
  textEngine: string
) => `# Gemini Screen Translator (G.S.T) - Firefox Extension

**Versão:** ${version}
**ID:** \`${id}\`
**Atalho 1 (Captura Livre):** \`${freeKey}\`
**Atalho 2 (Zona Fixa):** \`${fixedKey}\`
**Atalho 3 (Tradução de Imagem Nano):** \`${nanoKey}\`
**Motor Padrão (Captura Livre & Zona Fixa):** \`${textEngine === 'tesseract-google-free' ? 'Tesseract.js Local + Google Translate API Gratuito (0 Tokens)' : 'Gemini 3.5 Flash Lite'}\`

Extensão desenvolvida em Vanilla JavaScript, HTML e CSS (Manifest V3) para Mozilla Firefox Desktop com estética Matte Black / Dark Minimalist e geometria estritamente estática.

---

## 1. Como Instalar no Firefox Desktop

1. Descompacte este arquivo .zip em uma pasta local.
2. Abra o Mozilla Firefox e acesse: \`about:debugging#/runtime/this-firefox\`
3. Na seção "Extensões Temporárias", clique no botão "Carregar extensão temporária...".
4. Selecione o arquivo \`manifest.json\` dentro da pasta descompactada.
5. Pronto! A extensão estará carregada e ativa.

---

## 2. Motores e Modalidades de Uso

- **\`${freeKey}\` (Captura Livre) & \`${fixedKey}\` (Zona Fixa)**:
  Nas Opções da extensão, você pode escolher entre:
  1. **Gemini 3.5 Flash Lite**: Visão multimodal direta via payload JPEG compactado e cache LRU em memória.
  2. **Tesseract.js / OCR + Google Translate Gratuito (0 Tokens)**: Extração OCR e tradução em lote único com cascata anti-429 (Google Batch POST → GTX → MyMemory).
- **\`${nanoKey}\` (Tradução de Imagem Nano / In-Context)**:
  OCR visual com escala 1:1, agrupamento de blocos, tradução em lote único e reconstrução no Canvas Topográfico por amostragem mediana perimetral. O pop-up minimalista utiliza botões quadrados simbólicos 20x20 (Alternar Original/Traduzida ao lado de Baixar PNG) sem deslocamento de layout.
`;

export async function downloadExtensionZip(options?: Partial<ExtensionConfig>): Promise<void> {
  const currentConfig = getExtensionConfig();
  const targetVersion = (options?.version || currentConfig.version).trim() || '1.0.0';
  const targetId = (options?.extensionId || currentConfig.extensionId).trim() || 'gemini-screen-translator@firefox.local';
  const targetShortcutFree = (options?.shortcutFree || currentConfig.shortcutFree).trim() || 'Alt+Shift+T';
  const targetShortcutFixed = (options?.shortcutFixed || currentConfig.shortcutFixed).trim() || 'Alt+Shift+Q';
  const targetShortcutNano = (options?.shortcutNano || currentConfig.shortcutNano).trim() || 'Alt+Shift+Z';
  const targetTextEngine = options?.textEngine || currentConfig.textEngine || 'gemini-3.5-flash-lite';

  const zip = new JSZip();

  for (const file of EXTENSION_FILES) {
    let content = file.content;
    if (file.name === 'manifest.json') {
      try {
        const manifestObj = JSON.parse(content);
        manifestObj.version = targetVersion;
        if (manifestObj.browser_specific_settings && manifestObj.browser_specific_settings.gecko) {
          manifestObj.browser_specific_settings.gecko.id = targetId;
        }
        if (manifestObj.commands) {
          if (manifestObj.commands['toggle-selection']) {
            manifestObj.commands['toggle-selection'].suggested_key = {
              default: targetShortcutFree,
              mac: targetShortcutFree,
            };
          }
          if (manifestObj.commands['repeat-fixed-selection']) {
            manifestObj.commands['repeat-fixed-selection'].suggested_key = {
              default: targetShortcutFixed,
              mac: targetShortcutFixed,
            };
          }
          if (manifestObj.commands['nano-image-translation']) {
            manifestObj.commands['nano-image-translation'].suggested_key = {
              default: targetShortcutNano,
              mac: targetShortcutNano,
            };
          }
        }
        content = JSON.stringify(manifestObj, null, 2);
      } catch (_e) {}
    }
    zip.file(file.path, content);
  }

  const iconsFolder = zip.folder('icons');
  if (iconsFolder) {
    iconsFolder.file('icon.svg', SVG_ICON);
    iconsFolder.file('icon-16.png', BASE64_ICON_16, { base64: true });
    iconsFolder.file('icon-32.png', BASE64_ICON_32, { base64: true });
    iconsFolder.file('icon-48.png', BASE64_ICON_48, { base64: true });
    iconsFolder.file('icon-96.png', BASE64_ICON_96, { base64: true });
    iconsFolder.file('icon-128.png', BASE64_ICON_128, { base64: true });
  }

  zip.file(
    'README.md',
    README_CONTENT(targetVersion, targetId, targetShortcutFree, targetShortcutFixed, targetShortcutNano, targetTextEngine)
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gemini-screen-translator-v${targetVersion}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
