// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthSessionResponse,
  GarageListResponse,
  GarageVehicleDetailResponse,
  GarageVehicleSummary,
} from '@/shared/api-contracts';
import {
  FIAT_UNO_2001_ASSET,
  HONDA_CIVIC_EG6_ASSET,
  LAMBORGHINI_GALLARDO_ASSET,
  PEUGEOT_208_CMP_ASSET,
} from '@/engine3d/asset-manifest';
import {
  CAMERA_LIMITS,
  CAMERA_PRESET_CONFIGS,
  GARAGE_CAMERA_PRESETS,
  formatAssetSizeMb,
  getCameraPresetConfig,
  resolvePresetFromKey,
} from '@/engine3d/camera-presets';
import { RubyStudioErrorBoundary } from '@/engine3d/ruby-studio-error-boundary';
import type { RubyStudioCanvasProps } from '@/engine3d/ruby-studio-canvas';
import { AuthProvider } from '@/components/providers/auth-provider';
import { GarageWorkspace } from '@/components/domain/garage-workspace';
import { ToastProvider } from '@/components/ui/toast';

let mockWebglSupported = true;
const mockCanvasMountSpy = vi.fn();

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('next/dynamic', () => ({
  default: () => {
    return function MockLazyRubyStudioCanvas(props: RubyStudioCanvasProps) {
      mockCanvasMountSpy(props.asset.assetId, props.preset);
      return (
        <div
          data-testid="mock-ruby-studio-canvas"
          data-asset-id={props.asset.assetId}
          data-preset={props.preset}
        >
          Mock Ruby Studio 3D ({props.asset.title} · {props.preset})
        </div>
      );
    };
  },
}));

vi.mock('@/engine3d/webgl-support', () => ({
  detectWebGLSupport: () => ({
    supported: mockWebglSupported,
    version: mockWebglSupported ? 2 : 0,
    renderer: mockWebglSupported ? 'Mock WebGL2 GPU' : null,
    isCoarsePointer: false,
    maxDpr: 2,
    reason: mockWebglSupported
      ? null
      : 'WebGL indisponível ou desabilitado neste navegador/dispositivo.',
  }),
  prefersReducedMotion: () => false,
}));

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

beforeEach(() => {
  mockWebglSupported = true;
  mockCanvasMountSpy.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeSessionResponse(authenticated: boolean): AuthSessionResponse {
  return {
    data: {
      authenticated,
      user: authenticated
        ? {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'Ana Motorista',
            email: 'ana@rpm.local',
            image: null,
            role: 'user',
            createdAt: '2026-12-01T10:00:00.000Z',
          }
        : null,
      providers: { credentials: true, google: false },
      databaseState: 'ready',
    },
    meta: {
      requestId: 'req-auth-1',
      generatedAt: '2026-12-16T20:00:00.000Z',
    },
  };
}

function makeVehicleSummary(overrides: Partial<GarageVehicleSummary> = {}): GarageVehicleSummary {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    nickname: 'Corolla XEi da Ana',
    versionId: '33333333-3333-4333-8333-333333333333',
    fipeCode: '002111-3',
    modelYear: 2025,
    purchaseDate: '2025-03-10',
    purchasePriceBrl: '158000.00',
    currentOdometerKm: 42500,
    notes: 'Revisões em concessionária.',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-16T10:00:00.000Z',
    catalogVehicle: {
      id: '33333333-3333-4333-8333-333333333333',
      canonicalKey: 'toyota:corolla:xei:2025:flex',
      manufacturer: 'Toyota',
      manufacturerSlug: 'toyota',
      model: 'Corolla',
      versionName: 'XEi 2.0 Direct Shift',
      modelYear: 2025,
      isZeroKm: false,
      bodyType: 'Sedan',
      fuelType: 'Flex',
      fipeCode: '002111-3',
      latestFipePriceBrl: '162500.00',
      latestFipeReferenceMonth: '2026-12',
      fipeStatus: 'verified',
      pbevUrbanKmL: '11.9',
      pbevHighwayKmL: '14.2',
      pbevEnergyMjKm: null,
      pbevFuelLabel: 'Gasolina',
      coverageTier: 'curated_complete',
      verifiedSpecsCount: 18,
      photoUrl: '/photos/corolla-2025.webp',
      photoAttribution: 'Wikimedia Commons · CC BY-SA 4.0',
    },
    latestFipePriceBrl: '162500.00',
    latestFipeReferenceMonth: '2026-12',
    asset3d: null,
    metrics: {
      totalServicesCostBrl: '650.00',
      totalRefuelsCostBrl: '520.00',
      totalExpensesCostBrl: '2400.00',
      totalTrackedSpendBrl: '3570.00',
      servicesCount: 1,
      refuelsCount: 2,
      expensesCount: 1,
      fuelAverages: [
        {
          fuelType: 'Gasolina',
          unit: 'km/l',
          averageValue: '11.80',
          sampleIntervals: 2,
          totalDistanceKm: 920,
        },
      ],
      nextServiceAlert: {
        serviceDescription: 'Revisão dos 50.000 km',
        nextServiceDate: '2027-03-10',
        nextServiceKm: 50000,
        remainingKm: 7500,
      },
    },
    ...overrides,
  };
}

function renderGarageWorkspace() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <GarageWorkspace />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('Ruby Studio camera-presets & error boundary units', () => {
  it('defines all 4 cinematic presets with clamped floor limits and keyboard mappings', () => {
    expect(GARAGE_CAMERA_PRESETS).toEqual(['Perspectiva', 'Frontal', 'Lateral', 'Traseira']);

    for (const preset of GARAGE_CAMERA_PRESETS) {
      const config = getCameraPresetConfig(preset);
      expect(config).toEqual(CAMERA_PRESET_CONFIGS[preset]);
      expect(config.position).toHaveLength(3);
      expect(config.target).toEqual([0, 0.65, 0]);
    }

    expect(CAMERA_LIMITS.minDistance).toBeLessThan(CAMERA_LIMITS.maxDistance);
    expect(CAMERA_LIMITS.maxPolarAngle).toBeLessThan(Math.PI / 2);
    expect(CAMERA_LIMITS.targetModelLength).toBeCloseTo(3.8, 2);

    expect(resolvePresetFromKey('1')).toBe('Perspectiva');
    expect(resolvePresetFromKey('2')).toBe('Frontal');
    expect(resolvePresetFromKey('3')).toBe('Lateral');
    expect(resolvePresetFromKey('4')).toBe('Traseira');
    expect(resolvePresetFromKey('r')).toBe('Perspectiva');
    expect(resolvePresetFromKey('R')).toBe('Perspectiva');
    expect(resolvePresetFromKey('9')).toBeNull();

    expect(formatAssetSizeMb(FIAT_UNO_2001_ASSET.fileSizeBytes)).toBe('9,1 MB');
  });

  it('RubyStudioErrorBoundary isolates WebGL crashes into fallback and resets on resetKey change', () => {
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onError = vi.fn();

    function Boom({ shouldThrow }: { shouldThrow: boolean }) {
      if (shouldThrow) {
        throw new Error('Shader compilation failed');
      }
      return <div>Palco saudável</div>;
    }

    const { rerender } = render(
      <RubyStudioErrorBoundary
        resetKey="asset-a"
        onError={onError}
        fallback={(err) => <div role="alert">Fallback: {err.message}</div>}
      >
        <Boom shouldThrow />
      </RubyStudioErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Fallback: Shader compilation failed');
    expect(onError).toHaveBeenCalledTimes(1);

    rerender(
      <RubyStudioErrorBoundary
        resetKey="asset-b"
        onError={onError}
        fallback={(err) => <div role="alert">Fallback: {err.message}</div>}
      >
        <Boom shouldThrow={false} />
      </RubyStudioErrorBoundary>,
    );

    expect(screen.getByText('Palco saudável')).toBeInTheDocument();
    consoleErrSpy.mockRestore();
  });
});

describe('GarageWorkspace', () => {
  it('in visitor mode does NOT auto-load 3D on mount and allows explicit Gate G8 Fiat Uno 2001 opt-in + keyboard preset switching', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/v1/auth/me')) {
        return jsonResponse(makeSessionResponse(false));
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderGarageWorkspace();

    // Auth CTA & privacy badge present; 3D canvas strictly NOT mounted automatically
    expect(
      await screen.findAllByRole('button', { name: /Entrar para vincular veículo/i }),
    ).not.toHaveLength(0);
    expect(screen.getAllByText(/Sem placa, Renavam ou CPF/i).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('mock-ruby-studio-canvas')).not.toBeInTheDocument();
    expect(mockCanvasMountSpy).not.toHaveBeenCalled();

    // Explicit click-to-load Gate G8 3D showcase
    const demoButton = screen.getByRole('button', {
      name: /Inspecionar palco 3D \(Fiat Uno 2001 · CC BY 4\.0\)/i,
    });
    fireEvent.click(demoButton);

    const canvas = await screen.findByTestId('mock-ruby-studio-canvas');
    expect(canvas).toHaveAttribute('data-asset-id', FIAT_UNO_2001_ASSET.assetId);
    expect(canvas).toHaveAttribute('data-preset', 'Perspectiva');

    // CC BY 4.0 + B.M.A attribution link visible
    const attributionLink = screen.getByRole('link', { name: /Representativo de geração · B\.M\.A/i });
    expect(attributionLink).toHaveAttribute('href', FIAT_UNO_2001_ASSET.sourceUrl);

    // Keyboard preset shortcut ('2' -> Frontal) on stage container
    const stageSection = screen.getByRole('region', { name: /Palco da garagem Ruby Studio/i });
    fireEvent.keyDown(stageSection, { key: '2' });
    expect(screen.getByTestId('mock-ruby-studio-canvas')).toHaveAttribute('data-preset', 'Frontal');

    // Cleanly exit Gate G8 preview back to visitor stage
    fireEvent.click(screen.getByRole('button', { name: /Encerrar prévia/i }));
    await waitFor(() => {
      expect(screen.queryByTestId('mock-ruby-studio-canvas')).not.toBeInTheDocument();
    });
  });

  it('renders authenticated vehicle with photographic fallback when asset3d is null and executes service/refuel/expense mutations with X-Requested-With: RPM', async () => {
    const vehicle = makeVehicleSummary({ asset3d: null });
    const listPayload: GarageListResponse = {
      data: { vehicles: [vehicle], total: 1 },
      meta: { requestId: 'req-g-list', generatedAt: '2026-12-16T20:00:00.000Z' },
    };
    const detailPayload: GarageVehicleDetailResponse = {
      data: {
        vehicle,
        services: [],
        refuels: [],
        expenses: [],
        odometerHistory: [
          {
            id: '44444444-4444-4444-8444-444444444444',
            garageVehicleId: vehicle.id,
            recordedDate: '2026-12-10',
            odometerKm: 42500,
            source: 'manual',
            createdAt: '2026-12-10T10:00:00.000Z',
          },
        ],
      },
      meta: { requestId: 'req-g-det', generatedAt: '2026-12-16T20:00:00.000Z' },
    };

    const mutationCalls: Array<{ url: string; method: string; headers: HeadersInit | undefined; body: unknown }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.includes('/api/v1/auth/me')) {
        return jsonResponse(makeSessionResponse(true));
      }
      if (url.endsWith('/api/v1/me/garage') && method === 'GET') {
        return jsonResponse(listPayload);
      }
      if (url.endsWith(`/api/v1/me/garage/${vehicle.id}`) && method === 'GET') {
        return jsonResponse(detailPayload);
      }
      if (method === 'POST' && url.includes(`/api/v1/me/garage/${vehicle.id}/`)) {
        mutationCalls.push({
          url,
          method,
          headers: init?.headers,
          body: init?.body ? JSON.parse(String(init.body)) : null,
        });
        return jsonResponse({ data: { id: '55555555-5555-4555-8555-555555555555' } }, 201);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderGarageWorkspace();

    // Authenticated KPIs & honest photographic fallback (zero 3D canvas mounted)
    expect(await screen.findByText('R$ 162.500,00')).toBeInTheDocument();
    expect(screen.getByText('42.500')).toBeInTheDocument();
    expect(screen.getByText('11,80')).toBeInTheDocument();
    expect(screen.getByText('Gate G8 · Modo fotográfico')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-ruby-studio-canvas')).not.toBeInTheDocument();

    // Open Add Vehicle dialog and confirm ZERO plate / Renavam / CPF inputs exist
    fireEvent.click(screen.getByRole('button', { name: /Adicionar veículo/i }));
    const addDialog = await screen.findByRole('dialog');
    expect(within(addDialog).queryByLabelText(/placa/i)).not.toBeInTheDocument();
    expect(within(addDialog).queryByLabelText(/renavam/i)).not.toBeInTheDocument();
    expect(within(addDialog).queryByLabelText(/cpf/i)).not.toBeInTheDocument();
    fireEvent.click(within(addDialog).getByRole('button', { name: /Cancelar/i }));

    // Switch to Manutenção tab and submit a service
    const tablist = screen.getByRole('tablist', { name: /Registros da minha garagem/i });
    const serviceTab = within(tablist).getByRole('tab', { name: /Manutenção/i });
    fireEvent.mouseDown(serviceTab);
    fireEvent.click(serviceTab);

    fireEvent.change(await screen.findByLabelText(/Descrição \*/i), {
      target: { value: 'Troca de óleo 5W30' },
    });
    fireEvent.change(screen.getByLabelText(/Custo \(R\$\) \*/i), {
      target: { value: '380,50' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Registrar manutenção/i }));

    await waitFor(() => {
      expect(mutationCalls.some((c) => c.url.endsWith('/services'))).toBe(true);
    });

    const serviceCall = mutationCalls.find((c) => c.url.endsWith('/services'));
    expect(serviceCall?.headers).toEqual(
      expect.objectContaining({ 'X-Requested-With': 'RPM' }),
    );
    expect(serviceCall?.body).toEqual(
      expect.objectContaining({
        description: 'Troca de óleo 5W30',
        costBrl: '380.50',
      }),
    );

    // Switch to Abastecimentos tab and submit a refuel
    const refuelTab = within(tablist).getByRole('tab', { name: /Abastecimentos/i });
    fireEvent.mouseDown(refuelTab);
    fireEvent.click(refuelTab);

    fireEvent.change(await screen.findByLabelText(/Odômetro \(km\) \*/i), {
      target: { value: '43000' },
    });
    fireEvent.change(screen.getByLabelText(/Quantidade \(L\) \*/i), {
      target: { value: '40,5' },
    });
    fireEvent.change(screen.getByLabelText(/Preço unitário \(R\$\/L\) \*/i), {
      target: { value: '5,89' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Registrar abastecimento/i }));

    await waitFor(() => {
      expect(mutationCalls.some((c) => c.url.endsWith('/refuels'))).toBe(true);
    });

    const refuelCall = mutationCalls.find((c) => c.url.endsWith('/refuels'));
    expect(refuelCall?.headers).toEqual(
      expect.objectContaining({ 'X-Requested-With': 'RPM' }),
    );
    expect(refuelCall?.body).toEqual(
      expect.objectContaining({
        odometerKm: 43000,
        quantity: '40.5',
        quantityUnit: 'L',
        unitPriceBrl: '5.89',
        fullTank: true,
      }),
    );

    // Switch to Despesas tab and submit an expense
    const expenseTab = within(tablist).getByRole('tab', { name: /Despesas/i });
    fireEvent.mouseDown(expenseTab);
    fireEvent.click(expenseTab);

    fireEvent.change(await screen.findByLabelText(/Valor \(R\$\) \*/i), {
      target: { value: '1200,00' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Registrar despesa/i }));

    await waitFor(() => {
      expect(mutationCalls.some((c) => c.url.endsWith('/expenses'))).toBe(true);
    });

    const expenseCall = mutationCalls.find((c) => c.url.endsWith('/expenses'));
    expect(expenseCall?.headers).toEqual(
      expect.objectContaining({ 'X-Requested-With': 'RPM' }),
    );
    expect(expenseCall?.body).toEqual(
      expect.objectContaining({
        category: 'insurance',
        amountBrl: '1200.00',
      }),
    );
  });

  it('mounts 3D Ruby Studio with Gate G8 attribution when vehicle has homologated asset3d and gracefully falls back when WebGL is unavailable', async () => {
    const unoVehicle = makeVehicleSummary({
      id: '66666666-6666-4666-8666-666666666666',
      nickname: 'Fiat Uno Mille 2001',
      modelYear: 2001,
      asset3d: FIAT_UNO_2001_ASSET,
    });

    const listPayload: GarageListResponse = {
      data: { vehicles: [unoVehicle], total: 1 },
      meta: { requestId: 'req-uno-list', generatedAt: '2026-12-16T20:00:00.000Z' },
    };
    const detailPayload: GarageVehicleDetailResponse = {
      data: {
        vehicle: unoVehicle,
        services: [],
        refuels: [],
        expenses: [],
        odometerHistory: [],
      },
      meta: { requestId: 'req-uno-det', generatedAt: '2026-12-16T20:00:00.000Z' },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/v1/auth/me')) return jsonResponse(makeSessionResponse(true));
      if (url.endsWith('/api/v1/me/garage')) return jsonResponse(listPayload);
      if (url.endsWith(`/api/v1/me/garage/${unoVehicle.id}`)) return jsonResponse(detailPayload);
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    // 1. WebGL supported -> 3D stage active with Gate G8 attribution
    const { unmount } = renderGarageWorkspace();
    const canvas = await screen.findByTestId('mock-ruby-studio-canvas');
    expect(canvas).toHaveAttribute('data-asset-id', FIAT_UNO_2001_ASSET.assetId);
    expect(
      screen.getByRole('link', { name: /Representativo de geração · B\.M\.A · CC BY 4\.0/i }),
    ).toBeInTheDocument();

    unmount();

    // 2. WebGL unavailable -> falls back cleanly to photographic Ruby Studio mode
    mockWebglSupported = false;
    renderGarageWorkspace();

    expect(
      await screen.findByText(/WebGL indisponível ou desabilitado neste navegador\/dispositivo/i),
    ).toBeInTheDocument();
    expect(screen.getByText('Gate G8 · Modo fotográfico')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-ruby-studio-canvas')).not.toBeInTheDocument();
  });

  it('allows switching across all 4 homologated CC BY 4.0 models in Gate G8 3D showcase with accurate author attribution', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/v1/auth/me')) {
        return jsonResponse(makeSessionResponse(false));
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    renderGarageWorkspace();

    // Strict lazy opt-in: zero 3D canvas before user clicks Inspecionar palco 3D
    const optInButton = await screen.findByRole('button', { name: /Inspecionar palco 3D/i });
    expect(screen.queryByTestId('mock-ruby-studio-canvas')).not.toBeInTheDocument();

    fireEvent.click(optInButton);

    const switcher = await screen.findByRole('group', {
      name: /Selecionar modelo 3D homologado Gate G8/i,
    });
    expect(within(switcher).getByRole('button', { name: /Fiat Uno 2001/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(switcher).getByRole('button', { name: /Honda Civic EG6/i })).toHaveTextContent(
      '1,6 MB',
    );
    expect(within(switcher).getByRole('button', { name: /Peugeot 208/i })).toHaveTextContent(
      '1,5 MB',
    );
    expect(
      within(switcher).getByRole('button', { name: /Lamborghini Gallardo/i }),
    ).toHaveTextContent('6,4 MB');

    // Switch to Honda Civic EG6 -> verifies asset ID and rifdanzz CC BY 4.0 attribution
    fireEvent.click(within(switcher).getByRole('button', { name: /Honda Civic EG6/i }));
    expect(await screen.findByTestId('mock-ruby-studio-canvas')).toHaveAttribute(
      'data-asset-id',
      HONDA_CIVIC_EG6_ASSET.assetId,
    );
    expect(
      screen.getByRole('link', { name: /Representativo de geração · rifdanzz · CC BY 4\.0/i }),
    ).toHaveAttribute('href', HONDA_CIVIC_EG6_ASSET.sourceUrl);

    // Switch to Peugeot 208 -> verifies asset ID and muha692 CC BY 4.0 attribution
    fireEvent.click(within(switcher).getByRole('button', { name: /Peugeot 208/i }));
    expect(screen.getByTestId('mock-ruby-studio-canvas')).toHaveAttribute(
      'data-asset-id',
      PEUGEOT_208_CMP_ASSET.assetId,
    );
    expect(
      screen.getByRole('link', { name: /Representativo de geração · muha692 · CC BY 4\.0/i }),
    ).toHaveAttribute('href', PEUGEOT_208_CMP_ASSET.sourceUrl);

    // Switch to Lamborghini Gallardo -> verifies asset ID and ALIEEEN CC BY 4.0 attribution
    fireEvent.click(within(switcher).getByRole('button', { name: /Lamborghini Gallardo/i }));
    expect(screen.getByTestId('mock-ruby-studio-canvas')).toHaveAttribute(
      'data-asset-id',
      LAMBORGHINI_GALLARDO_ASSET.assetId,
    );
    expect(
      screen.getByRole('link', { name: /Representativo de geração · ALIEEEN · CC BY 4\.0/i }),
    ).toHaveAttribute('href', LAMBORGHINI_GALLARDO_ASSET.sourceUrl);
  });
});
