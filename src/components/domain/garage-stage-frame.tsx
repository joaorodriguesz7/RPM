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
import { StudioTurntableRing } from './automotive-stage';

export type { GarageCameraPreset };

const LazyRubyStudioCanvas = dynamic(() => import('@/engine3d/ruby-studio-canvas'), {
  ssr: false,
  loading: () => (
    <div
      role="status"
      aria-live="polite"
      className="flex h-full w-full items-center justify-center bg-rpm-bg px-6 text-center"
    >
      <div className="w-full max-w-xs space-y-3 rounded-[14px] border border-white/[0.1] bg-rpm-surface/95 p-4">
        <div className="flex items-center justify-between text-[11px] font-medium text-rpm-text">
          <span>Inicializando motor Ruby Studio WebGL…</span>
          <span className="font-mono text-rpm-ruby-text">3D</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div className="rpm-skeleton h-full w-2/3 rounded-full bg-gradient-to-r from-rpm-ruby to-rpm-ruby-light" />
        </div>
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
      ? `${activeAsset3d.author} (${activeAsset3d.licenseId.replace(/-/g, ' ')}) · ${activeAsset3d.hdriAttribution}`
      : isDemoMode
        ? 'Showroom licenciado CC BY 4.0 em iluminação de estúdio'
        : (versionSubtitle ??
          'Vincule seu veículo real ou inspecione o estúdio 3D sob demanda.');

  const correspondenceLabel =
    activeAsset3d?.correspondence === 'exact_version'
      ? 'Versão exata'
      : 'Representativo de geração';

  return (
    <div className={cn('space-y-4', className)}>
      <section
        ref={stageContainerRef}
        tabIndex={is3dActive ? 0 : undefined}
        onKeyDown={handleStageKeyDown}
        aria-label="Palco da garagem Ruby Studio"
        className={cn(
          'rpm-detail-stage relative flex flex-col justify-between overflow-hidden rounded-[18px] border border-white/[0.09] focus-visible:outline-2 focus-visible:outline-rpm-ruby-text',
          isFullscreen
            ? 'min-h-dvh rounded-none border-0'
            : is3dActive
              ? 'min-h-[540px] sm:min-h-[520px]'
              : 'min-h-[430px] sm:min-h-[476px]',
        )}
      >
        {!isFullscreen ? <div aria-hidden="true" className="rpm-hero-rim z-10" /> : null}
        {/* STATE 1: Active Homologated 3D WebGL Canvas (strictly lazy-loaded) */}
        {is3dActive && activeAsset3d ? (
          <div className="absolute inset-0 z-0">
            <RubyStudioErrorBoundary
              resetKey={activeAsset3d.assetId}
              onError={(err) => setLoadError(err.message || 'Falha no contexto WebGL.')}
              fallback={
                <div className="flex h-full w-full items-center justify-center bg-rpm-bg p-6 text-center">
                  <div className="max-w-sm space-y-2 rounded-[14px] border border-rpm-warning/35 bg-rpm-surface p-4">
                    <AlertTriangle
                      className="mx-auto h-5 w-5 text-rpm-warning"
                      aria-hidden="true"
                    />
                    <p className="text-sm font-semibold text-rpm-text">
                      Fallback fotográfico ativado
                    </p>
                    <p className="text-xs text-rpm-secondary">
                      O renderizador WebGL encontrou um erro neste dispositivo. Todos os registros
                      da sua garagem permanecem operacionais.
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
              className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-rpm-bg/85 via-rpm-bg/35 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-rpm-bg/85 via-rpm-bg/30 to-transparent"
            />
          </div>
        ) : null}

        {/* STATE 2: Photographic Ruby Studio Fallback (real verified catalog photo, zero generic 3D) */}
        {!is3dActive && photoUrl ? (
          <div className="absolute inset-0 z-0 overflow-hidden bg-rpm-bg">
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
              className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-rpm-bg/90 via-rpm-bg/45 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-rpm-bg/92 via-rpm-bg/55 to-transparent"
            />
          </div>
        ) : null}

        {/* Top Studio Metadata Bar */}
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-3 p-4 sm:p-6">
          <div className="min-w-0 space-y-1">
            <SectionEyebrow className="text-rpm-ruby-text">
              {isDemoMode
                ? 'Demonstração Gate G8 · Ruby Studio 3D'
                : is3dActive
                  ? 'Ruby Studio · Palco 3D homologado'
                  : 'Ruby Studio · Palco pessoal'}
            </SectionEyebrow>
            <h2 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-semibold tracking-[-0.025em] text-rpm-text">
              {effectiveTitle}
            </h2>
            <p className="max-w-xl text-xs text-rpm-label leading-relaxed">{effectiveSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {is3dActive && activeAsset3d ? (
              <>
                <a
                  href={activeAsset3d.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={activeAsset3d.correspondenceNote}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-rpm-verified/35 bg-rpm-bg/82 px-3 py-1 text-[11px] font-medium text-rpm-verified-text transition-colors hover:border-rpm-verified/60 hover:bg-rpm-surface"
                >
                  <Box className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {correspondenceLabel} · {activeAsset3d.author} ·{' '}
                    {activeAsset3d.licenseId.replace(/-/g, ' ')}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-80" aria-hidden="true" />
                </a>

                {photoUrl ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="rounded-full"
                    onClick={() => setViewMode('photo')}
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    Ver foto
                  </Button>
                ) : null}

                {isDemoMode && onExitDemo3d ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="rounded-full"
                    onClick={onExitDemo3d}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Encerrar prévia
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                <Badge variant="outline" className="bg-rpm-bg/75">
                  <Camera className="h-3 w-3" aria-hidden="true" />
                  <span>Gate G8 · Modo fotográfico</span>
                </Badge>

                {activeAsset3d && webglUnavailableReason === null ? (
                  <Button
                    variant="primary"
                    size="sm"
                    className="rounded-full"
                    onClick={() => {
                      setLoadError(null);
                      setViewMode('3d');
                    }}
                  >
                    <Box className="h-3.5 w-3.5" aria-hidden="true" />
                    Abrir palco 3D
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </div>

        {/* Center Stage Composition (cinematic silent studio stage with architectural turntable & automotive silhouette) */}
        {!is3dActive ? (
          <div className="relative z-10 my-auto flex flex-1 flex-col items-center justify-center px-5 py-8 sm:px-8 text-center">
            {!photoUrl ? (
              <>
                {/* Architectural studio turntable ring & grounded contact shadow */}
                <div
                  aria-hidden="true"
                  className="rpm-contact-shadow pointer-events-none absolute inset-x-[16%] bottom-10 mx-auto h-10 max-w-lg rounded-full opacity-75"
                />
                <StudioTurntableRing className="pointer-events-none absolute inset-x-[6%] bottom-3 mx-auto max-w-2xl opacity-85" />

                <div className="relative z-10 max-w-xl space-y-4">
                  {/* Minimalist editorial automotive silhouette hovering over turntable */}
                  <div className="mx-auto flex flex-col items-center">
                    <svg
                      viewBox="0 0 220 56"
                      fill="none"
                      aria-hidden="true"
                      focusable="false"
                      className="h-12 w-48 text-rpm-ruby-soft/65 drop-shadow-[0_10px_24px_rgba(140,16,37,0.35)]"
                    >
                      <path
                        d="M18 40H42C45 32 54 24 69 20L96 13C111 9.5 133 9.5 150 13.5L176 22C188 26 198 32 203 40H186"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                      <path
                        d="M72 20.5C88 18 124 17.5 152 21"
                        stroke="currentColor"
                        strokeWidth="1"
                        strokeLinecap="round"
                        opacity="0.45"
                      />
                      <circle cx="60" cy="41" r="9" stroke="currentColor" strokeWidth="1.5" />
                      <circle cx="60" cy="41" r="3.5" stroke="currentColor" strokeWidth="1" opacity="0.55" />
                      <circle cx="164" cy="41" r="9" stroke="currentColor" strokeWidth="1.5" />
                      <circle cx="164" cy="41" r="3.5" stroke="currentColor" strokeWidth="1" opacity="0.55" />
                      <path
                        d="M72 41H152"
                        stroke="currentColor"
                        strokeWidth="1.25"
                        strokeLinecap="round"
                        opacity="0.55"
                      />
                    </svg>
                  </div>

                  <div className="space-y-2">
                    <h3 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-medium tracking-[-0.03em] text-rpm-text">
                      {vehicleTitle
                        ? 'Modo fotográfico ativo no palco'
                        : 'Estúdio automotivo Ruby carregado sob demanda'}
                    </h3>
                    <p className="mx-auto max-w-md text-xs text-rpm-secondary leading-relaxed">
                      {vehicleTitle
                        ? 'Este modelo ainda não possui versão 3D licenciada. O RPM nunca substitui seu carro por uma silhueta genérica — FIPE, revisões e custos seguem ativos normalmente.'
                        : 'Inspecione automóveis licenciados em iluminação de estúdio — nenhum arquivo 3D é baixado antes do seu clique.'}
                    </p>
                  </div>

                  {loadError || webglUnavailableReason ? (
                    <div
                      role="status"
                      className="mx-auto max-w-md rounded-[10px] border border-rpm-warning/35 bg-rpm-warning-surface px-3.5 py-2 text-[11px] text-rpm-warning-text"
                    >
                      {loadError ?? webglUnavailableReason}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {onRequestDemo3d ? (
                      <Button variant="primary" size="md" onClick={onRequestDemo3d}>
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        Inspecionar palco 3D (Fiat Uno 2001 · CC BY 4.0)
                      </Button>
                    ) : null}

                    {onRequestAddVehicle ? (
                      <Button
                        variant={onRequestDemo3d ? 'secondary' : 'primary'}
                        size="md"
                        onClick={onRequestAddVehicle}
                      >
                        {addVehicleLabel}
                      </Button>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-1 text-[11px] text-rpm-muted">
                    <span className="inline-flex items-center gap-1.5 text-rpm-verified-text">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Sem placa, Renavam ou CPF</span>
                    </span>
                    {onRequestDemo3d ? (
                      <span className="font-mono text-[11px] text-rpm-secondary tabular-nums">
                        {availableDemoAssets.length} modelos no showroom · 1,5–9,1 MB sob demanda
                      </span>
                    ) : null}
                  </div>
                </div>
              </>
            ) : loadError || webglUnavailableReason ? (
              <div
                role="status"
                className="mt-auto mb-2 max-w-md rounded-[11px] border border-rpm-warning/35 bg-rpm-bg/90 px-3.5 py-2.5 text-[11px] text-rpm-warning-text"
              >
                {loadError ?? webglUnavailableReason}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* Bottom Studio Controls Bar: Real Measured Telemetry + Selective Liquid Glass Camera Toolbar */}
        <div className="relative z-10 flex flex-col gap-2.5 p-4 pt-0 sm:p-6 sm:pt-0">
          <div className="flex flex-wrap items-end justify-between gap-3">
            {/* Measured Real Telemetry Chip (NEVER fabricated FPS) or Photo Credit */}
            <div className="min-w-0">
              {is3dActive && activeAsset3d ? (
                <div
                  aria-label="Telemetria medida do motor Ruby Studio"
                  className="inline-flex flex-wrap items-center gap-2 rounded-[10px] border border-white/[0.09] bg-rpm-bg/80 px-3 py-1.5 font-mono text-[11px] text-rpm-secondary tabular-nums"
                >
                  {telemetry?.fps !== null && telemetry?.fps !== undefined ? (
                    <span className="text-rpm-verified">{telemetry.fps} FPS</span>
                  ) : (
                    <span className="text-rpm-secondary">Sob demanda</span>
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
                <p className="max-w-xs truncate rounded-[8px] bg-rpm-bg/80 px-2.5 py-1 text-[11px] text-rpm-secondary">
                  Foto: {photoAttribution}
                </p>
              ) : null}
            </div>

            {/* Selective Liquid Glass Floating Camera Toolbar (44px touch targets on mobile) */}
            <div className="mx-auto sm:mx-0 flex flex-col items-center sm:items-end gap-1.5">
              <div
                role="group"
                aria-label="Enquadramentos do palco Ruby Studio"
                className="rpm-glass inline-flex flex-wrap items-center justify-center gap-1 rounded-[14px] border border-white/[0.12] p-1.5"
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
                        'inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-[background-color,color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] cursor-pointer',
                        active && is3dActive
                          ? 'rpm-btn-ruby text-rpm-text'
                          : 'text-rpm-secondary hover:bg-white/[0.08] hover:text-rpm-text',
                        'disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100',
                      )}
                    >
                      <span>{preset}</span>
                      <kbd className="hidden md:inline-flex font-mono text-[11px] opacity-70">
                        {cfg.shortcut}
                      </kbd>
                    </button>
                  );
                })}

                <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-white/[0.12]" />

                <button
                  type="button"
                  disabled={!is3dActive}
                  onClick={() => selectPreset('Perspectiva')}
                  aria-label="Redefinir enquadramento da câmera (tecla R)"
                  title="Redefinir câmera (R)"
                  className="inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-[10px] text-rpm-secondary transition-colors hover:bg-white/[0.08] hover:text-rpm-text disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  disabled={!is3dActive}
                  onClick={() => void handleToggleFullscreen()}
                  aria-label={
                    isFullscreen ? 'Sair da tela cheia do palco' : 'Expandir palco em tela cheia'
                  }
                  title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
                  className="inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-[10px] text-rpm-secondary transition-colors hover:bg-white/[0.08] hover:text-rpm-text disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <p className="text-[11px] text-rpm-muted text-center sm:text-right">
                {is3dActive
                  ? 'Arraste para orbitar · Scroll para zoom · Teclas 1–4, ←/→ e R'
                  : 'Controles orbitais ativados apenas quando um ativo 3D homologado (Gate G8) está em cena.'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Docked Multi-Model Gate G8 Showroom Selector BELOW the canvas (never overlaps vehicle) */}
      {isDemoMode && is3dActive && availableDemoAssets.length > 1 && onSelectDemoAsset ? (
        <div
          role="group"
          aria-label="Selecionar modelo 3D homologado Gate G8"
          className="space-y-3 pt-1"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <SectionEyebrow className="text-rpm-ruby-text">
              Showroom Gate G8 ({availableDemoAssets.length})
            </SectionEyebrow>
            <span className="text-[11px] text-rpm-muted">
              Modelos licenciados CC BY 4.0 · seleção abaixo do palco
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {availableDemoAssets.map((item) => {
              const selected = activeAsset3d?.assetId === item.assetId;
              const shortLabel = getDemoModelShortLabel(item);
              const sizeLabel = formatAssetSizeMb(item.fileSizeBytes);
              const itemCorrespondence =
                item.correspondence === 'exact_version'
                  ? 'Versão exata'
                  : 'Representativo de geração';

              return (
                <button
                  key={item.assetId}
                  type="button"
                  aria-pressed={selected}
                  title={`${item.title} · ${item.author} (${item.licenseId.replace(/-/g, ' ')})`}
                  onClick={() => onSelectDemoAsset(item.assetId)}
                  className={cn(
                    'rpm-card-automotive relative flex min-h-[100px] flex-col justify-between gap-2.5 overflow-hidden rounded-[14px] border p-3.5 text-left cursor-pointer',
                    'active:scale-[0.985]',
                    selected
                      ? 'border-rpm-ruby-light/65 bg-rpm-ruby/18 text-rpm-text shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_28px_rgba(140,16,37,0.24)]'
                      : 'border-white/[0.07] bg-rpm-surface/85 text-rpm-label hover:border-white/[0.18] hover:bg-rpm-raised/90 hover:text-rpm-text',
                  )}
                >
                  {selected ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-4 top-0 h-[2px] rounded-b-full bg-rpm-ruby-light shadow-[0_0_12px_var(--rpm-ruby-light)]"
                    />
                  ) : null}
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-[family-name:var(--font-display)] text-[13px] font-medium leading-snug text-rpm-text">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'h-1.5 w-1.5 rounded-full shrink-0 transition-opacity duration-[170ms]',
                            selected
                              ? 'bg-rpm-ruby-light shadow-[0_0_8px_var(--rpm-ruby-light)] opacity-100'
                              : 'bg-white/25 opacity-60',
                          )}
                        />
                        <span>{shortLabel}</span>
                      </span>
                      <span
                        className={cn(
                          'shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] tabular-nums',
                          selected
                            ? 'bg-rpm-bg/50 text-rpm-ruby-soft'
                            : 'bg-white/[0.05] text-rpm-muted',
                        )}
                      >
                        {sizeLabel}
                      </span>
                    </div>
                    <div className="truncate pl-3.5 text-[11px] text-rpm-secondary">
                      {item.eligibleFamilyLabel}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.06] pt-2 text-[11px]">
                    <span className="truncate text-rpm-muted">
                      {item.author} · {item.licenseId.replace(/-/g, ' ')}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 font-medium',
                        selected ? 'text-rpm-ruby-soft' : 'text-rpm-verified-text',
                      )}
                    >
                      {itemCorrespondence}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
