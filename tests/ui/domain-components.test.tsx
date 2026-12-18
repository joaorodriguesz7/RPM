// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Evidence } from '@/shared/provenance';
import { DifferenceFilter } from '@/components/domain/difference-filter';
import { PeriodSelector, type MarketPeriodKey } from '@/components/domain/period-selector';
import { ProvenancePopover } from '@/components/domain/provenance-popover';
import { SpecTable } from '@/components/domain/spec-table';
import { EmptyState, ErrorState, StaleState } from '@/components/ui/states';

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  cleanup();
});

const SAMPLE_EVIDENCE: Evidence = {
  sourceId: 'inmetro-pbev-2026',
  sourceName: 'Inmetro PBEV 2026',
  sourceTier: 'primary',
  url: 'https://www.gov.br/inmetro/pt-br',
  documentLocator: 'Tabela PBEV 2026 · página 14',
  licenseId: 'PUBLIC-GOV-BR',
  retrievedAt: '2026-12-10T12:00:00.000Z',
  referencePeriod: '2026',
  methodology: 'NBR 7024 / ciclo urbano e rodoviário',
};

describe('Domain and State UI Components', () => {
  it('renders ProvenancePopover with verified source metadata on trigger click', () => {
    render(
      <ProvenancePopover
        evidence={SAMPLE_EVIDENCE}
        status="verified"
        triggerLabel="Fonte de consumo"
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Fonte de consumo' });
    fireEvent.click(trigger);

    expect(screen.getByText('Rastreabilidade do dado')).toBeInTheDocument();
    expect(screen.getByText('Inmetro PBEV 2026')).toBeInTheDocument();
    expect(screen.getByText('Fonte primária')).toBeInTheDocument();
    expect(screen.getByText('PUBLIC-GOV-BR')).toBeInTheDocument();
    expect(screen.getByText('NBR 7024 / ciclo urbano e rodoviário')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Consultar documento de origem/i })).toHaveAttribute(
      'href',
      SAMPLE_EVIDENCE.url,
    );
  });

  it('renders honest fallback note in ProvenancePopover when no evidence is linked', () => {
    render(<ProvenancePopover fallbackNote="Sem ingestão vinculada nesta fase." />);

    fireEvent.click(screen.getByRole('button', { name: /Origem e rastreabilidade/i }));
    expect(screen.getByText('Sem evidência vinculada')).toBeInTheDocument();
    expect(screen.getByText('Sem ingestão vinculada nesta fase.')).toBeInTheDocument();
  });

  it('toggles DifferenceFilter with accessible switch semantics', () => {
    const onChange = vi.fn();
    render(<DifferenceFilter checked={false} onChange={onChange} differenceCount={3} />);

    const toggle = screen.getByRole('switch', { name: 'Somente diferenças' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('3')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('switches PeriodSelector periods using aria-pressed', () => {
    const onChange = vi.fn<(next: MarketPeriodKey) => void>();
    render(<PeriodSelector value="1a" onChange={onChange} />);

    const oneYear = screen.getByRole('button', { name: '1 ano' });
    const threeYears = screen.getByRole('button', { name: '3 anos' });

    expect(oneYear).toHaveAttribute('aria-pressed', 'true');
    expect(threeYears).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(threeYears);
    expect(onChange).toHaveBeenCalledWith('3a');
  });

  it('distinguishes unknown from absent in SpecTable and filters rows when onlyDifferences is active', () => {
    const columns = [
      { id: 'v1', label: 'Versão A' },
      { id: 'v2', label: 'Versão B' },
    ];
    const rows = [
      {
        id: 'esc',
        label: 'Controle de estabilidade',
        cells: [{ status: 'standard' as const }, { status: 'absent' as const }],
      },
      {
        id: 'sunroof',
        label: 'Teto solar',
        cells: [{ status: 'unknown' as const }, { status: 'unknown' as const }],
      },
    ];

    const { rerender } = render(
      <SpecTable columns={columns} rows={rows} onlyDifferences={false} />,
    );
    expect(screen.getByText('De série')).toBeInTheDocument();
    expect(screen.getByText('Ausente')).toBeInTheDocument();
    expect(screen.getAllByText('Desconhecido')).toHaveLength(2);

    rerender(<SpecTable columns={columns} rows={rows} onlyDifferences={true} />);
    expect(screen.getByText('Controle de estabilidade')).toBeInTheDocument();
    expect(screen.queryByText('Teto solar')).not.toBeInTheDocument();
  });

  it('renders EmptyState, StaleState and ErrorState with proper roles and retry callback', () => {
    const onRetry = vi.fn();
    render(
      <div>
        <EmptyState title="Catálogo vazio" description="Aguardando carga da Fase 3." />
        <StaleState
          title="Referência mensal anterior"
          description="Última tabela publicada em mês anterior."
          lastUpdatedLabel="2026-11"
        />
        <ErrorState
          title="Falha na simulação"
          message="Premissa fora do limite permitido."
          requestId="req-12345"
          onRetry={onRetry}
        />
      </div>,
    );

    expect(screen.getByText('Catálogo vazio')).toBeInTheDocument();
    expect(screen.getByText('Referência defasada')).toBeInTheDocument();
    expect(screen.getByText('2026-11')).toBeInTheDocument();

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Falha na simulação');
    expect(alert).toHaveTextContent('req-12345');

    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
