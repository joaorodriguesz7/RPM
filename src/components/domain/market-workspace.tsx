'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Calculator, LineChart, Search } from 'lucide-react';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState, StaleState } from '@/components/ui/states';
import { MetricCard } from './metric-card';
import { PeriodSelector, type MarketPeriodKey } from './period-selector';
import { ProvenancePopover } from './provenance-popover';

const PERIOD_LABELS: Record<MarketPeriodKey, string> = {
  '6m': 'últimos 6 meses',
  '1a': 'últimos 12 meses',
  '3a': 'últimos 3 anos',
  '5a': 'últimos 5 anos',
  max: 'série máxima disponível',
};

export function MarketWorkspace() {
  const [period, setPeriod] = useState<MarketPeriodKey>('1a');

  return (
    <div className="space-y-5">
      {/* Selector & Period Bar */}
      <Card className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 items-center gap-3 rounded-[10px] border border-white/[0.08] bg-[#16191F] px-3.5 py-2.5 text-xs text-[#A5A9B1]">
          <Search className="h-4 w-4 shrink-0 text-[#DC7387]" aria-hidden="true" />
          <span className="truncate">
            Selecionar veículo, ano-modelo e código FIPE (ingestão na Fase 3)
          </span>
        </div>

        <PeriodSelector value={period} onChange={setPeriod} />
      </Card>

      {/* 3 Honest FIPE KPI MetricCards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <MetricCard
          label="Valor de referência FIPE"
          value={null}
          subtitle="Mês de referência indisponível até a ingestão da Fase 3"
          showProvenance
          status="unknown"
          provenanceNote="A Tabela FIPE é referência mensal de preço médio de mercado no Brasil — nunca oferta comercial ou avaliação individual."
        />
        <MetricCard
          label={`Variação (${PERIOD_LABELS[period]})`}
          value={null}
          subtitle="Requer série histórica da mesma identidade canônica e moeda BRL"
          showProvenance
          status="unknown"
        />
        <MetricCard
          label="Mínimo / máximo no período"
          value={null}
          subtitle="Lacunas mensais preservadas sem interpolação artificial"
          showProvenance
          status="unknown"
        />
      </div>

      {/* Solid Chart Area — Zero Fake SVG Curves */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <SectionEyebrow>Série temporal · FIPE</SectionEyebrow>
            <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-semibold text-[#F2F1F0]">
              Histórico FIPE ({PERIOD_LABELS[period]})
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant="outline">Sem séries fictícias</Badge>
            <ProvenancePopover
              status="unknown"
              fallbackNote="As séries históricas serão servidas a partir do pipeline homologado na Fase 3, mantendo mês de referência, fonte e lacunas explícitas."
            />
          </div>
        </div>

        <EmptyState
          eyebrow="Série histórica aguardando carga FIPE (Fase 3)"
          title="Nenhuma cotação FIPE carregada nesta fase"
          description="Para respeitar o compromisso de zero dados inventados, o gráfico não exibe curvas ilustrativas. Após a ingestão da Fase 3, cada ponto trará mês de referência, moeda BRL, variação exata e alternativa textual acessível."
          icon={<LineChart className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
          action={
            <Link href="/simuladores">
              <Button variant="secondary" size="sm">
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                Simular depreciação e custos
              </Button>
            </Link>
          }
        />
      </Card>

      {/* Honest Methodology & Freshness Notice */}
      <StaleState
        title="Política de integridade FIPE e rankings"
        description="Rankings de variação identificarão sempre o universo coberto e o período exato (nunca confundindo amostra parcial com o universo total do mercado). Projeções e cenários serão sempre separados dos dados históricos observados."
        lastUpdatedLabel="Ingestão programada · Fase 3"
      />
    </div>
  );
}
