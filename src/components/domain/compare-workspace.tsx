'use client';

import { useState } from 'react';
import { Card, SectionEyebrow } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CompareHeader, type CompareSlot } from './compare-header';
import { DifferenceFilter } from './difference-filter';
import { SpecTable, type SpecColumn, type SpecRow } from './spec-table';

type CompareGroupKey = 'resumo' | 'desempenho' | 'consumo' | 'equipamentos' | 'custos';

const COMPARE_GROUPS: readonly { key: CompareGroupKey; label: string; rows: Array<{ id: string; label: string; note?: string }> }[] = [
  {
    key: 'resumo',
    label: 'Resumo',
    rows: [
      { id: 'fipe', label: 'Valor FIPE de referência', note: 'Mesmo mês de referência (BRL)' },
      { id: 'power', label: 'Potência máxima (cv)', note: 'Conversão explícita cv ≠ hp' },
      { id: 'torque', label: 'Torque máximo (kgfm / Nm)' },
      { id: 'weight-power', label: 'Relação peso-potência (kg/cv)', note: 'Derivado da mesma identidade' },
      { id: 'cost-cv', label: 'Custo por cv (R$/cv)', note: 'Exige FIPE e potência da mesma versão' },
    ],
  },
  {
    key: 'desempenho',
    label: 'Desempenho',
    rows: [
      { id: 'engine', label: 'Motorização e cilindrada' },
      { id: 'transmission', label: 'Câmbio e número de marchas' },
      { id: '0-100', label: 'Aceleração 0–100 km/h', note: 'Comparável apenas na mesma métrica' },
      { id: 'top-speed', label: 'Velocidade máxima (km/h)' },
      { id: 'retomadas', label: 'Retomadas documentadas' },
    ],
  },
  {
    key: 'consumo',
    label: 'Consumo',
    rows: [
      { id: 'gas-urban', label: 'Gasolina · urbano (km/l)', note: 'Ciclo Inmetro PBEV + ano da tabela' },
      { id: 'gas-hwy', label: 'Gasolina · rodoviário (km/l)' },
      { id: 'eth-urban', label: 'Etanol · urbano (km/l)' },
      { id: 'eth-hwy', label: 'Etanol · rodoviário (km/l)' },
      { id: 'ev', label: 'Energia elétrica (kWh/100km)', note: 'Nunca misturado com km/l' },
    ],
  },
  {
    key: 'equipamentos',
    label: 'Equipamentos',
    rows: [
      { id: 'esc', label: 'Controle de estabilidade (ESC)' },
      { id: 'airbags', label: 'Airbags (quantidade e cobertura)' },
      { id: 'multimedia', label: 'Central multimídia e espelhamento' },
      { id: 'rear-cam', label: 'Câmera de ré / sensores' },
      { id: 'safety-protocol', label: 'Avaliação Latin NCAP', note: 'Ano e protocolo sempre separados' },
    ],
  },
  {
    key: 'custos',
    label: 'Custos',
    rows: [
      { id: 'fipe-cost', label: 'Referência FIPE atual (BRL)' },
      { id: 'fipe-12m', label: 'Variação FIPE em 12 meses (%)' },
      { id: 'revisions', label: 'Plano de revisões documentado' },
      { id: 'fuel-cost', label: 'Custo estimado por km (simulador)' },
    ],
  },
];

const INITIAL_SLOTS: readonly CompareSlot[] = [{ slotIndex: 0 }, { slotIndex: 1 }];

export function CompareWorkspace() {
  const [activeGroup, setActiveGroup] = useState<CompareGroupKey>('resumo');
  const [onlyDifferences, setOnlyDifferences] = useState(false);

  const columns: SpecColumn[] = INITIAL_SLOTS.map((slot) => ({
    id: `slot-${slot.slotIndex}`,
    label: `Veículo ${slot.slotIndex + 1}`,
    subtitle: 'Versão canônica pendente (Fase 3)',
  }));

  return (
    <Card className="space-y-5 p-4 sm:p-6">
      <CompareHeader slots={INITIAL_SLOTS} maxSlots={4} catalogReady={false} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-white/[0.08] pt-4">
        <div>
          <SectionEyebrow>Matriz técnica comparativa</SectionEyebrow>
          <p className="mt-1 text-xs text-[#A5A9B1]">
            2 veículos por padrão, expansível até 4. Lacunas e estados desconhecidos permanecem
            visíveis.
          </p>
        </div>

        <DifferenceFilter
          checked={onlyDifferences}
          onChange={setOnlyDifferences}
          differenceCount={0}
        />
      </div>

      <Tabs
        value={activeGroup}
        onValueChange={(value) => setActiveGroup(value as CompareGroupKey)}
      >
        <TabsList aria-label="Grupos de especificações do comparador">
          {COMPARE_GROUPS.map((group) => (
            <TabsTrigger key={group.key} value={group.key}>
              {group.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {COMPARE_GROUPS.map((group) => {
          const rows: SpecRow[] = group.rows.map((item) => ({
            id: item.id,
            label: item.label,
            methodologyNote: item.note,
            hasDifference: false,
            cells: columns.map(() => ({ status: 'unknown' })),
          }));

          return (
            <TabsContent key={group.key} value={group.key}>
              <SpecTable
                columns={columns}
                rows={rows}
                onlyDifferences={onlyDifferences}
                caption={`Comparação técnica — ${group.label}`}
                emptyTitle="Nenhuma diferença disponível antes da seleção"
                emptyDescription="Desative o filtro 'Somente diferenças' para visualizar a estrutura completa dos campos ou aguarde a indexação do catálogo canônico na Fase 3."
              />
            </TabsContent>
          );
        })}
      </Tabs>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3.5 text-[11px] text-[#969AA3]">
        <span>
          Legenda: <strong className="text-[#D0D3DA]">Desconhecido</strong> indica ausência de fonte
          verificada — nunca equivale a item ausente.
        </span>
        <span>Motor determinístico de comparação pronto no backend (Fase 2).</span>
      </div>
    </Card>
  );
}
