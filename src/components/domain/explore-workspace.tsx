'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Calculator, Database, Search } from 'lucide-react';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState, StatusPill } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
import { ProvenancePopover } from './provenance-popover';

const BODY_FILTERS = ['Todos', 'Hatch', 'Sedan', 'SUV', 'Picape', 'Coupé / Esportivo'] as const;
const FICHA_SECTIONS = [
  {
    title: 'Visão geral',
    detail: 'Identidade canônica (fabricante, modelo, geração, versão e ano-modelo) e referência FIPE.',
  },
  {
    title: 'Ficha técnica',
    detail: 'Motorização, potência (cv), torque (kgfm/Nm), câmbio, peso-potência e consumo Inmetro PBEV.',
  },
  {
    title: 'Equipamentos',
    detail: 'Distinção explícita entre de série, opcional, ausente, desconhecido, não aplicável e conflitante.',
  },
  {
    title: 'Custos e mercado',
    detail: 'Histórico mensal FIPE e atalho direto para simular financiamento, combustível e propriedade.',
  },
] as const;

export function ExploreWorkspace() {
  const [selectedBody, setSelectedBody] = useState<(typeof BODY_FILTERS)[number]>('Todos');
  const [searchTerm, setSearchTerm] = useState('');

  return (
    <div className="space-y-6">
      {/* Blueprint Filter & Search Bar */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A5A9B1]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Filtrar por fabricante, modelo, versão ou código FIPE..."
              aria-label="Pesquisar no catálogo de veículos"
              className="h-10 w-full rounded-[10px] border border-white/[0.1] bg-[#16191F] pl-10 pr-3 text-xs sm:text-[13px] text-[#F2F1F0] placeholder:text-[#8E939E] focus:border-[#DC7387]/70 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por carroceria">
            {BODY_FILTERS.map((body) => {
              const active = selectedBody === body;
              return (
                <button
                  key={body}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedBody(body)}
                  className={cn(
                    'rounded-[9px] border px-3 py-1.5 text-xs font-medium transition-colors duration-[170ms] cursor-pointer',
                    active
                      ? 'border-[#D45368]/55 bg-[#8C1025]/25 text-[#F5D3DA]'
                      : 'border-white/[0.08] bg-[#16191F] text-[#A5A9B1] hover:border-white/[0.18] hover:text-[#F2F1F0]',
                  )}
                >
                  {body}
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      {/* Honest Empty Catalog State — Zero Fabricated Vehicles */}
      <EmptyState
        eyebrow="Ingestão FIPE + Inmetro PBEV · Fase 3"
        title={
          searchTerm.trim()
            ? `Nenhum veículo indexado para "${searchTerm.trim()}"`
            : `Catálogo público aguardando ingestão (${selectedBody})`
        }
        description="Nenhum modelo, preço FIPE ou foto é inventado nesta fase. O catálogo público brasileiro (novos e usados, com busca tolerante a acentos, faixa FIPE e fotos licenciadas) será populado pela pipeline transacional da Fase 3."
        icon={<Database className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
        action={
          <Link href="/simuladores">
            <Button variant="primary" size="sm">
              <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
              Abrir simuladores ativos
            </Button>
          </Link>
        }
      />

      {/* Transparent Design System Contract Preview (No fake vehicles) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <SectionEyebrow>Arquitetura da ficha por versão</SectionEyebrow>
              <h2 className="mt-1 font-[family-name:var(--font-display)] text-base font-semibold text-[#F2F1F0]">
                Organização validada para a Fase 3
              </h2>
            </div>
            <ProvenancePopover
              status="unknown"
              fallbackNote="Cada atributo técnico, item de equipamento e cotação FIPE exibirá sua fonte primária, licença, data de coleta e metodologia."
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {FICHA_SECTIONS.map((section) => (
              <div
                key={section.title}
                className="rounded-[12px] border border-white/[0.08] bg-[#15181E] p-3.5 space-y-1"
              >
                <h3 className="text-xs font-semibold text-[#F2F1F0]">{section.title}</h3>
                <p className="text-[11px] text-[#A5A9B1] leading-relaxed">{section.detail}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-5 space-y-4">
          <div>
            <SectionEyebrow>Taxonomia de estados de dados</SectionEyebrow>
            <h2 className="mt-1 font-[family-name:var(--font-display)] text-base font-semibold text-[#F2F1F0]">
              Desconhecido nunca equivale a ausente
            </h2>
            <p className="mt-1 text-xs text-[#A5A9B1] leading-relaxed">
              Todos os estados combinam ícone e rótulo textual para não depender apenas de cor.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <StatusPill status="standard" />
            <StatusPill status="optional" />
            <StatusPill status="absent" />
            <StatusPill status="unknown" />
            <StatusPill status="not_applicable" />
            <StatusPill status="conflict" />
          </div>

          <div className="rounded-[11px] border border-white/[0.07] bg-[#0E1014] p-3 text-[11px] text-[#A5A9B1] leading-relaxed">
            <Badge variant="outline" className="mb-2 text-[10px]">
              Sem ilustrações enganosas
            </Badge>
            <p>
              Veículos sem fotografia licenciada exibem estado explícito de foto indisponível em vez
              de silhuetas genéricas rotuladas como o automóvel real.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
