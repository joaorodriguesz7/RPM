'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  Box,
  Calculator,
  CalendarClock,
  CarFront,
  Check,
  ExternalLink,
  Fuel,
  Gauge,
  Heart,
  LogIn,
  Plus,
  Receipt,
  Scale,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import type {
  CatalogListResponse,
  CatalogVehicleSummary,
  FavoritesListResponse,
  GarageExpenseCategory,
  GarageListResponse,
  GarageOdometerSource,
  GarageQuantityUnit,
  GarageVehicleDetailResponse,
  GarageVehicleSummary,
  SavedComparisonsListResponse,
  SavedSimulationsListResponse,
  SavedSimulationType,
} from '@/shared/api-contracts';
import { formatBrlDisplay } from '@/shared/money';
import { getGateG8ShowcaseAsset, listHomologated3dAssets } from '@/engine3d/asset-manifest';
import { fetchApiJson } from '@/components/providers/query-provider';
import { mutateApiJson, useAuth } from '@/components/providers/auth-provider';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/components/ui/cn';
import { GarageStageFrame } from './garage-stage-frame';

type GarageTabKey =
  | 'resumo'
  | 'manutencao'
  | 'abastecimentos'
  | 'despesas'
  | 'odometro'
  | 'favoritos'
  | 'comparacoes'
  | 'simulacoes';

const SAVED_SIMULATION_TYPE_LABELS: Record<SavedSimulationType, string> = {
  finance: 'Financiamento',
  amortization: 'Amortização',
  consortium: 'Consórcio',
  fuel: 'Combustível',
  ownership: 'Custo de propriedade',
  depreciation: 'Depreciação',
};

const EXPENSE_CATEGORY_LABELS: Record<GarageExpenseCategory, string> = {
  insurance: 'Seguro',
  ipva: 'IPVA',
  licensing: 'Licenciamento',
  parking: 'Estacionamento',
  toll: 'Pedágio',
  fine: 'Multa',
  wash: 'Lavagem',
  other: 'Outros',
};

const ODOMETER_SOURCE_LABELS: Record<GarageOdometerSource, string> = {
  manual: 'Manual',
  service: 'Manutenção',
  refuel: 'Abastecimento',
  inspection: 'Vistoria',
};

const SERVICE_CATEGORY_SUGGESTIONS = [
  'Revisão periódica',
  'Troca de óleo e filtros',
  'Freios',
  'Pneus e alinhamento',
  'Suspensão',
  'Sistema elétrico',
  'Outros',
] as const;

const FUEL_TYPE_OPTIONS = [
  'Gasolina',
  'Gasolina aditivada',
  'Etanol',
  'Diesel S10',
  'Energia elétrica',
  'GNV',
] as const;

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatIsoDatePtBr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatKmNumber(km: number | null | undefined): string | null {
  if (km === null || km === undefined || !Number.isFinite(km)) return null;
  return new Intl.NumberFormat('pt-BR').format(Math.trunc(km));
}

/**
 * Normalizes user-typed pt-BR or dot decimals ("1.250,50", "42,5", "5.89") into canonical dot format.
 */
function parseFlexibleDecimal(raw: string, maxDecimals: 2 | 3): string | null {
  const cleaned = raw.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!cleaned) return null;

  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // Brazilian thousands + decimal comma: "45.000,50" -> "45000.50"
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }

  const regex = maxDecimals === 3 ? /^\d+(?:\.\d{1,3})?$/ : /^\d+(?:\.\d{1,2})?$/;
  if (!regex.test(normalized)) {
    return null;
  }
  return normalized;
}

function parseNonNegativeInt(raw: string): number | null {
  const cleaned = raw.trim().replace(/\./g, '').replace(/\s+/g, '');
  if (!cleaned || !/^\d+$/.test(cleaned)) return null;
  const num = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(num) && num >= 0 ? num : null;
}

function formatCatalogSubtitle(vehicle: GarageVehicleSummary): string {
  const parts: string[] = [];
  if (vehicle.catalogVehicle) {
    parts.push(`${vehicle.catalogVehicle.manufacturer} ${vehicle.catalogVehicle.model}`);
    parts.push(vehicle.catalogVehicle.versionName);
  }
  if (vehicle.modelYear) {
    parts.push(String(vehicle.modelYear));
  }
  if (vehicle.fipeCode) {
    parts.push(`FIPE ${vehicle.fipeCode}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Veículo pessoal registrado na sua garagem';
}

async function fetchPrivateJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  });

  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: { message?: string } })
    | { error?: { message?: string } }
    | null;

  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'error' in payload && payload.error?.message
        ? payload.error.message
        : `Falha ao consultar sua garagem (HTTP ${response.status}).`;
    throw new Error(message);
  }

  return payload as T;
}

const VISITOR_TABS: readonly {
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
      'Entre com sua conta gratuita para vincular seu automóvel a uma versão real do catálogo e acompanhar FIPE, revisões e custos consolidados.',
  },
  {
    key: 'manutencao',
    label: 'Manutenção',
    emptyTitle: 'Sem registros de manutenção ou revisões',
    emptyDescription:
      'Registre revisões, trocas de óleo, peças, quilometragem e alertas de próxima revisão com isolamento estrito por conta.',
  },
  {
    key: 'abastecimentos',
    label: 'Abastecimentos',
    emptyTitle: 'Sem abastecimentos registrados',
    emptyDescription:
      'Acompanhe litros ou kWh, preço unitário e consumo médio real separado por combustível (sem misturar unidades).',
  },
  {
    key: 'despesas',
    label: 'Despesas',
    emptyTitle: 'Sem despesas registradas',
    emptyDescription:
      'Consolide seguro, IPVA, licenciamento, estacionamento, pedágios e lavagens com precisão em centavos.',
  },
  {
    key: 'odometro',
    label: 'Odômetro',
    emptyTitle: 'Sem leituras de odômetro registradas',
    emptyDescription:
      'Mantenha o histórico cronológico da quilometragem manual ou sincronizada a partir de revisões e abastecimentos.',
  },
  {
    key: 'favoritos',
    label: 'Favoritos',
    emptyTitle: 'Nenhum veículo favoritado nesta sessão',
    emptyDescription:
      'Entre na sua conta para salvar versões favoritas do catálogo e acessá-las rapidamente a partir da garagem.',
  },
  {
    key: 'comparacoes',
    label: 'Comparações salvas',
    emptyTitle: 'Nenhuma comparação salva nesta sessão',
    emptyDescription:
      'Salve comparativos técnicos entre 2 e 4 versões reais no Comparador para retomá-los quando quiser.',
  },
  {
    key: 'simulacoes',
    label: 'Simulações salvas',
    emptyTitle: 'Nenhuma simulação salva nesta sessão',
    emptyDescription:
      'Guarde cenários determinísticos de financiamento, amortização, consórcio, combustível ou custo de posse na sua conta.',
  },
];

export interface GarageWorkspaceProps {
  initialAuthError?: 'oauth_cancelled';
}

export function GarageWorkspace({ initialAuthError }: GarageWorkspaceProps = {}) {
  const { authenticated, isLoading: authLoading, openAuthDialog } = useAuth();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [activeTab, setActiveTab] = useState<GarageTabKey>('resumo');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [demo3dActive, setDemo3dActive] = useState(false);
  const [selectedDemoAssetId, setSelectedDemoAssetId] = useState<string>(
    () => getGateG8ShowcaseAsset().assetId,
  );
  const [authBannerDismissed, setAuthBannerDismissed] = useState(false);

  const homologated3dAssets = useMemo(() => listHomologated3dAssets(), []);

  // Add Vehicle Dialog state
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogResults, setCatalogResults] = useState<CatalogVehicleSummary[]>([]);
  const [catalogSearching, setCatalogSearching] = useState(false);
  const [selectedCatalogItem, setSelectedCatalogItem] = useState<CatalogVehicleSummary | null>(null);
  const [vehicleNickname, setVehicleNickname] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [vehiclePurchaseDate, setVehiclePurchaseDate] = useState('');
  const [vehiclePurchasePrice, setVehiclePurchasePrice] = useState('');
  const [vehicleOdometer, setVehicleOdometer] = useState('');
  const [vehicleNotes, setVehicleNotes] = useState('');
  const [addingVehicle, setAddingVehicle] = useState(false);
  const [addVehicleError, setAddVehicleError] = useState<string | null>(null);

  // Delete Vehicle Dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingVehicle, setDeletingVehicle] = useState(false);

  // Inline CRUD form states
  const [serviceDate, setServiceDate] = useState(todayIsoDate);
  const [serviceCategory, setServiceCategory] = useState<string>(SERVICE_CATEGORY_SUGGESTIONS[0]);
  const [serviceDescription, setServiceDescription] = useState('');
  const [serviceCost, setServiceCost] = useState('');
  const [serviceOdometer, setServiceOdometer] = useState('');
  const [serviceNextDate, setServiceNextDate] = useState('');
  const [serviceNextKm, setServiceNextKm] = useState('');
  const [submittingService, setSubmittingService] = useState(false);

  const [refuelDate, setRefuelDate] = useState(todayIsoDate);
  const [refuelOdometer, setRefuelOdometer] = useState('');
  const [refuelFuelType, setRefuelFuelType] = useState<string>('Gasolina');
  const [refuelUnit, setRefuelUnit] = useState<GarageQuantityUnit>('L');
  const [refuelQuantity, setRefuelQuantity] = useState('');
  const [refuelUnitPrice, setRefuelUnitPrice] = useState('');
  const [refuelTotalCost, setRefuelTotalCost] = useState('');
  const [refuelFullTank, setRefuelFullTank] = useState(true);
  const [submittingRefuel, setSubmittingRefuel] = useState(false);

  const [expenseDate, setExpenseDate] = useState(todayIsoDate);
  const [expenseCategory, setExpenseCategory] = useState<GarageExpenseCategory>('insurance');
  const [expenseDescription, setExpenseDescription] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [submittingExpense, setSubmittingExpense] = useState(false);

  const [odometerDate, setOdometerDate] = useState(todayIsoDate);
  const [odometerValue, setOdometerValue] = useState('');
  const [odometerSource, setOdometerSource] = useState<GarageOdometerSource>('manual');
  const [submittingOdometer, setSubmittingOdometer] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [deletingEntryId, setDeletingEntryId] = useState<string | null>(null);

  // Query 1: Garage vehicle list (authenticated only)
  const garageListQuery = useQuery({
    queryKey: ['garage', 'vehicles'],
    enabled: authenticated,
    queryFn: ({ signal }) => fetchPrivateJson<GarageListResponse>('/api/v1/me/garage', signal),
    staleTime: 30_000,
    retry: false,
  });

  const vehicles = useMemo(
    () => garageListQuery.data?.data.vehicles ?? [],
    [garageListQuery.data?.data.vehicles],
  );

  const activeVehicleId = useMemo(() => {
    if (vehicles.length === 0) return null;
    if (selectedVehicleId && vehicles.some((v) => v.id === selectedVehicleId)) {
      return selectedVehicleId;
    }
    return vehicles[0]?.id ?? null;
  }, [selectedVehicleId, vehicles]);

  // Query 2: Selected vehicle detailed records
  const vehicleDetailQuery = useQuery({
    queryKey: ['garage', 'vehicle', activeVehicleId],
    enabled: authenticated && Boolean(activeVehicleId),
    queryFn: ({ signal }) =>
      fetchPrivateJson<GarageVehicleDetailResponse>(
        `/api/v1/me/garage/${encodeURIComponent(activeVehicleId!)}`,
        signal,
      ),
    staleTime: 20_000,
    retry: false,
  });

  const activeVehicle: GarageVehicleSummary | null =
    vehicleDetailQuery.data?.data.vehicle ??
    vehicles.find((v) => v.id === activeVehicleId) ??
    null;

  const services = vehicleDetailQuery.data?.data.services ?? [];
  const refuels = vehicleDetailQuery.data?.data.refuels ?? [];
  const expenses = vehicleDetailQuery.data?.data.expenses ?? [];
  const odometerHistory = vehicleDetailQuery.data?.data.odometerHistory ?? [];

  // Strictly lazy personal account tabs (NEVER fire on mount — only when the user selects the tab)
  const favoritesQuery = useQuery({
    queryKey: ['garage', 'personal', 'favorites'],
    enabled: authenticated && activeTab === 'favoritos',
    queryFn: ({ signal }) => fetchPrivateJson<FavoritesListResponse>('/api/v1/me/favorites', signal),
    staleTime: 30_000,
    retry: false,
  });

  const savedComparisonsQuery = useQuery({
    queryKey: ['garage', 'personal', 'comparisons'],
    enabled: authenticated && activeTab === 'comparacoes',
    queryFn: ({ signal }) =>
      fetchPrivateJson<SavedComparisonsListResponse>('/api/v1/me/comparisons', signal),
    staleTime: 30_000,
    retry: false,
  });

  const savedSimulationsQuery = useQuery({
    queryKey: ['garage', 'personal', 'simulations'],
    enabled: authenticated && activeTab === 'simulacoes',
    queryFn: ({ signal }) =>
      fetchPrivateJson<SavedSimulationsListResponse>('/api/v1/me/simulations', signal),
    staleTime: 30_000,
    retry: false,
  });

  const favoriteItems = favoritesQuery.data?.data.items ?? [];
  const savedComparisonItems = savedComparisonsQuery.data?.data.items ?? [];
  const savedSimulationItems = savedSimulationsQuery.data?.data.items ?? [];

  // Debounced live catalog search inside "Adicionar veículo" dialog
  useEffect(() => {
    if (!addDialogOpen) return;
    const trimmed = catalogQuery.trim();
    if (trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setCatalogSearching(true);
      const params = new URLSearchParams({ q: trimmed, limit: '6' });
      fetchApiJson<CatalogListResponse>(`/api/v1/catalog?${params.toString()}`, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setCatalogResults(res.data.items);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setCatalogResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setCatalogSearching(false);
          }
        });
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [addDialogOpen, catalogQuery]);

  async function invalidateGarageData(vehicleId?: string | null) {
    await queryClient.invalidateQueries({ queryKey: ['garage', 'vehicles'] });
    if (vehicleId) {
      await queryClient.invalidateQueries({ queryKey: ['garage', 'vehicle', vehicleId] });
    }
  }

  function resetAddVehicleForm() {
    setCatalogQuery('');
    setCatalogResults([]);
    setSelectedCatalogItem(null);
    setVehicleNickname('');
    setVehicleYear('');
    setVehiclePurchaseDate('');
    setVehiclePurchasePrice('');
    setVehicleOdometer('');
    setVehicleNotes('');
    setAddVehicleError(null);
  }

  function handleSelectCatalogVehicle(item: CatalogVehicleSummary) {
    setSelectedCatalogItem(item);
    if (!vehicleNickname.trim()) {
      setVehicleNickname(`${item.manufacturer} ${item.model}`);
    }
    if (item.modelYear) {
      setVehicleYear(String(item.modelYear));
    }
    setCatalogResults([]);
    setCatalogQuery('');
  }

  async function handleAddVehicleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAddVehicleError(null);

    const nickname = vehicleNickname.trim();
    if (!nickname) {
      setAddVehicleError('Informe um apelido para identificar o veículo na sua garagem.');
      return;
    }

    let parsedYear: number | null = null;
    if (vehicleYear.trim()) {
      const y = parseNonNegativeInt(vehicleYear);
      if (y === null || y < 1950 || y > 2100) {
        setAddVehicleError('Ano-modelo deve estar entre 1950 e 2100.');
        return;
      }
      parsedYear = y;
    }

    let parsedPrice: string | null = null;
    if (vehiclePurchasePrice.trim()) {
      const p = parseFlexibleDecimal(vehiclePurchasePrice, 2);
      if (!p) {
        setAddVehicleError('Preço de compra inválido. Exemplo: 68500,00.');
        return;
      }
      parsedPrice = p;
    }

    let parsedKm: number | null = null;
    if (vehicleOdometer.trim()) {
      const km = parseNonNegativeInt(vehicleOdometer);
      if (km === null) {
        setAddVehicleError('Quilometragem atual deve ser um número inteiro não negativo.');
        return;
      }
      parsedKm = km;
    }

    const payload: Record<string, unknown> = {
      nickname,
    };
    if (selectedCatalogItem) {
      payload.versionId = selectedCatalogItem.id;
      if (selectedCatalogItem.fipeCode) {
        payload.fipeCode = selectedCatalogItem.fipeCode;
      }
    }
    if (parsedYear !== null) payload.modelYear = parsedYear;
    if (vehiclePurchaseDate.trim()) payload.purchaseDate = vehiclePurchaseDate.trim();
    if (parsedPrice !== null) payload.purchasePriceBrl = parsedPrice;
    if (parsedKm !== null) payload.currentOdometerKm = parsedKm;
    if (vehicleNotes.trim()) payload.notes = vehicleNotes.trim();

    setAddingVehicle(true);
    try {
      const res = await mutateApiJson<{ data: { vehicle: GarageVehicleSummary } }>(
        '/api/v1/me/garage',
        {
          method: 'POST',
          body: payload,
        },
      );
      setDemo3dActive(false);
      await invalidateGarageData(res.data.vehicle.id);
      setSelectedVehicleId(res.data.vehicle.id);
      resetAddVehicleForm();
      setAddDialogOpen(false);
      notify({
        title: 'Veículo adicionado à garagem',
        description: res.data.vehicle.nickname,
        tone: 'success',
      });
    } catch (err: unknown) {
      setAddVehicleError(
        err instanceof Error ? err.message : 'Não foi possível adicionar o veículo agora.',
      );
    } finally {
      setAddingVehicle(false);
    }
  }

  async function handleDeleteVehicle() {
    if (!activeVehicle) return;
    setDeletingVehicle(true);
    try {
      await mutateApiJson(`/api/v1/me/garage/${encodeURIComponent(activeVehicle.id)}`, {
        method: 'DELETE',
      });
      setDeleteDialogOpen(false);
      setSelectedVehicleId(null);
      await invalidateGarageData(activeVehicle.id);
      notify({
        title: 'Veículo removido da garagem',
        tone: 'neutral',
      });
    } catch (err: unknown) {
      notify({
        title: 'Não foi possível remover o veículo',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setDeletingVehicle(false);
    }
  }

  async function handleCreateService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeVehicle) return;
    setFormError(null);

    const costBrl = parseFlexibleDecimal(serviceCost, 2);
    if (!serviceDescription.trim()) {
      setFormError('Descreva o serviço ou manutenção realizada.');
      return;
    }
    if (!costBrl) {
      setFormError('Informe um custo válido em reais (ex.: 450,00).');
      return;
    }

    const payload: Record<string, unknown> = {
      serviceDate,
      category: serviceCategory.trim() || 'Revisão periódica',
      description: serviceDescription.trim(),
      costBrl,
    };

    if (serviceOdometer.trim()) {
      const km = parseNonNegativeInt(serviceOdometer);
      if (km === null) {
        setFormError('Quilometragem da manutenção deve ser um número inteiro.');
        return;
      }
      payload.odometerKm = km;
    }
    if (serviceNextDate.trim()) {
      payload.nextServiceDate = serviceNextDate.trim();
    }
    if (serviceNextKm.trim()) {
      const nextKm = parseNonNegativeInt(serviceNextKm);
      if (nextKm === null) {
        setFormError('Quilometragem da próxima revisão deve ser um número inteiro.');
        return;
      }
      payload.nextServiceKm = nextKm;
    }

    setSubmittingService(true);
    try {
      await mutateApiJson(`/api/v1/me/garage/${encodeURIComponent(activeVehicle.id)}/services`, {
        method: 'POST',
        body: payload,
      });
      setServiceDescription('');
      setServiceCost('');
      setServiceOdometer('');
      setServiceNextDate('');
      setServiceNextKm('');
      await invalidateGarageData(activeVehicle.id);
      notify({ title: 'Manutenção registrada', tone: 'success' });
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Falha ao salvar manutenção.');
    } finally {
      setSubmittingService(false);
    }
  }

  async function handleCreateRefuel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeVehicle) return;
    setFormError(null);

    const odometerKm = parseNonNegativeInt(refuelOdometer);
    const quantity = parseFlexibleDecimal(refuelQuantity, 3);
    const unitPriceBrl = parseFlexibleDecimal(refuelUnitPrice, 3);
    const totalCostBrl = refuelTotalCost.trim()
      ? parseFlexibleDecimal(refuelTotalCost, 2)
      : undefined;

    if (odometerKm === null) {
      setFormError('Informe a quilometragem do odômetro no abastecimento.');
      return;
    }
    if (!quantity) {
      setFormError('Informe a quantidade válida (ex.: 42,5).');
      return;
    }
    if (!unitPriceBrl) {
      setFormError('Informe o preço unitário válido (ex.: 5,89).');
      return;
    }
    if (refuelTotalCost.trim() && !totalCostBrl) {
      setFormError('Valor total inválido (ex.: 250,33).');
      return;
    }

    const payload: Record<string, unknown> = {
      refuelDate,
      odometerKm,
      fuelType: refuelFuelType.trim() || 'Gasolina',
      quantity,
      quantityUnit: refuelUnit,
      unitPriceBrl,
      fullTank: refuelFullTank,
    };
    if (totalCostBrl) {
      payload.totalCostBrl = totalCostBrl;
    }

    setSubmittingRefuel(true);
    try {
      await mutateApiJson(`/api/v1/me/garage/${encodeURIComponent(activeVehicle.id)}/refuels`, {
        method: 'POST',
        body: payload,
      });
      setRefuelQuantity('');
      setRefuelUnitPrice('');
      setRefuelTotalCost('');
      setRefuelOdometer('');
      await invalidateGarageData(activeVehicle.id);
      notify({ title: 'Abastecimento registrado', tone: 'success' });
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Falha ao salvar abastecimento.');
    } finally {
      setSubmittingRefuel(false);
    }
  }

  async function handleCreateExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeVehicle) return;
    setFormError(null);

    const amountBrl = parseFlexibleDecimal(expenseAmount, 2);
    if (!amountBrl) {
      setFormError('Informe um valor válido em reais (ex.: 180,00).');
      return;
    }

    const payload: Record<string, unknown> = {
      expenseDate,
      category: expenseCategory,
      amountBrl,
    };
    if (expenseDescription.trim()) {
      payload.description = expenseDescription.trim();
    }

    setSubmittingExpense(true);
    try {
      await mutateApiJson(`/api/v1/me/garage/${encodeURIComponent(activeVehicle.id)}/expenses`, {
        method: 'POST',
        body: payload,
      });
      setExpenseDescription('');
      setExpenseAmount('');
      await invalidateGarageData(activeVehicle.id);
      notify({ title: 'Despesa registrada', tone: 'success' });
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Falha ao salvar despesa.');
    } finally {
      setSubmittingExpense(false);
    }
  }

  async function handleCreateOdometer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeVehicle) return;
    setFormError(null);

    const odometerKm = parseNonNegativeInt(odometerValue);
    if (odometerKm === null) {
      setFormError('Informe uma quilometragem inteira válida.');
      return;
    }

    setSubmittingOdometer(true);
    try {
      await mutateApiJson(`/api/v1/me/garage/${encodeURIComponent(activeVehicle.id)}/odometer`, {
        method: 'POST',
        body: {
          recordedDate: odometerDate,
          odometerKm,
          source: odometerSource,
        },
      });
      setOdometerValue('');
      await invalidateGarageData(activeVehicle.id);
      notify({ title: 'Quilometragem atualizada', tone: 'success' });
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Falha ao registrar quilometragem.');
    } finally {
      setSubmittingOdometer(false);
    }
  }

  async function handleDeleteEntry(
    resource: 'services' | 'refuels' | 'expenses',
    entryId: string,
  ) {
    if (!activeVehicle) return;
    setDeletingEntryId(entryId);
    setFormError(null);
    try {
      await mutateApiJson(
        `/api/v1/me/garage/${encodeURIComponent(activeVehicle.id)}/${resource}/${encodeURIComponent(entryId)}`,
        { method: 'DELETE' },
      );
      await invalidateGarageData(activeVehicle.id);
      notify({ title: 'Registro excluído', tone: 'neutral' });
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Falha ao excluir registro.');
    } finally {
      setDeletingEntryId(null);
    }
  }

  // ============================================================================
  // VISITOR MODE (Unauthenticated)
  // ============================================================================
  if (!authenticated && !authLoading) {
    const showcaseAsset = demo3dActive ? getGateG8ShowcaseAsset(selectedDemoAssetId) : null;

    return (
      <div className="space-y-5">
        {initialAuthError === 'oauth_cancelled' && !authBannerDismissed ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-rpm-warning/35 bg-rpm-warning-surface px-4 py-3 text-xs text-rpm-warning-text"
          >
            <span>
              Login com Google cancelado. Você pode tentar novamente ou entrar com e-mail e senha.
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAuthBannerDismissed(true)}
            >
              Dispensar
            </Button>
          </div>
        ) : null}

        {/* Full-Width Cinematic Ruby Studio Stage */}
        <GarageStageFrame
          vehicleTitle={null}
          asset3d={showcaseAsset}
          isDemoMode={demo3dActive}
          demoAssets={homologated3dAssets}
          onSelectDemoAsset={setSelectedDemoAssetId}
          onRequestDemo3d={() => setDemo3dActive(true)}
          onExitDemo3d={() => {
            setDemo3dActive(false);
            setSelectedDemoAssetId(getGateG8ShowcaseAsset().assetId);
          }}
          onRequestAddVehicle={() => openAuthDialog('login')}
          addVehicleLabel="Entrar para vincular veículo"
        />

        {/* Calm Architectural KPI Strip + Private Visitor Bar (zero stacked grey boxes) */}
        <section
          aria-label="Indicadores e acesso da garagem pessoal"
          className="relative overflow-hidden rounded-[16px] border border-white/[0.08] bg-rpm-surface/85"
        >
          <div aria-hidden="true" className="rpm-hero-rim" />
          <div className="grid grid-cols-1 divide-y divide-white/[0.06] md:grid-cols-3 md:divide-x md:divide-y-0">
            <div className="p-5 space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-secondary">
                Valor FIPE do veículo
              </div>
              <div className="font-mono text-2xl font-medium tracking-[-0.03em] text-rpm-muted tabular-nums">
                —
              </div>
              <p className="text-[11px] text-rpm-muted">
                Vinculado à versão real na sua conta
              </p>
            </div>
            <div className="p-5 space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-secondary">
                Quilometragem registrada
              </div>
              <div className="flex items-baseline gap-1.5 font-mono text-2xl font-medium tracking-[-0.03em] text-rpm-muted tabular-nums">
                <span>—</span>
                <span className="text-xs font-normal text-rpm-muted">km</span>
              </div>
              <p className="text-[11px] text-rpm-muted">
                Sem registros pessoais nesta sessão
              </p>
            </div>
            <div className="p-5 space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-secondary">
                Consumo médio real
              </div>
              <div className="font-mono text-2xl font-medium tracking-[-0.03em] text-rpm-muted tabular-nums">
                —
              </div>
              <p className="text-[11px] text-rpm-muted">
                Calculado por combustível nos abastecimentos
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <Badge variant="outline">Visitante</Badge>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-rpm-verified-text">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Sem placa, Renavam ou CPF</span>
              </span>
              <span className="hidden xl:inline text-xs text-rpm-secondary">
                Sua garagem pessoal é isolada por conta.
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => openAuthDialog('login')}
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Entrar para vincular veículo
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openAuthDialog('register')}
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Criar conta
              </Button>
              <ButtonLink href="/simuladores" variant="ghost" size="sm">
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                Abrir simuladores
              </ButtonLink>
            </div>
          </div>
        </section>

        <Card variant="open" className="space-y-4">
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
              <TabsTrigger value="odometro">
                <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
                Odômetro
              </TabsTrigger>
              <TabsTrigger value="favoritos">
                <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                Favoritos
              </TabsTrigger>
              <TabsTrigger value="comparacoes">
                <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                Comparações
              </TabsTrigger>
              <TabsTrigger value="simulacoes">
                <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                Simulações
              </TabsTrigger>
            </TabsList>

            {VISITOR_TABS.map((tab) => (
              <TabsContent key={tab.key} value={tab.key}>
                <EmptyState
                  compact
                  eyebrow="Garagem pessoal · Conta opcional"
                  title={tab.emptyTitle}
                  description={tab.emptyDescription}
                  action={
                    <Button variant="primary" size="sm" onClick={() => openAuthDialog('login')}>
                      <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                      Entrar ou criar conta
                    </Button>
                  }
                />
              </TabsContent>
            ))}
          </Tabs>
        </Card>
      </div>
    );
  }

  // ============================================================================
  // LOADING SKELETON (initial session or garage list load)
  // ============================================================================
  if (authLoading || garageListQuery.isLoading) {
    return (
      <div role="status" aria-label="Carregando sua garagem pessoal" className="space-y-5">
        <Skeleton className="h-[460px] w-full rounded-[18px]" />
        <Skeleton className="h-[140px] w-full rounded-[16px]" />
        <Skeleton className="h-[220px] w-full rounded-[16px]" />
      </div>
    );
  }

  // ============================================================================
  // AUTHENTICATED PERSONAL GARAGE MODE
  // ============================================================================
  const primaryFuelAverage = activeVehicle?.metrics.fuelAverages[0] ?? null;
  const secondaryFuelAverages = activeVehicle?.metrics.fuelAverages.slice(1) ?? [];
  const nextAlert = activeVehicle?.metrics.nextServiceAlert ?? null;
  const effectiveStageAsset =
    demo3dActive && !activeVehicle
      ? getGateG8ShowcaseAsset(selectedDemoAssetId)
      : (activeVehicle?.asset3d ?? null);

  return (
    <div className="space-y-5">
      {garageListQuery.isError ? (
        <ErrorState
          title="Não foi possível carregar sua garagem"
          message={
            garageListQuery.error instanceof Error
              ? garageListQuery.error.message
              : 'Erro temporário ao consultar seus veículos.'
          }
          onRetry={() => void garageListQuery.refetch()}
        />
      ) : null}

      {/* Vehicle Switcher Strip + Add Vehicle CTA (clean open hairline bar) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <SectionEyebrow className="mr-1">Seus veículos ({vehicles.length})</SectionEyebrow>
          {vehicles.map((v) => {
            const isSelected = v.id === activeVehicle?.id;
            return (
              <button
                key={v.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setDemo3dActive(false);
                  setSelectedVehicleId(v.id);
                  setFormError(null);
                }}
                className={cn(
                  'inline-flex min-h-[36px] sm:min-h-[34px] items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors duration-[170ms] cursor-pointer',
                  isSelected
                    ? 'border-rpm-ruby-light/50 bg-rpm-ruby/22 text-rpm-text'
                    : 'border-white/[0.08] bg-rpm-surface/85 text-rpm-secondary hover:border-white/[0.18] hover:text-rpm-text',
                )}
              >
                <CarFront className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                <span className="truncate max-w-[180px]">{v.nickname}</span>
                {v.modelYear ? (
                  <span className="font-mono text-[11px] opacity-80">{v.modelYear}</span>
                ) : null}
                {v.asset3d ? (
                  <Badge variant="verified" className="px-1.5 py-0 text-[11px]">
                    3D
                  </Badge>
                ) : null}
              </button>
            );
          })}
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            resetAddVehicleForm();
            setAddDialogOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Adicionar veículo
        </Button>
      </div>

      {/* Full-Width Cinematic Ruby Studio Stage */}
      <GarageStageFrame
        vehicleTitle={activeVehicle?.nickname ?? null}
        versionSubtitle={activeVehicle ? formatCatalogSubtitle(activeVehicle) : null}
        photoUrl={activeVehicle?.catalogVehicle?.photoUrl ?? null}
        photoAttribution={activeVehicle?.catalogVehicle?.photoAttribution ?? null}
        asset3d={effectiveStageAsset}
        isDemoMode={demo3dActive && !activeVehicle}
        demoAssets={homologated3dAssets}
        onSelectDemoAsset={setSelectedDemoAssetId}
        onRequestDemo3d={!activeVehicle ? () => setDemo3dActive(true) : undefined}
        onExitDemo3d={
          demo3dActive && !activeVehicle
            ? () => {
                setDemo3dActive(false);
                setSelectedDemoAssetId(getGateG8ShowcaseAsset().assetId);
              }
            : undefined
        }
        onRequestAddVehicle={
          !activeVehicle
            ? () => {
                resetAddVehicleForm();
                setAddDialogOpen(true);
              }
            : undefined
        }
        addVehicleLabel="Adicionar meu primeiro veículo"
      />

      {/* Architectural Live KPI Telemetry Strip + Contextual Actions */}
      <section
        aria-label="Indicadores do veículo na garagem"
        className="relative overflow-hidden rounded-[16px] border border-white/[0.08] bg-rpm-surface/85"
      >
        <div aria-hidden="true" className="rpm-hero-rim" />

        <div className="grid grid-cols-1 divide-y divide-white/[0.06] md:grid-cols-3 md:divide-x md:divide-y-0">
          <div className="p-5 space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-secondary">
              Valor FIPE do veículo
            </div>
            <div className="font-mono text-2xl sm:text-[26px] font-medium tracking-[-0.03em] text-rpm-text tabular-nums leading-tight">
              {activeVehicle?.latestFipePriceBrl
                ? formatBrlDisplay(activeVehicle.latestFipePriceBrl)
                : '—'}
            </div>
            <p className="text-[11px] text-rpm-muted">
              {activeVehicle?.latestFipeReferenceMonth
                ? `Referência FIPE ${activeVehicle.latestFipeReferenceMonth}`
                : activeVehicle
                  ? 'Sem cotação FIPE vinculada a este veículo'
                  : 'Adicione um veículo vinculado ao catálogo'}
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-secondary">
              Quilometragem registrada
            </div>
            <div className="flex items-baseline gap-1.5 font-mono text-2xl sm:text-[26px] font-medium tracking-[-0.03em] text-rpm-text tabular-nums leading-tight">
              <span>{formatKmNumber(activeVehicle?.currentOdometerKm) ?? '—'}</span>
              <span className="text-xs font-normal text-rpm-secondary">km</span>
            </div>
            <p className="text-[11px] text-rpm-muted">
              {odometerHistory[0]
                ? `Última leitura em ${formatIsoDatePtBr(odometerHistory[0].recordedDate)}`
                : activeVehicle
                  ? 'Atualize na aba Odômetro ou em revisões'
                  : 'Nenhum registro pessoal ainda'}
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-secondary">
              Consumo médio real
            </div>
            <div className="flex items-baseline gap-1.5 font-mono text-2xl sm:text-[26px] font-medium tracking-[-0.03em] text-rpm-text tabular-nums leading-tight">
              <span>
                {primaryFuelAverage ? primaryFuelAverage.averageValue.replace('.', ',') : '—'}
              </span>
              {primaryFuelAverage?.unit ? (
                <span className="text-xs font-normal text-rpm-secondary">
                  {primaryFuelAverage.unit}
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-rpm-muted">
              {primaryFuelAverage
                ? `${primaryFuelAverage.fuelType} · ${primaryFuelAverage.sampleIntervals} ${
                    primaryFuelAverage.sampleIntervals === 1 ? 'intervalo' : 'intervalos'
                  } (${formatKmNumber(primaryFuelAverage.totalDistanceKm)} km)${
                    secondaryFuelAverages.length > 0
                      ? ` · +${secondaryFuelAverages.length} combustível`
                      : ''
                  }`
                : activeVehicle
                  ? 'Requer ao menos 2 abastecimentos de tanque cheio'
                  : 'Calculado por combustível a partir dos seus abastecimentos'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <SectionEyebrow>Ações rápidas</SectionEyebrow>
            <Badge variant="verified">Conta ativa</Badge>
          </div>

          {activeVehicle ? (
            <div className="flex flex-wrap items-center gap-2">
              <ButtonLink
                href={
                  activeVehicle.versionId
                    ? `/simuladores?v=${encodeURIComponent(activeVehicle.versionId)}`
                    : '/simuladores'
                }
                variant="secondary"
                size="sm"
              >
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                Simular custos
              </ButtonLink>

              {activeVehicle.versionId ? (
                <ButtonLink
                  href={`/explorar/${encodeURIComponent(activeVehicle.versionId)}`}
                  variant="ghost"
                  size="sm"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Ver ficha
                </ButtonLink>
              ) : null}

              <Button
                variant="danger"
                size="sm"
                onClick={() => setDeleteDialogOpen(true)}
                aria-label={`Remover veículo ${activeVehicle.nickname}`}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Remover veículo
              </Button>
            </div>
          ) : (
            <p className="text-xs text-rpm-secondary leading-relaxed">
              Vincule seu veículo ao catálogo real para liberar FIPE automática, simuladores
              pré-preenchidos e histórico completo.
            </p>
          )}
        </div>
      </section>

      {/* Bottom Interactive Personal & Vehicle CRUD Tabs (open editorial layout) */}
      <Card variant="open" className="space-y-4">
        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[11px] border border-rpm-error/35 bg-rpm-danger-well px-3.5 py-2.5 text-xs text-rpm-error-text"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rpm-error" aria-hidden="true" />
            <span className="flex-1">{formError}</span>
            <button
              type="button"
              aria-label="Fechar aviso de erro"
              onClick={() => setFormError(null)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-[7px] text-rpm-secondary hover:bg-white/[0.06] hover:text-rpm-text cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <Tabs
          value={activeTab}
          onValueChange={(v) => {
            setFormError(null);
            setActiveTab(v as GarageTabKey);
          }}
        >
          <TabsList aria-label="Registros da minha garagem">
            <TabsTrigger value="resumo">
              <CarFront className="h-3.5 w-3.5" aria-hidden="true" />
              Resumo
            </TabsTrigger>
            <TabsTrigger value="manutencao">
              <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
              Manutenção {activeVehicle ? `(${activeVehicle.metrics.servicesCount})` : ''}
            </TabsTrigger>
            <TabsTrigger value="abastecimentos">
              <Fuel className="h-3.5 w-3.5" aria-hidden="true" />
              Abastecimentos {activeVehicle ? `(${activeVehicle.metrics.refuelsCount})` : ''}
            </TabsTrigger>
            <TabsTrigger value="despesas">
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              Despesas {activeVehicle ? `(${activeVehicle.metrics.expensesCount})` : ''}
            </TabsTrigger>
            <TabsTrigger value="odometro">
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              Odômetro
            </TabsTrigger>
            <TabsTrigger value="favoritos">
              <Heart className="h-3.5 w-3.5" aria-hidden="true" />
              Favoritos
            </TabsTrigger>
            <TabsTrigger value="comparacoes">
              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              Comparações
            </TabsTrigger>
            <TabsTrigger value="simulacoes">
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              Simulações
            </TabsTrigger>
          </TabsList>

          {!activeVehicle ? (
            <>
              {(['resumo', 'manutencao', 'abastecimentos', 'despesas', 'odometro'] as const).map(
                (tabKey) => (
                  <TabsContent key={tabKey} value={tabKey}>
                    <EmptyState
                      compact
                      eyebrow="Garagem vazia"
                      title="Adicione seu primeiro veículo"
                      description="Vincule uma versão do catálogo real ou crie um registro personalizado sem placa, Renavam ou CPF."
                      action={
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            resetAddVehicleForm();
                            setAddDialogOpen(true);
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Adicionar veículo
                        </Button>
                      }
                    />
                  </TabsContent>
                ),
              )}
            </>
          ) : (
            <>
              {/* TAB 1: RESUMO */}
              <TabsContent value="resumo" className="space-y-5">
                <div className="grid grid-cols-1 divide-y divide-white/[0.06] border-y border-white/[0.07] sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
                  <div className="py-3.5 lg:px-5 lg:first:pl-0 lg:last:pr-0 space-y-1">
                    <span className="text-[11px] text-rpm-secondary">Data de aquisição</span>
                    <p className="font-mono text-sm font-medium text-rpm-text tabular-nums">
                      {formatIsoDatePtBr(activeVehicle.purchaseDate)}
                    </p>
                  </div>
                  <div className="py-3.5 lg:px-5 lg:first:pl-0 lg:last:pr-0 space-y-1">
                    <span className="text-[11px] text-rpm-secondary">Valor de compra</span>
                    <p className="font-mono text-sm font-medium text-rpm-text tabular-nums">
                      {activeVehicle.purchasePriceBrl
                        ? formatBrlDisplay(activeVehicle.purchasePriceBrl)
                        : '—'}
                    </p>
                  </div>
                  <div className="py-3.5 lg:px-5 lg:first:pl-0 lg:last:pr-0 space-y-1">
                    <span className="text-[11px] text-rpm-secondary">Gasto total registrado</span>
                    <p className="font-mono text-sm font-medium text-rpm-text tabular-nums">
                      {formatBrlDisplay(activeVehicle.metrics.totalTrackedSpendBrl)}
                    </p>
                  </div>
                  <div className="py-3.5 lg:px-5 lg:first:pl-0 lg:last:pr-0 space-y-1">
                    <span className="text-[11px] text-rpm-secondary">Cobertura 3D (Gate G8)</span>
                    <p className="text-xs font-medium text-rpm-text">
                      {activeVehicle.asset3d
                        ? `${activeVehicle.asset3d.author} · ${activeVehicle.asset3d.licenseId}`
                        : 'Modo fotográfico'}
                    </p>
                  </div>
                </div>

                {/* Spend Breakdown (.rpm-spec-row hairline list) */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="space-y-1">
                    <SectionEyebrow className="mb-2">Custos consolidados</SectionEyebrow>
                    <div className="rpm-spec-row">
                      <span className="text-xs text-rpm-secondary">Manutenção</span>
                      <span className="font-mono text-sm font-medium text-rpm-text tabular-nums">
                        {formatBrlDisplay(activeVehicle.metrics.totalServicesCostBrl)}
                      </span>
                    </div>
                    <div className="rpm-spec-row">
                      <span className="text-xs text-rpm-secondary">Abastecimentos</span>
                      <span className="font-mono text-sm font-medium text-rpm-text tabular-nums">
                        {formatBrlDisplay(activeVehicle.metrics.totalRefuelsCostBrl)}
                      </span>
                    </div>
                    <div className="rpm-spec-row">
                      <span className="text-xs text-rpm-secondary">Despesas fixas/gerais</span>
                      <span className="font-mono text-sm font-medium text-rpm-text tabular-nums">
                        {formatBrlDisplay(activeVehicle.metrics.totalExpensesCostBrl)}
                      </span>
                    </div>
                  </div>

                  {/* Separated Fuel Averages Breakdown */}
                  {activeVehicle.metrics.fuelAverages.length > 0 ? (
                    <div className="space-y-1">
                      <SectionEyebrow className="mb-2">
                        Consumo médio real separado por combustível
                      </SectionEyebrow>
                      {activeVehicle.metrics.fuelAverages.map((avg) => (
                        <div key={`${avg.fuelType}-${avg.unit}`} className="rpm-spec-row">
                          <div>
                            <p className="text-xs font-medium text-rpm-text">{avg.fuelType}</p>
                            <p className="text-[11px] text-rpm-muted">
                              {avg.sampleIntervals}{' '}
                              {avg.sampleIntervals === 1 ? 'trecho' : 'trechos'} ·{' '}
                              {formatKmNumber(avg.totalDistanceKm)} km
                            </p>
                          </div>
                          <span className="font-mono text-sm font-medium text-rpm-verified tabular-nums">
                            {avg.averageValue.replace('.', ',')} {avg.unit}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* Next Service Alert */}
                {nextAlert ? (
                  <div className="rounded-[14px] border border-rpm-warning/30 bg-rpm-warning-surface p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <CalendarClock
                        className="mt-0.5 h-4 w-4 shrink-0 text-rpm-warning"
                        aria-hidden="true"
                      />
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-rpm-text">
                          Próxima revisão agendada
                        </p>
                        <p className="text-xs text-rpm-warning-text">
                          {nextAlert.serviceDescription}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                      {nextAlert.nextServiceDate ? (
                        <Badge variant="warning">
                          Data: {formatIsoDatePtBr(nextAlert.nextServiceDate)}
                        </Badge>
                      ) : null}
                      {nextAlert.nextServiceKm !== null ? (
                        <Badge variant="outline">
                          Meta: {formatKmNumber(nextAlert.nextServiceKm)} km
                        </Badge>
                      ) : null}
                      {nextAlert.remainingKm !== null ? (
                        <Badge variant={nextAlert.remainingKm <= 1000 ? 'error' : 'verified'}>
                          {nextAlert.remainingKm <= 0
                            ? `Atrasada (${formatKmNumber(Math.abs(nextAlert.remainingKm))} km)`
                            : `Restam ${formatKmNumber(nextAlert.remainingKm)} km`}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {activeVehicle.notes ? (
                  <div className="border-t border-white/[0.06] pt-4 space-y-1.5">
                    <SectionEyebrow>Observações pessoais</SectionEyebrow>
                    <p className="text-xs text-rpm-label leading-relaxed whitespace-pre-line">
                      {activeVehicle.notes}
                    </p>
                  </div>
                ) : null}
              </TabsContent>

              {/* TAB 2: MANUTENÇÃO */}
              <TabsContent value="manutencao" className="space-y-4">
                <form
                  onSubmit={handleCreateService}
                  className="rounded-[13px] border border-white/[0.08] bg-rpm-inset p-4 space-y-3.5"
                >
                  <SectionEyebrow>Registrar manutenção ou revisão</SectionEyebrow>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1">
                      <label htmlFor="svc-date" className="block text-[11px] text-rpm-secondary">
                        Data *
                      </label>
                      <input
                        id="svc-date"
                        type="date"
                        required
                        value={serviceDate}
                        onChange={(e) => setServiceDate(e.target.value)}
                        className="rpm-input px-3 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="svc-category" className="block text-[11px] text-rpm-secondary">
                        Categoria *
                      </label>
                      <select
                        id="svc-category"
                        value={serviceCategory}
                        onChange={(e) => setServiceCategory(e.target.value)}
                        className="rpm-input px-3 text-xs"
                      >
                        {SERVICE_CATEGORY_SUGGESTIONS.map((cat) => (
                          <option key={cat} value={cat} className="bg-rpm-input text-rpm-text">
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="svc-cost" className="block text-[11px] text-rpm-secondary">
                        Custo (R$) *
                      </label>
                      <input
                        id="svc-cost"
                        type="text"
                        inputMode="decimal"
                        required
                        value={serviceCost}
                        onChange={(e) => setServiceCost(e.target.value)}
                        placeholder="450,00"
                        className="rpm-input px-3 font-mono text-xs tabular-nums"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="svc-km" className="block text-[11px] text-rpm-secondary">
                        Odômetro (km)
                      </label>
                      <input
                        id="svc-km"
                        type="text"
                        inputMode="numeric"
                        value={serviceOdometer}
                        onChange={(e) => setServiceOdometer(e.target.value)}
                        placeholder="50000"
                        className="rpm-input px-3 font-mono text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1 sm:col-span-1">
                      <label htmlFor="svc-desc" className="block text-[11px] text-rpm-secondary">
                        Descrição *
                      </label>
                      <input
                        id="svc-desc"
                        type="text"
                        required
                        maxLength={400}
                        value={serviceDescription}
                        onChange={(e) => setServiceDescription(e.target.value)}
                        placeholder="Troca de óleo 5W30 + filtro de óleo"
                        className="rpm-input px-3 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="svc-next-date"
                        className="block text-[11px] text-rpm-secondary"
                      >
                        Próxima revisão (data)
                      </label>
                      <input
                        id="svc-next-date"
                        type="date"
                        value={serviceNextDate}
                        onChange={(e) => setServiceNextDate(e.target.value)}
                        className="rpm-input px-3 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="svc-next-km" className="block text-[11px] text-rpm-secondary">
                        Próxima revisão (km)
                      </label>
                      <input
                        id="svc-next-km"
                        type="text"
                        inputMode="numeric"
                        value={serviceNextKm}
                        onChange={(e) => setServiceNextKm(e.target.value)}
                        placeholder="60000"
                        className="rpm-input px-3 font-mono text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" size="sm" loading={submittingService}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Registrar manutenção
                    </Button>
                  </div>
                </form>

                {services.length === 0 ? (
                  <EmptyState
                    compact
                    title="Nenhuma manutenção registrada para este veículo"
                    description="Use o formulário acima para registrar revisões, trocas de óleo, peças e alertas."
                  />
                ) : (
                  <ul className="divide-y divide-white/[0.06] border-t border-white/[0.07]" role="list">
                    {services.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="ruby">{item.category}</Badge>
                            <span className="font-mono text-[11px] text-rpm-secondary tabular-nums">
                              {formatIsoDatePtBr(item.serviceDate)}
                            </span>
                            {item.odometerKm !== null ? (
                              <span className="font-mono text-[11px] text-rpm-muted tabular-nums">
                                · {formatKmNumber(item.odometerKm)} km
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs font-medium text-rpm-text">{item.description}</p>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-mono text-sm font-semibold text-rpm-text tabular-nums">
                            {formatBrlDisplay(item.costBrl)}
                          </span>
                          <button
                            type="button"
                            disabled={deletingEntryId === item.id}
                            aria-label={`Excluir manutenção ${item.description}`}
                            onClick={() => void handleDeleteEntry('services', item.id)}
                            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-[8px] border border-white/[0.08] text-rpm-secondary transition-colors duration-[150ms] hover:border-rpm-error/45 hover:bg-rpm-danger-surface hover:text-rpm-error-text disabled:opacity-45 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>

              {/* TAB 3: ABASTECIMENTOS */}
              <TabsContent value="abastecimentos" className="space-y-4">
                <form
                  onSubmit={handleCreateRefuel}
                  className="rounded-[13px] border border-white/[0.08] bg-rpm-inset p-4 space-y-3.5"
                >
                  <SectionEyebrow>Registrar abastecimento ou recarga</SectionEyebrow>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1">
                      <label htmlFor="ref-date" className="block text-[11px] text-rpm-secondary">
                        Data *
                      </label>
                      <input
                        id="ref-date"
                        type="date"
                        required
                        value={refuelDate}
                        onChange={(e) => setRefuelDate(e.target.value)}
                        className="rpm-input px-3 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="ref-km" className="block text-[11px] text-rpm-secondary">
                        Odômetro (km) *
                      </label>
                      <input
                        id="ref-km"
                        type="text"
                        inputMode="numeric"
                        required
                        value={refuelOdometer}
                        onChange={(e) => setRefuelOdometer(e.target.value)}
                        placeholder="50420"
                        className="rpm-input px-3 font-mono text-xs tabular-nums"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="ref-fuel" className="block text-[11px] text-rpm-secondary">
                        Combustível *
                      </label>
                      <select
                        id="ref-fuel"
                        value={refuelFuelType}
                        onChange={(e) => {
                          const next = e.target.value;
                          setRefuelFuelType(next);
                          if (next === 'Energia elétrica') {
                            setRefuelUnit('kWh');
                          } else if (refuelUnit === 'kWh') {
                            setRefuelUnit('L');
                          }
                        }}
                        className="rpm-input px-3 text-xs"
                      >
                        {FUEL_TYPE_OPTIONS.map((fuel) => (
                          <option key={fuel} value={fuel} className="bg-rpm-input text-rpm-text">
                            {fuel}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="ref-unit" className="block text-[11px] text-rpm-secondary">
                        Unidade *
                      </label>
                      <select
                        id="ref-unit"
                        value={refuelUnit}
                        onChange={(e) => setRefuelUnit(e.target.value as GarageQuantityUnit)}
                        className="rpm-input px-3 text-xs"
                      >
                        <option value="L" className="bg-rpm-input text-rpm-text">
                          Litros (L)
                        </option>
                        <option value="kWh" className="bg-rpm-input text-rpm-text">
                          Quilowatt-hora (kWh)
                        </option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <label htmlFor="ref-qty" className="block text-[11px] text-rpm-secondary">
                        Quantidade ({refuelUnit}) *
                      </label>
                      <input
                        id="ref-qty"
                        type="text"
                        inputMode="decimal"
                        required
                        value={refuelQuantity}
                        onChange={(e) => setRefuelQuantity(e.target.value)}
                        placeholder="42,5"
                        className="rpm-input px-3 font-mono text-xs tabular-nums"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="ref-unit-price"
                        className="block text-[11px] text-rpm-secondary"
                      >
                        Preço unitário (R$/{refuelUnit}) *
                      </label>
                      <input
                        id="ref-unit-price"
                        type="text"
                        inputMode="decimal"
                        required
                        value={refuelUnitPrice}
                        onChange={(e) => setRefuelUnitPrice(e.target.value)}
                        placeholder="5,89"
                        className="rpm-input px-3 font-mono text-xs tabular-nums"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="ref-total" className="block text-[11px] text-rpm-secondary">
                        Total pago (R$ · opcional)
                      </label>
                      <input
                        id="ref-total"
                        type="text"
                        inputMode="decimal"
                        value={refuelTotalCost}
                        onChange={(e) => setRefuelTotalCost(e.target.value)}
                        placeholder="Calculado automaticamente"
                        className="rpm-input px-3 font-mono text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <label className="inline-flex min-h-[36px] items-center gap-2 text-xs text-rpm-label cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={refuelFullTank}
                        onChange={(e) => setRefuelFullTank(e.target.checked)}
                        className="h-4 w-4 accent-rpm-ruby"
                      />
                      <span>Tanque cheio / carga completa (usado no cálculo do consumo médio)</span>
                    </label>

                    <Button type="submit" variant="primary" size="sm" loading={submittingRefuel}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Registrar abastecimento
                    </Button>
                  </div>
                </form>

                {refuels.length === 0 ? (
                  <EmptyState
                    compact
                    title="Nenhum abastecimento registrado"
                    description="Adicione abastecimentos de tanque cheio para calcular seu consumo médio real separado por combustível."
                  />
                ) : (
                  <ul className="divide-y divide-white/[0.06] border-t border-white/[0.07]" role="list">
                    {refuels.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline">{item.fuelType}</Badge>
                            {item.fullTank ? <Badge variant="verified">Tanque cheio</Badge> : null}
                            <span className="font-mono text-[11px] text-rpm-secondary tabular-nums">
                              {formatIsoDatePtBr(item.refuelDate)} ·{' '}
                              {formatKmNumber(item.odometerKm)} km
                            </span>
                          </div>
                          <p className="font-mono text-xs text-rpm-label tabular-nums">
                            {item.quantity.replace('.', ',')} {item.quantityUnit} ×{' '}
                            {formatBrlDisplay(item.unitPriceBrl)}/{item.quantityUnit}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-mono text-sm font-semibold text-rpm-text tabular-nums">
                            {formatBrlDisplay(item.totalCostBrl)}
                          </span>
                          <button
                            type="button"
                            disabled={deletingEntryId === item.id}
                            aria-label={`Excluir abastecimento de ${formatIsoDatePtBr(item.refuelDate)}`}
                            onClick={() => void handleDeleteEntry('refuels', item.id)}
                            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-[8px] border border-white/[0.08] text-rpm-secondary transition-colors duration-[150ms] hover:border-rpm-error/45 hover:bg-rpm-danger-surface hover:text-rpm-error-text disabled:opacity-45 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>

              {/* TAB 4: DESPESAS */}
              <TabsContent value="despesas" className="space-y-4">
                <form
                  onSubmit={handleCreateExpense}
                  className="rounded-[13px] border border-white/[0.08] bg-rpm-inset p-4 space-y-3.5"
                >
                  <SectionEyebrow>Registrar despesa do veículo</SectionEyebrow>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1">
                      <label htmlFor="exp-date" className="block text-[11px] text-rpm-secondary">
                        Data *
                      </label>
                      <input
                        id="exp-date"
                        type="date"
                        required
                        value={expenseDate}
                        onChange={(e) => setExpenseDate(e.target.value)}
                        className="rpm-input px-3 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="exp-cat" className="block text-[11px] text-rpm-secondary">
                        Categoria *
                      </label>
                      <select
                        id="exp-cat"
                        value={expenseCategory}
                        onChange={(e) =>
                          setExpenseCategory(e.target.value as GarageExpenseCategory)
                        }
                        className="rpm-input px-3 text-xs"
                      >
                        {(
                          Object.entries(EXPENSE_CATEGORY_LABELS) as [
                            GarageExpenseCategory,
                            string,
                          ][]
                        ).map(([value, label]) => (
                          <option key={value} value={value} className="bg-rpm-input text-rpm-text">
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="exp-amount" className="block text-[11px] text-rpm-secondary">
                        Valor (R$) *
                      </label>
                      <input
                        id="exp-amount"
                        type="text"
                        inputMode="decimal"
                        required
                        value={expenseAmount}
                        onChange={(e) => setExpenseAmount(e.target.value)}
                        placeholder="1850,00"
                        className="rpm-input px-3 font-mono text-xs tabular-nums"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="exp-desc" className="block text-[11px] text-rpm-secondary">
                        Descrição
                      </label>
                      <input
                        id="exp-desc"
                        type="text"
                        maxLength={400}
                        value={expenseDescription}
                        onChange={(e) => setExpenseDescription(e.target.value)}
                        placeholder="Apólice anual ou parcela"
                        className="rpm-input px-3 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" size="sm" loading={submittingExpense}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Registrar despesa
                    </Button>
                  </div>
                </form>

                {expenses.length === 0 ? (
                  <EmptyState
                    compact
                    title="Nenhuma despesa registrada"
                    description="Acompanhe seguro, IPVA, licenciamento, estacionamento, pedágios e lavagens."
                  />
                ) : (
                  <ul className="divide-y divide-white/[0.06] border-t border-white/[0.07]" role="list">
                    {expenses.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline">
                              {EXPENSE_CATEGORY_LABELS[item.category]}
                            </Badge>
                            <span className="font-mono text-[11px] text-rpm-secondary tabular-nums">
                              {formatIsoDatePtBr(item.expenseDate)}
                            </span>
                          </div>
                          {item.description ? (
                            <p className="text-xs text-rpm-text">{item.description}</p>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-mono text-sm font-semibold text-rpm-text tabular-nums">
                            {formatBrlDisplay(item.amountBrl)}
                          </span>
                          <button
                            type="button"
                            disabled={deletingEntryId === item.id}
                            aria-label={`Excluir despesa ${EXPENSE_CATEGORY_LABELS[item.category]}`}
                            onClick={() => void handleDeleteEntry('expenses', item.id)}
                            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-[8px] border border-white/[0.08] text-rpm-secondary transition-colors duration-[150ms] hover:border-rpm-error/45 hover:bg-rpm-danger-surface hover:text-rpm-error-text disabled:opacity-45 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>

              {/* TAB 5: ODÔMETRO */}
              <TabsContent value="odometro" className="space-y-4">
                <form
                  onSubmit={handleCreateOdometer}
                  className="rounded-[13px] border border-white/[0.08] bg-rpm-inset p-4 space-y-3.5"
                >
                  <SectionEyebrow>Atualizar quilometragem</SectionEyebrow>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <label htmlFor="odo-date" className="block text-[11px] text-rpm-secondary">
                        Data da leitura *
                      </label>
                      <input
                        id="odo-date"
                        type="date"
                        required
                        value={odometerDate}
                        onChange={(e) => setOdometerDate(e.target.value)}
                        className="rpm-input px-3 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="odo-km" className="block text-[11px] text-rpm-secondary">
                        Quilometragem (km) *
                      </label>
                      <input
                        id="odo-km"
                        type="text"
                        inputMode="numeric"
                        required
                        value={odometerValue}
                        onChange={(e) => setOdometerValue(e.target.value)}
                        placeholder="51200"
                        className="rpm-input px-3 font-mono text-xs tabular-nums"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="odo-source" className="block text-[11px] text-rpm-secondary">
                        Origem
                      </label>
                      <select
                        id="odo-source"
                        value={odometerSource}
                        onChange={(e) =>
                          setOdometerSource(e.target.value as GarageOdometerSource)
                        }
                        className="rpm-input px-3 text-xs"
                      >
                        {(
                          Object.entries(ODOMETER_SOURCE_LABELS) as [GarageOdometerSource, string][]
                        ).map(([value, label]) => (
                          <option key={value} value={value} className="bg-rpm-input text-rpm-text">
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" size="sm" loading={submittingOdometer}>
                      <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
                      Atualizar km
                    </Button>
                  </div>
                </form>

                {odometerHistory.length === 0 ? (
                  <EmptyState
                    compact
                    title="Sem histórico de odômetro"
                    description="Registre sua quilometragem atual para acompanhar alertas de revisão."
                  />
                ) : (
                  <ul className="divide-y divide-white/[0.06] border-t border-white/[0.07]" role="list">
                    {odometerHistory.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 py-3"
                      >
                        <div className="flex items-center gap-2.5">
                          <Badge variant="outline">{ODOMETER_SOURCE_LABELS[item.source]}</Badge>
                          <span className="font-mono text-xs text-rpm-secondary tabular-nums">
                            {formatIsoDatePtBr(item.recordedDate)}
                          </span>
                        </div>
                        <span className="font-mono text-sm font-semibold text-rpm-text tabular-nums">
                          {formatKmNumber(item.odometerKm)} km
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>
            </>
          )}

          {/* TAB 6: FAVORITOS (Account-scoped, lazily fetched on tab activation) */}
          <TabsContent value="favoritos" className="space-y-4">
            {favoritesQuery.isLoading ? (
              <div className="space-y-2" role="status" aria-label="Carregando veículos favoritos">
                <Skeleton className="h-14 w-full rounded-[11px]" />
                <Skeleton className="h-14 w-full rounded-[11px]" />
              </div>
            ) : favoritesQuery.isError ? (
              <ErrorState
                title="Não foi possível carregar seus favoritos"
                message={
                  favoritesQuery.error instanceof Error
                    ? favoritesQuery.error.message
                    : 'Erro temporário ao consultar favoritos.'
                }
                onRetry={() => void favoritesQuery.refetch()}
              />
            ) : favoriteItems.length === 0 ? (
              <EmptyState
                compact
                title="Nenhum veículo favoritado ainda"
                description="Explore o catálogo técnico e salve versões favoritas para consultá-las rapidamente aqui."
                action={
                  <ButtonLink href="/explorar" variant="secondary" size="sm">
                    Explorar catálogo
                  </ButtonLink>
                }
              />
            ) : (
              <ul className="divide-y divide-white/[0.06] border-t border-white/[0.07]" role="list">
                {favoriteItems.map((fav) => (
                  <li
                    key={fav.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <Link
                        href={`/explorar/${encodeURIComponent(fav.versionId)}`}
                        className="truncate block text-xs font-semibold text-rpm-text transition-colors hover:text-rpm-ruby-text"
                      >
                        {fav.vehicle.manufacturer} {fav.vehicle.model}{' '}
                        {fav.vehicle.modelYear ? `(${fav.vehicle.modelYear})` : ''}
                      </Link>
                      <p className="truncate text-[11px] text-rpm-secondary">
                        {fav.vehicle.versionName}
                        {fav.vehicle.fipeCode ? ` · FIPE ${fav.vehicle.fipeCode}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      {fav.vehicle.latestFipePriceBrl ? (
                        <span className="font-mono text-sm font-semibold text-rpm-text tabular-nums">
                          {formatBrlDisplay(fav.vehicle.latestFipePriceBrl)}
                        </span>
                      ) : null}
                      <ButtonLink
                        href={`/explorar/${encodeURIComponent(fav.versionId)}`}
                        variant="ghost"
                        size="sm"
                      >
                        <span>Ver ficha</span>
                        <ArrowRight className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                      </ButtonLink>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>

          {/* TAB 7: COMPARAÇÕES SALVAS (Account-scoped, lazily fetched on tab activation) */}
          <TabsContent value="comparacoes" className="space-y-4">
            {savedComparisonsQuery.isLoading ? (
              <div className="space-y-2" role="status" aria-label="Carregando comparações salvas">
                <Skeleton className="h-14 w-full rounded-[11px]" />
                <Skeleton className="h-14 w-full rounded-[11px]" />
              </div>
            ) : savedComparisonsQuery.isError ? (
              <ErrorState
                title="Não foi possível carregar comparações salvas"
                message={
                  savedComparisonsQuery.error instanceof Error
                    ? savedComparisonsQuery.error.message
                    : 'Erro temporário ao consultar comparações.'
                }
                onRetry={() => void savedComparisonsQuery.refetch()}
              />
            ) : savedComparisonItems.length === 0 ? (
              <EmptyState
                compact
                title="Nenhuma comparação salva ainda"
                description="Compare de 2 a 4 versões reais no Comparador e salve suas análises para retomá-las aqui."
                action={
                  <ButtonLink href="/comparar" variant="secondary" size="sm">
                    Abrir comparador
                  </ButtonLink>
                }
              />
            ) : (
              <ul className="divide-y divide-white/[0.06] border-t border-white/[0.07]" role="list">
                {savedComparisonItems.map((cmp) => {
                  const fallbackLabel =
                    cmp.vehicles.length > 0
                      ? cmp.vehicles.map((v) => `${v.manufacturer} ${v.model}`).join(' vs ')
                      : `${cmp.versionIds.length} versões`;
                  const displayTitle = cmp.title?.trim() || fallbackLabel;
                  const href = `/comparar?${cmp.versionIds
                    .map((id) => `v=${encodeURIComponent(id)}`)
                    .join('&')}${cmp.onlyDifferences ? '&diff=true' : ''}`;

                  return (
                    <li
                      key={cmp.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="truncate text-xs font-semibold text-rpm-text">
                          {displayTitle}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-rpm-muted">
                          <span className="font-mono">{cmp.versionIds.length} versões</span>
                          {cmp.onlyDifferences ? (
                            <Badge variant="ruby" className="px-2 py-0 text-[11px]">
                              Somente diferenças
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <ButtonLink href={href} variant="ghost" size="sm">
                        <span>Reabrir</span>
                        <ArrowRight className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                      </ButtonLink>
                    </li>
                  );
                })}
              </ul>
            )}
          </TabsContent>

          {/* TAB 8: SIMULAÇÕES SALVAS (Account-scoped, lazily fetched on tab activation) */}
          <TabsContent value="simulacoes" className="space-y-4">
            {savedSimulationsQuery.isLoading ? (
              <div className="space-y-2" role="status" aria-label="Carregando simulações salvas">
                <Skeleton className="h-14 w-full rounded-[11px]" />
                <Skeleton className="h-14 w-full rounded-[11px]" />
              </div>
            ) : savedSimulationsQuery.isError ? (
              <ErrorState
                title="Não foi possível carregar simulações salvas"
                message={
                  savedSimulationsQuery.error instanceof Error
                    ? savedSimulationsQuery.error.message
                    : 'Erro temporário ao consultar simulações.'
                }
                onRetry={() => void savedSimulationsQuery.refetch()}
              />
            ) : savedSimulationItems.length === 0 ? (
              <EmptyState
                compact
                title="Nenhuma simulação salva ainda"
                description="Calcule cenários determinísticos de financiamento, consórcio, combustível ou posse e salve na sua conta."
                action={
                  <ButtonLink href="/simuladores" variant="secondary" size="sm">
                    Abrir simuladores
                  </ButtonLink>
                }
              />
            ) : (
              <ul className="divide-y divide-white/[0.06] border-t border-white/[0.07]" role="list">
                {savedSimulationItems.map((sim) => {
                  const typeLabel =
                    SAVED_SIMULATION_TYPE_LABELS[sim.simulationType] ?? sim.simulationType;
                  const displayTitle = sim.title?.trim() || typeLabel;
                  const headlineVal =
                    typeof sim.resultSummarySnapshot?.headlineValue === 'string'
                      ? sim.resultSummarySnapshot.headlineValue
                      : null;

                  return (
                    <li
                      key={sim.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="ruby" className="px-2 py-0 text-[11px]">
                            {typeLabel}
                          </Badge>
                          <Badge variant="outline" className="font-mono px-2 py-0 text-[11px]">
                            {sim.formulaVersion}
                          </Badge>
                        </div>
                        <p className="truncate text-xs font-semibold text-rpm-text">
                          {displayTitle}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {headlineVal ? (
                          <span className="font-mono text-sm font-semibold text-rpm-text tabular-nums">
                            {headlineVal}
                          </span>
                        ) : null}
                        <ButtonLink
                          href={
                            sim.versionId
                              ? `/simuladores?v=${encodeURIComponent(sim.versionId)}`
                              : '/simuladores'
                          }
                          variant="ghost"
                          size="sm"
                        >
                          <span>Simuladores</span>
                          <ArrowRight className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                        </ButtonLink>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </TabsContent>
        </Tabs>
      </Card>

      {/* Add Vehicle Dialog (connected to real /api/v1/catalog, ZERO plate/Renavam/CPF) */}
      <Dialog
        open={addDialogOpen}
        onOpenChange={(nextOpen) => {
          setAddDialogOpen(nextOpen);
          if (!nextOpen) resetAddVehicleForm();
        }}
      >
        <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Adicionar veículo à garagem</DialogTitle>
            <DialogDescription>
              Vincule a uma versão real do catálogo FIPE ou cadastre com apelido personalizado.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddVehicleSubmit} className="mt-4 space-y-4" noValidate>
            {addVehicleError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[11px] border border-rpm-error/35 bg-rpm-danger-well px-3 py-2.5 text-xs text-rpm-error-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rpm-error" aria-hidden="true" />
                <span>{addVehicleError}</span>
              </div>
            ) : null}

            {/* Real Catalog Search Picker */}
            <div className="space-y-1.5">
              <label
                htmlFor="garage-catalog-search"
                className="block text-xs font-medium text-rpm-label"
              >
                Vincular versão do catálogo real{' '}
                <span className="font-normal text-rpm-muted">(recomendado)</span>
              </label>

              {selectedCatalogItem ? (
                <div className="flex items-center justify-between gap-2 rounded-[11px] border border-rpm-verified/35 bg-rpm-verified/10 px-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-rpm-text truncate">
                      {selectedCatalogItem.manufacturer} {selectedCatalogItem.model}{' '}
                      {selectedCatalogItem.modelYear ? `· ${selectedCatalogItem.modelYear}` : ''}
                    </p>
                    <p className="text-[11px] text-rpm-secondary truncate">
                      {selectedCatalogItem.versionName}
                      {selectedCatalogItem.latestFipePriceBrl
                        ? ` · ${formatBrlDisplay(selectedCatalogItem.latestFipePriceBrl)}`
                        : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Desvincular versão do catálogo"
                    onClick={() => setSelectedCatalogItem(null)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-rpm-secondary hover:bg-white/[0.08] hover:text-rpm-text cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-rpm-muted"
                      aria-hidden="true"
                    />
                    <input
                      id="garage-catalog-search"
                      type="search"
                      value={catalogQuery}
                      onChange={(e) => {
                        const next = e.target.value;
                        setCatalogQuery(next);
                        if (next.trim().length < 2) {
                          setCatalogResults([]);
                          setCatalogSearching(false);
                        }
                      }}
                      placeholder="Buscar Fiat Uno, Corolla, Onix, Civic..."
                      className="rpm-input pl-9 pr-3 text-sm"
                    />
                  </div>

                  {catalogSearching ? (
                    <p className="text-[11px] text-rpm-muted">Consultando catálogo…</p>
                  ) : catalogResults.length > 0 ? (
                    <ul
                      className="max-h-44 space-y-1 overflow-y-auto rounded-[10px] border border-white/[0.1] bg-rpm-inset p-1.5"
                      role="list"
                    >
                      {catalogResults.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => handleSelectCatalogVehicle(item)}
                            className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors hover:bg-white/[0.06] cursor-pointer"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium text-rpm-text truncate">
                                {item.manufacturer} {item.model}{' '}
                                {item.modelYear ? `(${item.modelYear})` : ''}
                              </span>
                              <span className="block text-[11px] text-rpm-secondary truncate">
                                {item.versionName}
                              </span>
                            </span>
                            {item.latestFipePriceBrl ? (
                              <span className="shrink-0 font-mono text-[11px] text-rpm-ruby-text tabular-nums">
                                {formatBrlDisplay(item.latestFipePriceBrl)}
                              </span>
                            ) : null}
                            <Check className="h-3.5 w-3.5 shrink-0 text-rpm-verified opacity-70" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="veh-nickname" className="block text-xs font-medium text-rpm-label">
                  Apelido na garagem *
                </label>
                <input
                  id="veh-nickname"
                  type="text"
                  required
                  maxLength={80}
                  value={vehicleNickname}
                  onChange={(e) => setVehicleNickname(e.target.value)}
                  placeholder="Ex.: Uno Mille 2001"
                  className="rpm-input px-3 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="veh-year" className="block text-xs font-medium text-rpm-label">
                  Ano-modelo
                </label>
                <input
                  id="veh-year"
                  type="text"
                  inputMode="numeric"
                  value={vehicleYear}
                  onChange={(e) => setVehicleYear(e.target.value)}
                  placeholder="2024"
                  className="rpm-input px-3 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label
                  htmlFor="veh-purchase-date"
                  className="block text-[11px] text-rpm-secondary"
                >
                  Data de compra
                </label>
                <input
                  id="veh-purchase-date"
                  type="date"
                  value={vehiclePurchaseDate}
                  onChange={(e) => setVehiclePurchaseDate(e.target.value)}
                  className="rpm-input px-3 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="veh-purchase-price"
                  className="block text-[11px] text-rpm-secondary"
                >
                  Valor pago (R$)
                </label>
                <input
                  id="veh-purchase-price"
                  type="text"
                  inputMode="decimal"
                  value={vehiclePurchasePrice}
                  onChange={(e) => setVehiclePurchasePrice(e.target.value)}
                  placeholder="68500,00"
                  className="rpm-input px-3 font-mono text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="veh-odometer" className="block text-[11px] text-rpm-secondary">
                  Km atual
                </label>
                <input
                  id="veh-odometer"
                  type="text"
                  inputMode="numeric"
                  value={vehicleOdometer}
                  onChange={(e) => setVehicleOdometer(e.target.value)}
                  placeholder="42000"
                  className="rpm-input px-3 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="veh-notes" className="block text-[11px] text-rpm-secondary">
                Observações <span className="text-rpm-muted">(opcional)</span>
              </label>
              <textarea
                id="veh-notes"
                rows={2}
                maxLength={1000}
                value={vehicleNotes}
                onChange={(e) => setVehicleNotes(e.target.value)}
                placeholder="Histórico de revisões, pneus, cor ou lembretes pessoais..."
                className="rpm-input min-h-[76px] px-3 py-2 text-xs"
              />
            </div>

            <div className="flex items-center gap-2 rounded-[10px] border border-white/[0.07] bg-rpm-inset px-3 py-2 text-[11px] text-rpm-secondary">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-rpm-verified" aria-hidden="true" />
              <span>Privacidade: nunca solicitamos placa, Renavam ou CPF.</span>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAddDialogOpen(false)}
                disabled={addingVehicle}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={addingVehicle}>
                <Box className="h-3.5 w-3.5" aria-hidden="true" />
                Salvar na garagem
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Vehicle Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Remover veículo da garagem?</DialogTitle>
            <DialogDescription>
              Esta ação exclui permanentemente{' '}
              <strong className="text-rpm-text">{activeVehicle?.nickname}</strong> e todos os seus
              registros de manutenção, abastecimentos, despesas e odômetro.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={deletingVehicle}
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deletingVehicle}
              onClick={() => void handleDeleteVehicle()}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Confirmar remoção
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
