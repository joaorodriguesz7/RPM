'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  Box,
  Camera,
  ExternalLink,
  Maximize2,
  Minimize2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { Homologated3dAssetMetadata } from '@/shared/api-contracts';
import { listHomologated3dAssets } from '@/engine3d/asset-manifest';
import {
  CAMERA_LIMITS,
  GARAGE_CAMERA_PRESETS,
  CAMERA_PRESET_CONFIGS,
  formatAssetSizeMb,
  resolvePresetFromKey,
  type GarageCameraPreset,
  type RubyStudioTelemetry,
} from '@/engine3d/camera-presets';
import { RubyStudioErrorBoundary } from '@/engine3d/ruby-studio-error-boundary';
import { detectWebGLSupport, type WebGLCapabilityReport } from '@/engine3d/webgl-support';
import type { KeyboardAzimuthNudge } from '@/engine3d/ruby-studio-canvas';
import { Badge, SectionEyebrow } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';

export type { GarageCameraPreset };

const LazyRubyStudioCanvas = dynamic(() => import('@/engine3d/ruby-studio-canvas'), {
  ssr: false,
  loading: () => (
    <div
      role="status"
      aria-live="polite"
      className="flex h-full w-full items-center justify-center bg-[#0A0C10] px-6 text-center"
    >
      <div className="space-y-2.5">
        <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#D1193E] border-t-transparent" />
        <p className="text-xs text-[#A5A9B1]">Inicializando motor Ruby Studio WebGL…</p>
      </div>
    </div>
  ),
});

export interface GarageStageFrameProps {
  vehicleTitle?: string | null;
  versionSubtitle?: string | null;
  photoUrl?: string | null;
  photoAttribution?: string | null;
  asset3d?: Homologated3dAssetMetadata | null;
  hasHomologatedGlb?: boolean;
  isDemoMode?: boolean;
  demoAssets?: readonly Homologated3dAssetMetadata[];
  onSelectDemoAsset?: (assetId: string) => void;
  onRequestDemo3d?: () => void;
  onExitDemo3d?: () => void;
  onRequestAddVehicle?: () => void;
  addVehicleLabel?: string;
  className?: string;
}

const DEMO_MODEL_SHORT_LABELS: Readonly<Record<string, string>> = {
  'fiat-uno-2001-bma-cc-by-4': 'Fiat Uno 2001',
  'honda-civic-eg6-rifdanzz-cc-by-4': 'Honda Civic EG6',
  'peugeot-208-muha692-cc-by-4': 'Peugeot 208',
  'lamborghini-gallardo-alieeen-cc-by-4': 'Lamborghini Gallardo',
};

function getDemoModelShortLabel(asset: Homologated3dAssetMetadata): string {
  return DEMO_MODEL_SHORT_LABELS[asset.assetId] ?? (asset.title.split('(')[0]?.trim() || asset.title);
}

function formatTrianglesShort(triangles: number): string {
  if (triangles >= 1000) {
    return `${(triangles / 1000).toFixed(1).replace('.', ',')}k tri`;
  }
  return `${triangles} tri`;
}

/**
 * Dedicated Ruby Studio stage for /garagem (Creative Engineering Nível 3).
 * - Strict lazy loading: Three.js / R3F / Drei are ONLY loaded when an audited Gate G8 GLB is active.
 * - Never substitutes a generic 3D car: defaults to honest photographic Ruby Studio fallback.
 * - Selective Liquid Glass reserved strictly for the floating 3D camera toolbar.
 */
export function GarageStageFrame({
  vehicleTitle = null,
  versionSubtitle = null,
  photoUrl = null,
  photoAttribution = null,
  asset3d = null,
  hasHomologatedGlb,
  isDemoMode = false,
  demoAssets,
  onSelectDemoAsset,
  onRequestDemo3d,
  onExitDemo3d,
  onRequestAddVehicle,
  addVehicleLabel = 'Entrar para vincular veículo',
  className,
}: GarageStageFrameProps) {
  const stageContainerRef = useRef<HTMLElement | null>(null);

  const activeAsset3d = asset3d ?? null;
  const availableDemoAssets = demoAssets ?? listHomologated3dAssets();
  const hasReal3dAsset = Boolean(activeAsset3d) || Boolean(hasHomologatedGlb && activeAsset3d);

  const [viewMode, setViewMode] = useState<'3d' | 'photo'>(hasReal3dAsset ? '3d' : 'photo');
  const [selectedPreset, setSelectedPreset] = useState<GarageCameraPreset>('Perspectiva');
  const [presetRevision, setPresetRevision] = useState(0);
  const [keyboardNudge, setKeyboardNudge] = useState<KeyboardAzimuthNudge | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [telemetry, setTelemetry] = useState<RubyStudioTelemetry | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [webglReport, setWebglReport] = useState<WebGLCapabilityReport | null>(null);
  const [prevAssetId, setPrevAssetId] = useState<string | null>(activeAsset3d?.assetId ?? null);

  const currentAssetId = activeAsset3d?.assetId ?? null;
  if (currentAssetId !== prevAssetId) {
    setPrevAssetId(currentAssetId);
    setViewMode(activeAsset3d ? '3d' : 'photo');
    setSelectedPreset('Perspectiva');
    setPresetRevision((r) => r + 1);
    setTelemetry(null);
    setLoadError(null);
  }

  // Probe WebGL ONLY when a 3D view is actually requested (client-only microtask to avoid SSR mismatch)
  useEffect(() => {
    if (!activeAsset3d || viewMode !== '3d') return;
    if (webglReport !== null) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        setWebglReport(detectWebGLSupport());
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeAsset3d, viewMode, webglReport]);

  // Sync fullscreen state cleanly
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const webglUnavailableReason =
    webglReport && !webglReport.supported ? webglReport.reason : null;
  const is3dActive =
    Boolean(activeAsset3d) &&
    viewMode === '3d' &&
    !loadError &&
    webglUnavailableReason === null;

  const selectPreset = useCallback((preset: GarageCameraPreset) => {
    setSelectedPreset(preset);
    setPresetRevision((rev) => rev + 1);
  }, []);

  const handleStageKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!is3dActive) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      const matchedPreset = resolvePresetFromKey(event.key);
      if (matchedPreset) {
        event.preventDefault();
        selectPreset(matchedPreset);
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setKeyboardNudge((prev) => ({
          deltaRad: CAMERA_LIMITS.keyboardAzimuthStepRad,
          seq: (prev?.seq ?? 0) + 1,
        }));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setKeyboardNudge((prev) => ({
          deltaRad: -CAMERA_LIMITS.keyboardAzimuthStepRad,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [is3dActive, selectPreset],
  );

  const handleToggleFullscreen = useCallback(async () => {
    const el = stageContainerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted embeds/browsers
    }
  }, []);

  const handleTelemetry = useCallback((next: RubyStudioTelemetry) => {
    setTelemetry(next);
  }, []);

  const handleLoadError = useCallback((message: string) => {
    setLoadError(message);
  }, []);

  const effectiveTitle = isDemoMode
    ? (activeAsset3d?.title ?? 'Fiat Uno 2001 (1ª geração · Tipo 146 / Mille)')
    : (vehicleTitle ?? 'Nenhum veículo vinculado');

  const effectiveSubtitle =
    isDemoMode && activeAsset3d
      ? `Demonstração Gate G8 · ${activeAsset3d.author} (${activeAsset3d.licenseId.replace(/-/g, ' ')}) · ${activeAsset3d.hdriAttribution}`
      : isDemoMode
        ? 'Demonstração Gate G8 · Asset licenciado CC BY 4.0 com HDRI Poly Haven (CC0 1.0)'
        : (versionSubtitle ??
          'Entre para vincular seu veículo real ou inspecione o palco 3D homologado sob demanda.');

  const correspondenceLabel =
    activeAsset3d?.correspondence === 'exact_version'
      ? 'Versão exata'
      : 'Representativo de geração';

  return (
    <div className={cn('space-y-3', className)}>
      <section
        ref={stageContainerRef}
        tabIndex={is3dActive ? 0 : undefined}
        onKeyDown={handleStageKeyDown}
        aria-label="Palco da garagem Ruby Studio"
        className={cn(
          'rpm-studio-stage relative flex flex-col justify-between overflow-hidden rounded-[18px] border border-white/[0.1] focus-visible:outline-2 focus-visible:outline-[#DC7387]',
          isFullscreen
            ? 'min-h-dvh rounded-none border-0'
            : is3dActive
              ? 'min-h-[540px] sm:min-h-[490px]'
              : 'min-h-[400px] sm:min-h-[470px]',
        )}
      >
      {/* STATE 1: Active Homologated 3D WebGL Canvas (strictly lazy-loaded) */}
      {is3dActive && activeAsset3d ? (
        <div className="absolute inset-0 z-0">
          <RubyStudioErrorBoundary
            resetKey={activeAsset3d.assetId}
            onError={(err) => setLoadError(err.message || 'Falha no contexto WebGL.')}
            fallback={
              <div className="flex h-full w-full items-center justify-center bg-[#0B0D10] p-6 text-center">
                <div className="max-w-sm space-y-2 rounded-[14px] border border-[#F59E0B]/35 bg-[#12161C] p-4">
                  <AlertTriangle className="mx-auto h-5 w-5 text-[#F59E0B]" aria-hidden="true" />
                  <p className="text-sm font-semibold text-[#F2F1F0]">
                    Fallback fotográfico ativado
                  </p>
                  <p className="text-xs text-[#A5A9B1]">
                    O renderizador WebGL encontrou um erro neste dispositivo. Todos os registros da
                    sua garagem permanecem operacionais.
                  </p>
                </div>
              </div>
            }
          >
            <LazyRubyStudioCanvas
              asset={activeAsset3d}
              preset={selectedPreset}
              presetRevision={presetRevision}
              keyboardNudge={keyboardNudge}
              maxDpr={webglReport?.maxDpr ?? 2}
              onTelemetry={handleTelemetry}
              onLoadError={handleLoadError}
            />
          </RubyStudioErrorBoundary>
          {/* Subtle top/bottom studio legibility gradients (never heavy cards over the car) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#090A0C]/85 via-[#090A0C]/35 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#090A0C]/85 via-[#090A0C]/30 to-transparent"
          />
        </div>
      ) : null}

      {/* STATE 2: Photographic Ruby Studio Fallback (real verified catalog photo, zero generic 3D) */}
      {!is3dActive && photoUrl ? (
        <div className="absolute inset-0 z-0 overflow-hidden bg-[#0B0D10]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoUrl}
            alt={vehicleTitle ?? 'Fotografia verificada do veículo na garagem'}
            className="h-full w-full object-cover object-center opacity-85"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_65%_at_50%_55%,transparent_28%,rgba(9,10,12,0.82)_100%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#090A0C]/90 via-[#090A0C]/45 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#090A0C]/92 via-[#090A0C]/55 to-transparent"
          />
        </div>
      ) : null}

      {/* Top Studio Metadata Bar */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-3 p-4 sm:p-6">
        <div className="min-w-0 space-y-1">
          <SectionEyebrow className="text-[#DC7387]">
            {isDemoMode
              ? 'Demonstração Gate G8 · Ruby Studio 3D'
              : is3dActive
                ? 'Ruby Studio · Palco 3D homologado'
                : 'Ruby Studio · Palco pessoal'}
          </SectionEyebrow>
          <h2 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-semibold tracking-[-0.025em] text-[#F2F1F0]">
            {effectiveTitle}
          </h2>
          <p className="max-w-xl text-xs text-[#C4C7CE]">{effectiveSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {is3dActive && activeAsset3d ? (
            <>
              <a
                href={activeAsset3d.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={activeAsset3d.correspondenceNote}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#4ADE80]/30 bg-[#0B0D10]/80 px-2.5 py-1 text-[11px] font-medium text-[#86EFAC] transition-colors hover:border-[#4ADE80]/55 hover:bg-[#12161C]"
              >
                <Box className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  {correspondenceLabel} · {activeAsset3d.author} ·{' '}
                  {activeAsset3d.licenseId.replace(/-/g, ' ')}
                </span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-80" aria-hidden="true" />
              </a>

              {photoUrl ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 rounded-full px-2.5 text-[11px]"
                  onClick={() => setViewMode('photo')}
                >
                  <Camera className="h-3 w-3" aria-hidden="true" />
                  Ver foto
                </Button>
              ) : null}

              {isDemoMode && onExitDemo3d ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 rounded-full px-2.5 text-[11px]"
                  onClick={onExitDemo3d}
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  Encerrar prévia
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <Badge variant="outline" className="bg-[#0B0D10]/75">
                <Camera className="h-3 w-3" aria-hidden="true" />
                <span>Gate G8 · Modo fotográfico</span>
              </Badge>

              {activeAsset3d && webglUnavailableReason === null ? (
                <Button
                  variant="primary"
                  size="sm"
                  className="h-7 rounded-full px-3 text-[11px]"
                  onClick={() => {
                    setLoadError(null);
                    setViewMode('3d');
                  }}
                >
                  <Box className="h-3 w-3" aria-hidden="true" />
                  Abrir palco 3D
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Center Stage Content (only shown when NOT in active 3D and NOT showing full-bleed car photo) */}
      {!is3dActive ? (
        <div className="relative z-10 my-auto flex flex-1 flex-col items-center justify-center px-4 py-4 sm:px-6 text-center">
          {!photoUrl ? (
            <>
              {/* Subtle architectural studio horizon light ring (no fake car silhouette) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-8 bottom-3 h-16 rounded-[100%] bg-[radial-gradient(ellipse_at_center,rgba(209,25,62,0.18)_0%,rgba(255,255,255,0.04)_44%,transparent_72%)]"
              />

              <div className="relative max-w-lg space-y-3.5 rounded-[16px] border border-white/[0.1] bg-[#0B0D10]/82 px-5 py-5">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#D45368]/35 bg-[#1B1418] text-[#DC7387]">
                  <Box className="h-5 w-5" aria-hidden="true" />
                </div>

                <div className="space-y-1.5">
                  <h3 className="font-[family-name:var(--font-display)] text-base font-semibold text-[#F2F1F0]">
                    {vehicleTitle
                      ? 'Veículo sem ativo 3D homologado no Gate G8'
                      : 'Palco Ruby Studio carregado sob demanda'}
                  </h3>
                  <p className="text-xs text-[#A5A9B1] leading-relaxed">
                    {vehicleTitle
                      ? 'Este modelo ainda não possui GLB auditado com correspondência verificada. O RPM nunca substitui seu carro por um modelo 3D genérico — todo o acompanhamento FIPE, manutenção e despesas opera normalmente.'
                      : 'WebGL / Three.js fica isolado exclusivamente em Minha Garagem e só baixa o modelo GLB quando você optar por inspecionar o palco 3D ou vincular um veículo elegível.'}
                  </p>
                </div>

                {loadError || webglUnavailableReason ? (
                  <div
                    role="status"
                    className="rounded-[10px] border border-[#F59E0B]/35 bg-[#1B1710] px-3 py-2 text-[11px] text-[#F7CA7A]"
                  >
                    {loadError ?? webglUnavailableReason}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {onRequestAddVehicle ? (
                    <Button variant="primary" size="sm" onClick={onRequestAddVehicle}>
                      {addVehicleLabel}
                    </Button>
                  ) : null}

                  {onRequestDemo3d ? (
                    <Button variant="secondary" size="sm" onClick={onRequestDemo3d}>
                      <Sparkles className="h-3.5 w-3.5 text-[#DC7387]" aria-hidden="true" />
                      Inspecionar palco 3D (Fiat Uno 2001 · CC BY 4.0)
                    </Button>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1 text-[11px] text-[#969AA3]">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
                    Sem placa, Renavam ou CPF
                  </span>
                  {onRequestDemo3d ? (
                    <span className="font-mono text-[10px]">
                      Download sob demanda · {availableDemoAssets.length} modelos homologados (1,5–9,1 MB GLB) + HDRI CC0
                    </span>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            /* Photo fallback error/capability chip if 3D failed or WebGL unavailable */
            (loadError || webglUnavailableReason) ? (
              <div
                role="status"
                className="mt-auto mb-2 max-w-md rounded-[11px] border border-[#F59E0B]/35 bg-[#0B0D10]/88 px-3.5 py-2 text-[11px] text-[#F7CA7A]"
              >
                {loadError ?? webglUnavailableReason}
              </div>
            ) : null
          )}
        </div>
      ) : (
        <div className="flex-1" />
      )}

      {/* Bottom Studio Controls Bar: Telemetry + Selective Liquid Glass Camera Toolbar */}
      <div className="relative z-10 flex flex-col gap-2.5 p-4 pt-0 sm:p-6 sm:pt-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          {/* Measured Real Telemetry Chip (NEVER fabricated FPS) or Photo Credit */}
          <div className="min-w-0">
            {is3dActive && activeAsset3d ? (
              <div
                aria-label="Telemetria medida do motor Ruby Studio"
                className="inline-flex flex-wrap items-center gap-2 rounded-[10px] border border-white/[0.09] bg-[#0B0D10]/78 px-2.5 py-1 font-mono text-[10px] text-[#A5A9B1] tabular-nums"
              >
                {telemetry?.fps !== null && telemetry?.fps !== undefined ? (
                  <span className="text-[#4ADE80]">{telemetry.fps} FPS</span>
                ) : (
                  <span className="text-[#A5A9B1]">Sob demanda</span>
                )}
                <span aria-hidden="true" className="text-white/20">
                  ·
                </span>
                <span>
                  {formatTrianglesShort(
                    telemetry && telemetry.triangles > 0
                      ? telemetry.triangles
                      : activeAsset3d.triangleCount,
                  )}
                </span>
                <span aria-hidden="true" className="text-white/20">
                  ·
                </span>
                <span>{formatAssetSizeMb(activeAsset3d.fileSizeBytes)}</span>
                {telemetry?.loadTimeMs ? (
                  <>
                    <span aria-hidden="true" className="text-white/20">
                      ·
                    </span>
                    <span>{(telemetry.loadTimeMs / 1000).toFixed(1).replace('.', ',')}s</span>
                  </>
                ) : null}
              </div>
            ) : photoUrl && photoAttribution ? (
              <p className="max-w-xs truncate rounded-[8px] bg-[#0B0D10]/75 px-2.5 py-1 text-[10px] text-[#A5A9B1]">
                Foto: {photoAttribution}
              </p>
            ) : null}
          </div>

          {/* Selective Liquid Glass Floating Camera Toolbar */}
          <div className="mx-auto sm:mx-0 flex flex-col items-center sm:items-end gap-1.5">
            <div
              role="group"
              aria-label="Enquadramentos do palco Ruby Studio"
              className="rpm-glass inline-flex flex-wrap items-center justify-center gap-1 rounded-[14px] border p-1.5"
            >
              {GARAGE_CAMERA_PRESETS.map((preset) => {
                const active = selectedPreset === preset;
                const cfg = CAMERA_PRESET_CONFIGS[preset];
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active && is3dActive}
                    disabled={!is3dActive}
                    title={`${cfg.label} (${cfg.shortcut}) — ${cfg.description}`}
                    onClick={() => selectPreset(preset)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-[9px] px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-[background-color,color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] cursor-pointer',
                      active && is3dActive
                        ? 'bg-[#8C1025] text-[#F2F1F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                        : 'text-[#A5A9B1] hover:bg-white/[0.08] hover:text-[#F2F1F0]',
                      'disabled:opacity-45 disabled:cursor-not-allowed',
                    )}
                  >
                    <span>{preset}</span>
                    <kbd className="hidden md:inline-flex font-mono text-[9.5px] opacity-70">
                      {cfg.shortcut}
                    </kbd>
                  </button>
                );
              })}

              <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-white/[0.12]" />

              <button
                type="button"
                disabled={!is3dActive}
                onClick={() => selectPreset('Perspectiva')}
                aria-label="Redefinir enquadramento da câmera (tecla R)"
                title="Redefinir câmera (R)"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-[#A5A9B1] transition-colors hover:bg-white/[0.08] hover:text-[#F2F1F0] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                disabled={!is3dActive}
                onClick={() => void handleToggleFullscreen()}
                aria-label={
                  isFullscreen ? 'Sair da tela cheia do palco' : 'Expandir palco em tela cheia'
                }
                title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-[#A5A9B1] transition-colors hover:bg-white/[0.08] hover:text-[#F2F1F0] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            <p className="text-[10.5px] text-[#969AA3] text-center sm:text-right">
              {is3dActive
                ? 'Arraste para orbitar · Scroll para zoom · Teclas 1–4, ←/→ e R'
                : 'Controles orbitais ativados apenas quando um ativo 3D homologado (Gate G8) está em cena.'}
            </p>
          </div>
        </div>
      </div>
      </section>

      {/* Docked Multi-Model Gate G8 Showroom Selector (outside 3D canvas so vehicles remain 100% unobstructed) */}
      {isDemoMode && is3dActive && availableDemoAssets.length > 1 && onSelectDemoAsset ? (
        <div
          role="group"
          aria-label="Selecionar modelo 3D homologado Gate G8"
          className="flex flex-wrap items-center gap-2 rounded-[14px] border border-white/[0.08] bg-[#12161C] px-3.5 py-2.5"
        >
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#DC7387]">
            Showroom Gate G8 ({availableDemoAssets.length})
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {availableDemoAssets.map((item) => {
              const selected = activeAsset3d?.assetId === item.assetId;
              const shortLabel = getDemoModelShortLabel(item);
              const sizeLabel = formatAssetSizeMb(item.fileSizeBytes);
              return (
                <button
                  key={item.assetId}
                  type="button"
                  aria-pressed={selected}
                  title={`${item.title} · ${item.author} (${item.licenseId.replace(/-/g, ' ')})`}
                  onClick={() => onSelectDemoAsset(item.assetId)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-[9px] border px-2.5 py-1.5 text-xs font-medium cursor-pointer',
                    'transition-[background-color,border-color,color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97]',
                    selected
                      ? 'border-[#DC7387]/65 bg-[#8C1025] text-[#F2F1F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                      : 'border-white/[0.08] bg-[#171C24] text-[#C4C7CE] hover:border-white/[0.22] hover:bg-[#1E2430] hover:text-[#F2F1F0]',
                  )}
                >
                  <span>{shortLabel}</span>
                  <span
                    className={cn(
                      'rounded-[5px] px-1.5 py-0.5 font-mono text-[10px] tabular-nums',
                      selected
                        ? 'bg-black/25 text-[#F5D3DA]'
                        : 'bg-white/[0.05] text-[#969AA3]',
                    )}
                  >
                    {sizeLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
