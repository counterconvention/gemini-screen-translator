export type TextTranslationEngine = 'gemini-3.5-flash-lite' | 'tesseract-google-free';

export interface ExtensionConfig {
  version: string;
  extensionId: string;
  shortcutFree: string;
  shortcutFixed: string;
  shortcutNano: string;
  textEngine: TextTranslationEngine;
  targetLanguage: string;
  popupNanoTextOnly: boolean;
}

export const DEFAULT_EXTENSION_CONFIG: ExtensionConfig = {
  version: '1.0.0',
  extensionId: 'gemini-screen-translator@firefox.local',
  shortcutFree: 'Alt+Shift+T',
  shortcutFixed: 'Alt+Shift+Q',
  shortcutNano: 'Alt+Shift+Z',
  textEngine: 'gemini-3.5-flash-lite',
  targetLanguage: 'Português do Brasil',
  popupNanoTextOnly: false,
};

const STORAGE_KEY = 'gst_extension_config';

export function getExtensionConfig(): ExtensionConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const resolvedEngine: TextTranslationEngine =
        parsed.textEngine === 'tesseract-google-free' || parsed.popupNanoTextOnly === true
          ? 'tesseract-google-free'
          : 'gemini-3.5-flash-lite';

      return {
        version: parsed.version?.trim() || DEFAULT_EXTENSION_CONFIG.version,
        extensionId: parsed.extensionId?.trim() || DEFAULT_EXTENSION_CONFIG.extensionId,
        shortcutFree: parsed.shortcutFree?.trim() || DEFAULT_EXTENSION_CONFIG.shortcutFree,
        shortcutFixed: parsed.shortcutFixed?.trim() || DEFAULT_EXTENSION_CONFIG.shortcutFixed,
        shortcutNano: parsed.shortcutNano?.trim() || DEFAULT_EXTENSION_CONFIG.shortcutNano,
        textEngine: resolvedEngine,
        targetLanguage: parsed.targetLanguage?.trim() || DEFAULT_EXTENSION_CONFIG.targetLanguage,
        popupNanoTextOnly: resolvedEngine === 'tesseract-google-free',
      };
    }
  } catch (_e) {}
  return { ...DEFAULT_EXTENSION_CONFIG };
}

export function saveExtensionConfig(config: Partial<ExtensionConfig>): ExtensionConfig {
  const current = getExtensionConfig();
  let nextEngine: TextTranslationEngine = current.textEngine;

  if (config.textEngine !== undefined) {
    nextEngine = config.textEngine;
  } else if (config.popupNanoTextOnly !== undefined) {
    nextEngine = config.popupNanoTextOnly ? 'tesseract-google-free' : 'gemini-3.5-flash-lite';
  }

  const updated: ExtensionConfig = {
    version: config.version !== undefined ? config.version.trim() : current.version,
    extensionId: config.extensionId !== undefined ? config.extensionId.trim() : current.extensionId,
    shortcutFree: config.shortcutFree !== undefined ? config.shortcutFree.trim() : current.shortcutFree,
    shortcutFixed: config.shortcutFixed !== undefined ? config.shortcutFixed.trim() : current.shortcutFixed,
    shortcutNano: config.shortcutNano !== undefined ? config.shortcutNano.trim() : current.shortcutNano,
    textEngine: nextEngine,
    targetLanguage: config.targetLanguage !== undefined ? config.targetLanguage.trim() : current.targetLanguage,
    popupNanoTextOnly: nextEngine === 'tesseract-google-free',
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('gst-extension-config-changed', { detail: updated }));
  } catch (_e) {}
  return updated;
}
