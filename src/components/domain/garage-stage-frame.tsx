'use client';

import { useState } from 'react';
import { Box, Camera, Maximize2, ShieldCheck } from 'lucide-react';
import { Badge, SectionEyebrow } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';

const CAMERA_PRESETS = ['Perspectiva', 'Frontal', 'Lateral', 'Traseira'] as const;
export type GarageCameraPreset = (typeof CAMERA_PRESETS)[number];

export interface GarageStageFrameProps {
  vehicleTitle?: string | null;
  versionSubtitle?: string | null;
  hasHomologatedGlb?: boolean;
  onRequestAddVehicle?: () => void;
  className?: string;
}

/**
 * Studio stage frame for Minha Garagem (Ruby Studio).
 * Strictly honors docs/05-GARAGEM-3D.md:
 * - Zero WebGL loaded outside authenticated/homologated 3D availability.
 * - Zero fake car silhouettes or generic GLBs substituted for real vehicles.
 * - Selective Liquid Glass strictly limited to the floating camera toolbar.
 */
export function GarageStageFrame({
  vehicleTitle = null,
  versionSubtitle = null,
  hasHomologatedGlb = false,
  onRequestAddVehicle,
  className,
}: GarageStageFrameProps) {
  const [selectedPreset, setSelectedPreset] = useState<GarageCameraPreset>('Perspectiva');

  return (
    <section
      aria-label="Palco da garagem Ruby Studio"
      className={cn(
        'rpm-studio-stage relative flex min-h-[360px] sm:min-h-[430px] flex-col justify-between overflow-hidden rounded-[18px] border border-white/[0.1] p-4 sm:p-6',
        className,
      )}
    >
      {/* Top studio metadata bar */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <SectionEyebrow>Ruby Studio · Palco pessoal</SectionEyebrow>
          <h2 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-semibold tracking-[-0.025em] text-[#F2F1F0]">
            {vehicleTitle ?? 'Nenhum veículo vinculado'}
          </h2>
          <p className="text-xs text-[#A5A9B1]">
            {versionSubtitle ??
              'Modo visitante · Autenticação e vínculo privado de veículos entram na Fase 5.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={hasHomologatedGlb ? 'verified' : 'outline'}>
            {hasHomologatedGlb ? '3D homologado' : 'Gate G8 · Fallback fotográfico'}
          </Badge>
        </div>
      </div>

      {/* Center studio horizon + honest Gate G8 status */}
      <div className="relative z-10 my-6 flex flex-1 flex-col items-center justify-center text-center">
        {/* Subtle studio floor reflection ring (pure lighting atmosphere, zero fake car) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 bottom-2 h-16 rounded-[100%] bg-[radial-gradient(ellipse_at_center,rgba(212,83,104,0.16)_0%,rgba(255,255,255,0.04)_42%,transparent_72%)]"
        />

        <div className="relative max-w-md space-y-3 rounded-[14px] border border-white/[0.09] bg-[#0D0F13]/75 px-5 py-5">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#D45368]/30 bg-[#1B1418] text-[#DC7387]">
            {hasHomologatedGlb ? (
              <Box className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Camera className="h-5 w-5" aria-hidden="true" />
            )}
          </div>

          <h3 className="font-[family-name:var(--font-display)] text-sm font-semibold text-[#F2F1F0]">
            Experiência 3D carregada sob demanda e somente com asset licenciado
          </h3>

          <p className="text-xs text-[#A5A9B1] leading-relaxed">
            O palco WebGL/Three.js não é carregado no restante do RPM e nunca exibe modelos
            genéricos. Quando o veículo vinculado não possuir GLB homologado no Gate G8, a garagem
            opera integralmente com foto autorizada ou enviada pelo proprietário.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] text-[#A5A9B1]">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
              Sem placa, Renavam ou CPF
            </span>
          </div>

          {onRequestAddVehicle ? (
            <div className="pt-1">
              <Button variant="primary" size="sm" onClick={onRequestAddVehicle}>
                Entender vínculo na Fase 5
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Selective Liquid Glass Floating Camera Toolbar */}
      <div className="relative z-10 flex flex-col items-center gap-2">
        <div
          role="group"
          aria-label="Enquadramentos do palco Ruby Studio"
          className="rpm-glass inline-flex flex-wrap items-center justify-center gap-1 rounded-[14px] border p-1.5"
        >
          {CAMERA_PRESETS.map((preset) => {
            const active = selectedPreset === preset;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                disabled={!hasHomologatedGlb}
                onClick={() => setSelectedPreset(preset)}
                className={cn(
                  'rounded-[9px] px-3 py-1.5 text-xs font-medium transition-colors duration-[170ms] cursor-pointer',
                  active && hasHomologatedGlb
                    ? 'bg-[#8C1025] text-[#F2F1F0]'
                    : 'text-[#A5A9B1] hover:bg-white/[0.08] hover:text-[#F2F1F0]',
                  'disabled:opacity-45 disabled:cursor-not-allowed',
                )}
              >
                {preset}
              </button>
            );
          })}

          <button
            type="button"
            disabled={!hasHomologatedGlb}
            aria-label="Expandir palco em tela cheia"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-[#A5A9B1] hover:bg-white/[0.08] hover:text-[#F2F1F0] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[11px] text-[#969AA3] text-center">
          Controles de câmera orbital serão ativados na Fase 5 após aprovação do Gate G8.
        </p>
      </div>
    </section>
  );
}
