import React, { useState, useEffect } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  RotateCcw,
  Copy,
  Check,
  X,
} from 'lucide-react';
import {
  getExtensionConfig,
  saveExtensionConfig,
  DEFAULT_EXTENSION_CONFIG,
  ExtensionConfig,
  TextTranslationEngine,
} from '../utils/extensionConfig';
import { downloadExtensionZip } from '../utils/zipExporter';
import { EXTENSION_AVATAR_DATA_URI } from '../utils/iconAssets';

const GEMINI_TEST_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
];

/** Símbolo único minimalista para alternar Original / Traduzida (idêntico ao content.js) */
const CompareSplitIcon: React.FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="square"
    strokeLinejoin="miter"
    className={className}
    aria-hidden="true"
  >
    <rect x="2" y="2.5" width="12" height="11" />
    <path d="M8 2.5v11" />
    <rect x="2" y="2.5" width="6" height="11" fill="currentColor" stroke="none" />
  </svg>
);

export const OptionsPreview: React.FC = () => {
  const [config, setConfig] = useState<ExtensionConfig>(getExtensionConfig());
  const [apiKey, setApiKey] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);

  const [status, setStatus] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);

  // Estado do preview interativo do pop-up flutuante (zero layout shift)
  const [previewMode, setPreviewMode] = useState<'nano' | 'text'>('nano');
  const [showOriginal, setShowOriginal] = useState<boolean>(false);
  const [copiedDemo, setCopiedDemo] = useState<boolean>(false);
  const [downloadedDemo, setDownloadedDemo] = useState<boolean>(false);

  useEffect(() => {
    setConfig(getExtensionConfig());
  }, []);

  const handleTestConnection = async () => {
    if (!apiKey || apiKey.trim() === '') {
      setStatus({ message: 'Informe uma chave de API do Gemini para testar.', type: 'error' });
      return;
    }
    setIsTesting(true);
    setStatus({ message: 'Validando chave na API Gemini...', type: 'info' });
    const t0 = performance.now();

    try {
      let lastStatus = 0;
      let lastErr = '';

      for (const modelName of GEMINI_TEST_MODELS) {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey.trim()}`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'Ping' }] }],
            generationConfig: { temperature: 0.0, maxOutputTokens: 8 },
          }),
        });
        const data = await res.json().catch(() => ({}));
        lastStatus = res.status;
        lastErr = data?.error?.message || res.statusText;

        if (res.ok) {
          const elapsed = Math.round(performance.now() - t0);
          setStatus({
            message: `Conexão validada (${modelName} · ${elapsed}ms).`,
            type: 'success',
          });
          return;
        }
        if (res.status !== 404) break;
      }

      setStatus({ message: `Falha na conexão (${lastStatus}): ${lastErr}`, type: 'error' });
    } catch (err: any) {
      setStatus({ message: `Erro de rede ao testar: ${err.message}`, type: 'error' });
    } finally {
      setIsTesting(false);
    }
  };

  const handleUpdateConfig = (partial: Partial<ExtensionConfig>) => {
    const updated = saveExtensionConfig(partial);
    setConfig(updated);
  };

  const handleResetShortcuts = () => {
    handleUpdateConfig({
      shortcutFree: DEFAULT_EXTENSION_CONFIG.shortcutFree,
      shortcutFixed: DEFAULT_EXTENSION_CONFIG.shortcutFixed,
      shortcutNano: DEFAULT_EXTENSION_CONFIG.shortcutNano,
    });
    setStatus({
      message: 'Atalhos restaurados para Alt+Shift+T, Alt+Shift+Q e Alt+Shift+Z.',
      type: 'info',
    });
  };

  const handleResetAllDefaults = () => {
    const reset = saveExtensionConfig(DEFAULT_EXTENSION_CONFIG);
    setConfig(reset);
    setStatus({
      message: 'Versão, ID, motor e atalhos restaurados para os padrões.',
      type: 'info',
    });
  };

  const handleDownload = async () => {
    setIsDownloading(true);
    try {
      await downloadExtensionZip(config);
      setStatus({
        message: `Pacote gemini-screen-translator-v${config.version}.zip gerado.`,
        type: 'success',
      });
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    saveExtensionConfig(config);
    setTimeout(() => {
      setIsSaving(false);
      setStatus({
        message: 'Preferências, motor de tradução e atalhos salvos.',
        type: 'success',
      });
    }, 100);
  };

  const handleCopyDemo = () => {
    const sample = 'Configurações salvas. Motor em lote ativo sem limite HTTP 429.';
    navigator.clipboard?.writeText(sample).catch(() => {});
    setCopiedDemo(true);
    setTimeout(() => setCopiedDemo(false), 1200);
  };

  const handleDownloadDemoPng = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0c0c0f';
      ctx.fillRect(0, 0, 480, 240);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.strokeRect(16, 16, 448, 208);
      ctx.fillStyle = '#f4f4f5';
      ctx.font = '600 18px sans-serif';
      ctx.fillText(
        showOriginal ? 'SYSTEM OVERRIDE READY' : 'SOBREPOSIÇÃO DO SISTEMA PRONTA',
        36,
        112
      );
      ctx.fillStyle = '#a1a1aa';
      ctx.font = '400 13px monospace';
      ctx.fillText(
        showOriginal ? 'Press Alt+Shift+Z for In-Context mode' : 'Pressione Alt+Shift+Z para modo In-Context',
        36,
        142
      );
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `gst-nano-${showOriginal ? 'original' : 'traduzida'}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setDownloadedDemo(true);
    setTimeout(() => setDownloadedDemo(false), 900);
  };

  const isLocalFreeEngine = config.textEngine === 'tesseract-google-free';

  return (
    <div className="flex flex-col gap-3 select-none">
      {/* 1. Header Estático (Altura Fixa 52px — Zero Layout Shift, Zero Pills) */}
      <header className="bg-[#08080a] border border-white/10 px-4 h-[52px] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={EXTENSION_AVATAR_DATA_URI}
            alt="G.S.T"
            className="w-6 h-6 object-cover border border-white/15 bg-black shrink-0"
          />
          <h1 className="text-[13px] font-semibold text-white tracking-tight whitespace-nowrap">
            Gemini Screen Translator
          </h1>
          <span className="text-[11px] font-mono text-zinc-500 whitespace-nowrap tabular-nums hidden sm:inline">
            v{config.version} · Firefox MV3
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetAllDefaults}
            className="w-7 h-7 bg-black border border-white/15 hover:border-white/35 hover:bg-[#141418] text-zinc-400 hover:text-white transition flex items-center justify-center cursor-pointer"
            title="Restaurar padrões"
            aria-label="Restaurar padrões"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={isDownloading}
            className="h-7 px-3 bg-white hover:bg-zinc-200 text-black text-[11px] font-mono font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{isDownloading ? 'Gerando...' : 'Baixar .zip'}</span>
          </button>
        </div>
      </header>

      {/* 2. Grade Principal (2 Colunas no Desktop, Geometria Estritamente Fixa) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Coluna Esquerda: Formulário Padronizado de Opções */}
        <form onSubmit={handleSave} className="lg:col-span-7 flex flex-col gap-3">
          {/* Bloco: Metadados do Pacote */}
          <section className="bg-[#08080a] border border-white/10 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2 h-6">
              <h2 className="text-xs font-semibold text-white">Pacote Firefox</h2>
              <span className="text-[10.5px] font-mono text-zinc-500 tabular-nums">
                manifest.json
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="pkg-version" className="text-[11px] text-zinc-400 font-medium">
                  Versão
                </label>
                <input
                  id="pkg-version"
                  type="text"
                  value={config.version}
                  onChange={(e) => handleUpdateConfig({ version: e.target.value })}
                  placeholder="1.0.0"
                  className="h-8 bg-black border border-white/[0.14] focus:border-white px-2.5 text-xs text-white font-mono outline-none transition"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="pkg-id" className="text-[11px] text-zinc-400 font-medium">
                  ID da Extensão
                </label>
                <input
                  id="pkg-id"
                  type="text"
                  value={config.extensionId}
                  onChange={(e) => handleUpdateConfig({ extensionId: e.target.value })}
                  placeholder="gemini-screen-translator@firefox.local"
                  className="h-8 bg-black border border-white/[0.14] focus:border-white px-2.5 text-xs text-white font-mono outline-none transition"
                />
              </div>
            </div>
          </section>

          {/* Bloco: Motor de Tradução & Credenciais */}
          <section className="bg-[#08080a] border border-white/10 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2 h-6">
              <h2 className="text-xs font-semibold text-white">Motor de Tradução e Credenciais</h2>
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10.5px] font-mono text-zinc-400 hover:text-white border-b border-white/20 hover:border-white transition whitespace-nowrap"
              >
                API Key Gemini ↗
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="opt-lang" className="text-[11px] text-zinc-400 font-medium">
                  Idioma de Destino
                </label>
                <select
                  id="opt-lang"
                  value={config.targetLanguage}
                  onChange={(e) => handleUpdateConfig({ targetLanguage: e.target.value })}
                  className="h-8 w-full bg-black border border-white/[0.14] px-2.5 text-xs text-white font-mono outline-none focus:border-white transition cursor-pointer"
                >
                  <option value="Português do Brasil">Português do Brasil</option>
                  <option value="Inglês">Inglês</option>
                  <option value="Espanhol">Espanhol</option>
                  <option value="Francês">Francês</option>
                  <option value="Alemão">Alemão</option>
                  <option value="Japonês">Japonês</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="opt-engine" className="text-[11px] text-zinc-400 font-medium">
                  Motor (Captura Livre e Zona Fixa)
                </label>
                <select
                  id="opt-engine"
                  value={config.textEngine}
                  onChange={(e) =>
                    handleUpdateConfig({ textEngine: e.target.value as TextTranslationEngine })
                  }
                  className="h-8 w-full bg-black border border-white/[0.14] px-2.5 text-xs text-white font-mono outline-none focus:border-white transition cursor-pointer"
                >
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (Nuvem)</option>
                  <option value="tesseract-google-free">Tesseract.js + Google Translate (0T)</option>
                </select>
              </div>
            </div>

            {/* Faixa Estática de Especificação (Altura Estritamente Fixa: 42px — Zero Shift) */}
            <div className="bg-[#0d0d10] border border-white/[0.08] px-3 h-[42px] flex items-center justify-between gap-3 overflow-hidden">
              <span className="text-[10.5px] font-mono text-zinc-400 truncate min-w-0">
                {isLocalFreeEngine
                  ? 'Tesseract.js + Google Translate em lote · 0 tokens e cascata anti-429.'
                  : 'Gemini 3.5 Flash Lite · Visão multimodal de baixa latência via JPEG.'}
              </span>
              <span className="text-[10px] font-mono text-white whitespace-nowrap shrink-0">
                {isLocalFreeEngine ? '0 TOKENS · LOTE' : 'NUVEM · IA'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2 relative flex items-center">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Chave API Gemini (AIzaSy...)"
                  className="w-full h-8 bg-black border border-white/[0.14] pl-2.5 pr-8 text-xs text-white font-mono outline-none focus:border-white transition"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="absolute right-1 w-6 h-6 text-zinc-500 hover:text-white transition flex items-center justify-center cursor-pointer"
                  title="Mostrar ou ocultar chave"
                  aria-label="Mostrar ou ocultar chave"
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isTesting}
                className="h-8 px-3 border border-white/[0.14] bg-[#0d0d10] hover:bg-[#16161b] hover:border-white/30 text-[11px] font-semibold text-white transition cursor-pointer font-mono flex items-center justify-center whitespace-nowrap disabled:opacity-60"
              >
                {isTesting ? 'Testando...' : 'Testar Conexão'}
              </button>
            </div>
          </section>

          {/* Bloco: Atalhos de Teclado */}
          <section className="bg-[#08080a] border border-white/10 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2 h-6">
              <h2 className="text-xs font-semibold text-white">Atalhos de Teclado</h2>
              <button
                type="button"
                onClick={handleResetShortcuts}
                className="w-6 h-6 bg-black border border-white/[0.12] hover:border-white/35 text-zinc-400 hover:text-white transition flex items-center justify-center cursor-pointer"
                title="Restaurar atalhos padrão"
                aria-label="Restaurar atalhos padrão"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="bg-[#0d0d10] p-2.5 border border-white/[0.08] flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-1">
                  <strong className="text-zinc-200 text-[11px] font-medium whitespace-nowrap">
                    Captura Livre
                  </strong>
                  <span className="text-[10px] font-mono text-zinc-500">Texto</span>
                </div>
                <input
                  type="text"
                  value={config.shortcutFree}
                  onChange={(e) => handleUpdateConfig({ shortcutFree: e.target.value })}
                  placeholder="Alt+Shift+T"
                  className="h-8 w-full bg-black border border-white/[0.14] focus:border-white px-2 text-xs font-mono text-white outline-none transition font-semibold"
                />
              </div>

              <div className="bg-[#0d0d10] p-2.5 border border-white/[0.08] flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-1">
                  <strong className="text-zinc-200 text-[11px] font-medium whitespace-nowrap">
                    Zona Fixa
                  </strong>
                  <span className="text-[10px] font-mono text-zinc-500">Repetir</span>
                </div>
                <input
                  type="text"
                  value={config.shortcutFixed}
                  onChange={(e) => handleUpdateConfig({ shortcutFixed: e.target.value })}
                  placeholder="Alt+Shift+Q"
                  className="h-8 w-full bg-black border border-white/[0.14] focus:border-white px-2 text-xs font-mono text-white outline-none transition font-semibold"
                />
              </div>

              <div className="bg-[#0d0d10] p-2.5 border border-white/[0.08] flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-1">
                  <strong className="text-zinc-200 text-[11px] font-medium whitespace-nowrap">
                    Nano Híbrido
                  </strong>
                  <span className="text-[10px] font-mono text-zinc-500">Imagem</span>
                </div>
                <input
                  type="text"
                  value={config.shortcutNano}
                  onChange={(e) => handleUpdateConfig({ shortcutNano: e.target.value })}
                  placeholder="Alt+Shift+Z"
                  className="h-8 w-full bg-black border border-white/[0.14] focus:border-white px-2 text-xs font-mono text-white outline-none transition font-semibold"
                />
              </div>
            </div>
          </section>

          {/* Ação Principal */}
          <button
            type="submit"
            disabled={isSaving}
            className="w-full h-9 px-3 border border-white bg-white hover:bg-zinc-200 text-[11.5px] font-bold text-black transition cursor-pointer font-mono flex items-center justify-center whitespace-nowrap disabled:opacity-60"
          >
            {isSaving ? 'Salvando...' : 'Salvar Preferências'}
          </button>

          {/* Barra de Status com Altura Fixa (36px — Zero Layout Shift) */}
          <div className="h-9">
            {status ? (
              <div
                role="status"
                aria-live="polite"
                className={`h-full px-3 text-[11px] border font-mono flex items-center justify-between gap-2 ${
                  status.type === 'success'
                    ? 'bg-[#08110e] text-emerald-300 border-emerald-500/35'
                    : status.type === 'error'
                    ? 'bg-[#140909] text-red-400 border-red-500/35'
                    : 'bg-[#0d0d10] text-zinc-200 border-white/20'
                }`}
              >
                <span className="truncate min-w-0">{status.message}</span>
                <button
                  type="button"
                  onClick={() => setStatus(null)}
                  className="w-5 h-5 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                  title="Fechar"
                  aria-label="Fechar"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <div className="h-full px-3 text-[10.5px] font-mono text-zinc-600 border border-white/[0.08] bg-[#040406] flex items-center justify-center">
                Pronto · Geometria Estática
              </div>
            )}
          </div>
        </form>

        {/* Coluna Direita: Preview Interativo do Pop-up Ultra-Compacto (Matte Black + Ícones 20x20) */}
        <aside className="lg:col-span-5 bg-[#08080a] border border-white/10 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-2 h-6">
            <h2 className="text-xs font-semibold text-white">Pop-up de Tradução</h2>

            {/* Controle Segmentado Funcional (Zero Layout Shift) */}
            <div className="flex items-center border border-white/[0.12] bg-black">
              <button
                type="button"
                onClick={() => setPreviewMode('nano')}
                className={`h-5 px-2 text-[10px] font-mono transition cursor-pointer whitespace-nowrap ${
                  previewMode === 'nano'
                    ? 'bg-white text-black font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Nano
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('text')}
                className={`h-5 px-2 text-[10px] font-mono transition cursor-pointer whitespace-nowrap ${
                  previewMode === 'text'
                    ? 'bg-white text-black font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Texto
              </button>
            </div>
          </div>

          {/* Palco com Altura Fixa (236px — Zero Layout Shift entre modos) */}
          <div className="h-[236px] bg-black border border-white/[0.08] p-4 flex items-center justify-center">
            {/* Simulação fiel pixel-a-pixel do Pop-up Flutuante da Extensão */}
            <div className="w-full max-w-[320px] h-[180px] bg-[#08080a] border border-white/[0.14] flex flex-col overflow-hidden relative">
              {/* Barra Única Superior: 26px fixos */}
              <div className="h-[26px] min-h-[26px] max-h-[26px] px-1 pl-2 bg-[#0d0d10] border-b border-white/[0.09] flex items-center justify-between gap-2 shrink-0">
                <span className="font-mono text-[10px] font-semibold text-zinc-400 truncate">
                  {previewMode === 'nano'
                    ? 'Nano'
                    : isLocalFreeEngine
                    ? 'Local · 0T'
                    : 'Flash Lite'}
                </span>

                {/* Botões Quadrados Simbólicos 20x20 */}
                <div className="flex items-center gap-[3px] shrink-0 h-5">
                  {previewMode === 'nano' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowOriginal((prev) => !prev)}
                        aria-pressed={showOriginal}
                        title={showOriginal ? 'Ver traduzida' : 'Ver original'}
                        aria-label={showOriginal ? 'Ver traduzida' : 'Ver original'}
                        className={`w-5 h-5 border flex items-center justify-center transition cursor-pointer ${
                          showOriginal
                            ? 'bg-white text-black border-white'
                            : 'bg-black text-zinc-400 border-white/[0.12] hover:bg-[#18181b] hover:text-white hover:border-white/30'
                        }`}
                      >
                        <CompareSplitIcon className="w-[11px] h-[11px]" />
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadDemoPng}
                        title="Baixar PNG"
                        aria-label="Baixar PNG"
                        className={`w-5 h-5 border flex items-center justify-center transition cursor-pointer ${
                          downloadedDemo
                            ? 'bg-white text-black border-white'
                            : 'bg-black text-zinc-400 border-white/[0.12] hover:bg-[#18181b] hover:text-white hover:border-white/30'
                        }`}
                      >
                        {downloadedDemo ? (
                          <Check className="w-[11px] h-[11px]" />
                        ) : (
                          <Download className="w-[11px] h-[11px]" />
                        )}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCopyDemo}
                      title={copiedDemo ? 'Copiado' : 'Copiar tradução'}
                      aria-label={copiedDemo ? 'Copiado' : 'Copiar tradução'}
                      className={`w-5 h-5 border flex items-center justify-center transition cursor-pointer ${
                        copiedDemo
                          ? 'bg-white text-black border-white'
                          : 'bg-black text-zinc-400 border-white/[0.12] hover:bg-[#18181b] hover:text-white hover:border-white/30'
                      }`}
                    >
                      {copiedDemo ? (
                        <Check className="w-[11px] h-[11px]" />
                      ) : (
                        <Copy className="w-[11px] h-[11px]" />
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowOriginal(false);
                      setStatus({ message: 'Pop-up fecha instantaneamente via clique ou tecla ESC.', type: 'info' });
                    }}
                    title="Fechar (ESC)"
                    aria-label="Fechar janela"
                    className="w-5 h-5 border border-transparent bg-transparent hover:bg-white/[0.12] hover:border-white/[0.18] text-zinc-400 hover:text-white flex items-center justify-center transition cursor-pointer"
                  >
                    <X className="w-[11px] h-[11px]" />
                  </button>
                </div>
              </div>

              {/* Corpo Único Sem Barras Internas Extras */}
              {previewMode === 'nano' ? (
                <div className="flex-1 p-1 bg-[#08080a] overflow-hidden flex items-center justify-center">
                  <div className="w-full h-full bg-[#0c0c0f] border border-white/[0.06] flex flex-col justify-center px-4 gap-1.5">
                    <div className="text-[12px] font-semibold text-white tracking-tight truncate">
                      {showOriginal ? 'SYSTEM OVERRIDE READY' : 'SOBREPOSIÇÃO DO SISTEMA PRONTA'}
                    </div>
                    <div className="text-[10.5px] font-mono text-zinc-400 truncate">
                      {showOriginal
                        ? 'Press Alt+Shift+Z for In-Context mode'
                        : 'Pressione Alt+Shift+Z para modo In-Context'}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 px-2.5 py-2 bg-[#08080a] text-[12.5px] leading-[1.45] text-zinc-100 overflow-y-auto select-text">
                  Configurações salvas. Tradução em lote ativa com cascata anti-429 e zero deslocamento de layout.
                </div>
              )}

              {/* Alça de Redimensionamento */}
              <div
                aria-hidden="true"
                className="absolute right-[3px] bottom-[3px] w-[5px] h-[5px] border-r-[1.5px] border-b-[1.5px] border-white/30 pointer-events-none"
              />
            </div>
          </div>

          {/* Legenda Compacta dos Símbolos (Estática) */}
          <div className="grid grid-cols-3 gap-2 pt-1 text-[10px] font-mono text-zinc-400">
            <div className="flex items-center gap-1.5 border border-white/[0.08] bg-[#0d0d10] px-2 h-7">
              <CompareSplitIcon className="w-3 h-3 text-white shrink-0" />
              <span className="truncate">Orig / Trad</span>
            </div>
            <div className="flex items-center gap-1.5 border border-white/[0.08] bg-[#0d0d10] px-2 h-7">
              <Download className="w-3 h-3 text-white shrink-0" />
              <span className="truncate">Baixar PNG</span>
            </div>
            <div className="flex items-center gap-1.5 border border-white/[0.08] bg-[#0d0d10] px-2 h-7">
              <Copy className="w-3 h-3 text-white shrink-0" />
              <span className="truncate">Copiar</span>
            </div>
          </div>

          {/* Resumo Técnico Compacto das Correções */}
          <div className="border-t border-white/[0.08] pt-3 flex flex-col gap-1.5 text-[10.5px] font-mono text-zinc-400">
            <div className="flex items-center justify-between">
              <span>Tradução gratuita</span>
              <span className="text-zinc-200">Lote único · Anti-429</span>
            </div>
            <div className="flex items-center justify-between">
              <span>OCR In-Context</span>
              <span className="text-zinc-200">Escala 1:1 · Engine 2</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Canvas Topográfico</span>
              <span className="text-zinc-200">Mediana perimetral</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
