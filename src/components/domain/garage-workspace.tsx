'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Calculator, CarFront, Fuel, Receipt, Wrench } from 'lucide-react';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { GarageStageFrame } from './garage-stage-frame';
import { MetricCard } from './metric-card';

type GarageTabKey = 'resumo' | 'manutencao' | 'abastecimentos' | 'despesas';

const GARAGE_TABS: readonly {
  key: GarageTabKey;
  label: string;
  emptyTitle: string;
  emptyDescription: string;
}[] = [
  {
    key: 'resumo',
    label: 'Resumo',
    emptyTitle: 'Nenhum veículo pessoal vinculado nesta sessão',
    emptyDescription:
      'Na Fase 5, após autenticação opcional, você poderá vincular sua versão real, acompanhar FIPE, quilometragem e histórico consolidado com isolamento estrito por conta.',
  },
  {
    key: 'manutencao',
    label: 'Manutenção',
    emptyTitle: 'Sem registros de manutenção ou revisões',
    emptyDescription:
      'Registros de serviços, trocas de óleo, peças e quilometragem serão persistidos de forma privada na Fase 5.',
  },
  {
    key: 'abastecimentos',
    label: 'Abastecimentos',
    emptyTitle: 'Sem abastecimentos registrados',
    emptyDescription:
      'Acompanhe litros/kWh, preço pago e consumo real separado por combustível quando o vínculo da garagem estiver ativo.',
  },
  {
    key: 'despesas',
    label: 'Despesas',
    emptyTitle: 'Sem despesas registradas',
    emptyDescription:
      'Seguro, IPVA, licenciamento, estacionamento e pedágios serão consolidados aqui sem misturar com valores presumidos.',
  },
];

export function GarageWorkspace() {
  const [activeTab, setActiveTab] = useState<GarageTabKey>('resumo');
  const [infoDialogOpen, setInfoDialogOpen] = useState(false);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <GarageStageFrame
            vehicleTitle={null}
            hasHomologatedGlb={false}
            onRequestAddVehicle={() => setInfoDialogOpen(true)}
          />
        </div>

        <div className="lg:col-span-4 flex flex-col gap-3">
          <MetricCard
            label="Valor FIPE do veículo"
            value={null}
            subtitle="Vinculado à versão real na Fase 5"
          />
          <MetricCard
            label="Quilometragem registrada"
            value={null}
            unit="km"
            subtitle="Sem registros pessoais nesta sessão"
          />
          <MetricCard
            label="Consumo médio real"
            value={null}
            subtitle="Calculado a partir dos seus abastecimentos"
          />

          <Card className="mt-auto space-y-3 bg-[#14171D]">
            <div className="flex items-center justify-between gap-2">
              <SectionEyebrow>Acesso privado</SectionEyebrow>
              <Badge variant="outline">Visitante</Badge>
            </div>
            <p className="text-xs text-[#A5A9B1] leading-relaxed">
              Sua garagem pessoal é isolada por conta e nunca exige placa, Renavam ou CPF.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                className="flex-1"
                onClick={() => setInfoDialogOpen(true)}
              >
                <CarFront className="h-3.5 w-3.5" aria-hidden="true" />
                Sobre a garagem (Fase 5)
              </Button>
              <Link href="/simuladores">
                <Button variant="ghost" size="sm">
                  <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                  Simular
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      </div>

      {/* Bottom History Tabs */}
      <Card className="space-y-4">
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as GarageTabKey)}>
          <TabsList aria-label="Registros da minha garagem">
            <TabsTrigger value="resumo">
              <CarFront className="h-3.5 w-3.5" aria-hidden="true" />
              Resumo
            </TabsTrigger>
            <TabsTrigger value="manutencao">
              <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
              Manutenção
            </TabsTrigger>
            <TabsTrigger value="abastecimentos">
              <Fuel className="h-3.5 w-3.5" aria-hidden="true" />
              Abastecimentos
            </TabsTrigger>
            <TabsTrigger value="despesas">
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              Despesas
            </TabsTrigger>
          </TabsList>

          {GARAGE_TABS.map((tab) => (
            <TabsContent key={tab.key} value={tab.key}>
              <EmptyState
                compact
                eyebrow="Fase 5 · Persistência por usuário"
                title={tab.emptyTitle}
                description={tab.emptyDescription}
              />
            </TabsContent>
          ))}
        </Tabs>
      </Card>

      <Dialog open={infoDialogOpen} onOpenChange={setInfoDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Minha garagem e Ruby Studio (Fase 5)</DialogTitle>
            <DialogDescription>
              Entenda como o vínculo privado do veículo e o palco 3D funcionam no RPM.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 space-y-3 text-xs text-[#A5A9B1] leading-relaxed">
            <p>
              Na Fase 5, a autenticação opcional liberará o cadastro do seu automóvel vinculado a
              uma versão canônica do catálogo, preservando isolamento completo por usuário.
            </p>
            <p>
              O palco 3D <strong className="text-[#F2F1F0]">Ruby Studio</strong> carregará apenas
              ativos GLB homologados com licença, autor e correspondência verificada (Gate G8).
              Quando não houver modelo 3D homologado, a experiência usa foto autorizada ou enviada
              por você sem perder nenhuma função de histórico ou custos.
            </p>
            <div className="flex justify-end pt-2">
              <Button variant="secondary" size="sm" onClick={() => setInfoDialogOpen(false)}>
                Fechar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
