import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  Calculator,
  CarFront,
  Heart,
  LineChart,
  Scale,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageReveal } from '@/components/ui/motion-provider';
import { EmptyState } from '@/components/ui/states';

export const metadata: Metadata = {
  title: 'Início',
};

export default function HomePage() {
  return (
    <PageReveal className="space-y-5">
      <PageHeader
        title="Seu universo automotivo"
        description="Explore, compare e simule custos de versões reais no mercado brasileiro com dados rastreáveis e zero viés comercial."
        statusLabel="Fase 2 · Simuladores ativos"
        statusVariant="ruby"
      />

      {/* Blueprint Top Row: 1.65fr Garage Spotlight + 1fr Quick Comparator */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.65fr_1fr]">
        {/* Garage Hero Spotlight — Honest Visitor State */}
        <section
          aria-label="Destaque da garagem"
          className="rpm-studio-hero relative flex min-h-[280px] flex-col justify-between overflow-hidden rounded-[17px] border border-white/[0.09] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <SectionEyebrow>Minha garagem · Modo visitante</SectionEyebrow>
              <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-[26px] font-semibold tracking-[-0.03em] text-[#F2F1F0] leading-tight">
                Espaço pessoal para a história do seu carro.
              </h2>
              <p className="max-w-lg text-xs sm:text-[13px] text-[#A5A9B1] leading-relaxed">
                Nenhum veículo vinculado nesta sessão. A conta opcional, o histórico privado de
                manutenção e o palco 3D Ruby Studio (somente com modelos homologados) chegam na
                Fase 5.
              </p>
            </div>
            <Badge variant="outline">GARAGEM</Badge>
          </div>

          {/* Discreet studio telemetry ribbon without invented data */}
          <div className="my-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-[12px] border border-white/[0.08] bg-[#0B0C10]/70 px-3.5 py-2.5">
              <div className="text-[10px] uppercase tracking-[0.12em] text-[#969AA3]">
                Identidade
              </div>
              <div className="mt-0.5 text-xs font-medium text-[#F2F1F0]">
                Versão canônica real
              </div>
            </div>
            <div className="rounded-[12px] border border-white/[0.08] bg-[#0B0C10]/70 px-3.5 py-2.5">
              <div className="text-[10px] uppercase tracking-[0.12em] text-[#969AA3]">
                Visualização
              </div>
              <div className="mt-0.5 text-xs font-medium text-[#F2F1F0]">
                3D sob demanda ou foto
              </div>
            </div>
            <div className="rounded-[12px] border border-white/[0.08] bg-[#0B0C10]/70 px-3.5 py-2.5">
              <div className="text-[10px] uppercase tracking-[0.12em] text-[#969AA3]">
                Privacidade
              </div>
              <div className="mt-0.5 text-xs font-medium text-[#F2F1F0]">
                Sem placa, Renavam ou CPF
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <Link href="/garagem">
                <Button variant="primary" size="md">
                  <CarFront className="h-4 w-4" aria-hidden="true" />
                  Abrir garagem
                </Button>
              </Link>
              <Link href="/simuladores">
                <Button variant="ghost" size="md">
                  <Calculator className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />
                  Abrir simuladores
                </Button>
              </Link>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#A5A9B1]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
              Consulta pública sem login
            </span>
          </div>
        </section>

        {/* Quick Comparator Card */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <SectionEyebrow>Comparador rápido</SectionEyebrow>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-[-0.02em] text-[#F2F1F0]">
              Lado a lado, sem ruído.
            </h2>
            <p className="text-xs text-[#A5A9B1] leading-relaxed">
              Compare entre 2 e 4 versões equivalentes em unidades normalizadas, com filtro de
              somente diferenças e lacunas visíveis.
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between rounded-[10px] border border-white/[0.08] bg-[#16191F] px-3.5 py-3 text-xs text-[#A5A9B1]">
              <span>Veículo 1 · Aguardando catálogo (Fase 3)</span>
              <Scale className="h-3.5 w-3.5 text-[#7F848F]" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between rounded-[10px] border border-white/[0.08] bg-[#16191F] px-3.5 py-3 text-xs text-[#A5A9B1]">
              <span>Veículo 2 · Aguardando catálogo (Fase 3)</span>
              <Scale className="h-3.5 w-3.5 text-[#7F848F]" aria-hidden="true" />
            </div>
          </div>

          <div className="space-y-2.5">
            <Link href="/comparar" className="block">
              <Button variant="primary" size="md" className="w-full">
                Abrir comparador
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Link>
            <p className="text-[11px] text-[#969AA3]">
              FIPE · desempenho · consumo · equipamentos · custos
            </p>
          </div>
        </Card>
      </div>

      {/* Blueprint Bottom Row: 1.65fr Market Radar + 1fr Favorites Radar */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.65fr_1fr]">
        {/* Market Radar — Honest Empty State (NO Fake SVG Curve) */}
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold text-[#F2F1F0]">
                Radar de mercado
              </h2>
              <p className="text-xs text-[#A5A9B1]">
                Histórico mensal FIPE e variações reais com mês de referência explícito.
              </p>
            </div>
            <Link href="/mercado">
              <Button variant="ghost" size="sm">
                Ver mercado
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </Link>
          </div>

          <EmptyState
            compact
            eyebrow="Aguardando ingestão FIPE · Fase 3"
            title="Nenhuma série FIPE carregada ainda"
            description="Não exibimos curvas ilustrativas nem cotações estimadas como se fossem dados de mercado. Assim que a pipeline FIPE for ingerida na Fase 3, o radar acompanhará suas versões selecionadas."
            icon={<LineChart className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
          />
        </Card>

        {/* Favorites Radar — Honest Visitor Empty State */}
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold text-[#F2F1F0]">
                Seu radar
              </h2>
              <p className="text-xs text-[#A5A9B1]">Veículos favoritados e atividade recente</p>
            </div>
            <Badge variant="outline">Visitante</Badge>
          </div>

          <EmptyState
            compact
            title="Nenhum veículo acompanhado"
            description="Favoritos sincronizados por conta chegam na Fase 5. Enquanto isso, explore a estrutura do catálogo ou rode simulações reais agora."
            icon={<Heart className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
            action={
              <Link href="/explorar">
                <Button variant="secondary" size="sm">
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  Explorar catálogo
                </Button>
              </Link>
            }
          />
        </Card>
      </div>

      {/* Discreet Platform Transparency Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-4 text-[11px] text-[#969AA3]">
        <span>
          <strong className="font-medium text-[#DC7387]">RPM · Inteligência sobre rodas.</strong>{' '}
          Plataforma pessoal, não comercial, sem anúncios ou ofertas de venda.
        </span>
        <span>Fase 2 ativa: Design System + 7 motores determinísticos de cálculo.</span>
      </footer>
    </PageReveal>
  );
}
