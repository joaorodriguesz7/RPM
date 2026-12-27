'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Bookmark,
  Calculator,
  Car,
  ChevronDown,
  ChevronUp,
  Database,
  FileSpreadsheet,
  Fuel,
  Info,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { VehicleIdParamSchema } from '@/modules/catalog/domain/catalog-contracts';
import type {
  CatalogListResponse,
  CatalogVehicleSummary,
  SavedSimulationItem,
  SavedSimulationsListResponse,
  SavedSimulationType,
  VehicleDetailResponse,
} from '@/shared/api-contracts';
import type { ApiErrorEnvelope } from '@/shared/errors';
import { formatBrlDisplay } from '@/shared/money';
import { FINANCIAL_DISCLAIMER } from '@/shared/provenance';
import type { ConsumptionUnit, FuelType } from '@/shared/units';
import { mutateApiJson, useAuth } from '@/components/providers/auth-provider';
import { Button } from '@/components/ui/button';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { cn } from '@/components/ui/cn';
import { Skeleton, SkeletonCard } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { SimulatorInput, SimulatorSelect } from '@/components/domain/simulator-input';
import { normalizeSimulationResponse } from './response-normalizer';
import type {
  AmortizationPayload,
  ConsortiumPayload,
  FinancePayload,
  FuelPayload,
  NormalizedSimulationResult,
  OwnershipPayload,
  SimulatorType,
} from './types';

export interface SimulatorsWorkbenchProps {
  initialVehicleId?: string;
  initialVehicleDetail?: VehicleDetailResponse['data'];
}

const SAVED_SIMULATION_TYPE_LABELS: Record<SavedSimulationType, string> = {
  finance: 'Financiamento',
  amortization: 'Amortização',
  consortium: 'Consórcio',
  fuel: 'Combustível',
  ownership: 'Custo de propriedade',
  depreciation: 'Depreciação',
};

function formatSavedSimDatePtBr(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

interface PbevFuelOption {
  id: string;
  label: string;
  fuelType: FuelType;
  unit: ConsumptionUnit;
  value: string;
  referenceYear?: number;
}

const SIMULATOR_TABS: readonly { id: SimulatorType; label: string; subtitle: string }[] = [
  {
    id: 'finance',
    label: 'Financiamento',
    subtitle: 'Price ou SAC com taxa efetiva, memória de cálculo e cronograma completo.',
  },
  {
    id: 'amortization',
    label: 'Amortização',
    subtitle: 'Impacto de aporte extraordinário para reduzir prazo ou reduzir parcela.',
  },
  {
    id: 'consortium',
    label: 'Consórcio',
    subtitle: 'Carta de crédito, taxa de administração, fundo de reserva, seguro e lances.',
  },
  {
    id: 'fuel',
    label: 'Combustível',
    subtitle: 'Volume, energia e custo por quilômetro em km/l ou kWh/100km sem misturar ciclos.',
  },
  {
    id: 'ownership',
    label: 'Custo de propriedade',
    subtitle: 'Fluxo de caixa ou custo econômico sem dupla contagem entre compra e depreciação.',
  },
] as const;

interface FinanceFormState {
  vehiclePriceBrl: string;
  downPaymentBrl: string;
  financedFeesBrl: string;
  termMonths: string;
  monthlyInterestRatePercent: string;
  system: 'price' | 'sac';
}

interface AmortizationFormState {
  currentBalanceBrl: string;
  remainingTermMonths: string;
  monthlyInterestRatePercent: string;
  extraPaymentBrl: string;
  system: 'price' | 'sac';
  mode: 'reduce_term' | 'reduce_installment';
  effectiveDate: string;
}

interface ConsortiumFormState {
  creditAmountBrl: string;
  adminFeeTotalPercent: string;
  reserveFundTotalPercent: string;
  monthlyInsurancePercent: string;
  termMonths: string;
  ownBidBrl: string;
  embeddedBidBrl: string;
  bidMode: 'reduce_installment' | 'reduce_term';
}

interface FuelFormState {
  distanceKm: string;
  fuelType: FuelType;
  consumptionValue: string;
  consumptionUnit: ConsumptionUnit;
  energyPriceBrl: string;
  periodLabel: string;
}

interface OwnershipFormState {
  accountingMode: 'cashflow' | 'economic';
  periodMonths: string;
  acquisitionOutflowTotalBrl: string;
  depreciationTotalBrl: string;
  financingInterestTotalBrl: string;
  fuelTotalBrl: string;
  maintenanceTotalBrl: string;
  insuranceTotalBrl: string;
  taxesAndIpvaTotalBrl: string;
  parkingAndTollsTotalBrl: string;
  otherOperatingTotalBrl: string;
  totalDistanceKm: string;
}

interface RequestErrorState {
  message: string;
  requestId?: string;
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Normalizes Brazilian comma/dot decimal inputs into canonical decimal strings ("1234.56").
 */
function normalizeDecimalInput(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return '';
  if (cleaned.includes(',') && cleaned.includes('.')) {
    return cleaned.replace(/\./g, '').replace(',', '.');
  }
  return cleaned.replace(',', '.');
}

function isPositiveDecimal(val: string): boolean {
  const norm = normalizeDecimalInput(val);
  return /^\d+(?:\.\d+)?$/.test(norm) && Number(norm) > 0;
}

function isNonNegativeDecimal(val: string): boolean {
  const norm = normalizeDecimalInput(val);
  return /^\d+(?:\.\d+)?$/.test(norm) && Number(norm) >= 0;
}

function isPositiveInt(val: string, max: number): boolean {
  const n = Number(val.trim());
  return Number.isInteger(n) && n >= 1 && n <= max;
}

const INITIAL_FINANCE: FinanceFormState = {
  vehiclePriceBrl: '',
  downPaymentBrl: '0',
  financedFeesBrl: '0',
  termMonths: '',
  monthlyInterestRatePercent: '',
  system: 'price',
};

const INITIAL_AMORTIZATION: AmortizationFormState = {
  currentBalanceBrl: '',
  remainingTermMonths: '',
  monthlyInterestRatePercent: '',
  extraPaymentBrl: '',
  system: 'price',
  mode: 'reduce_term',
  effectiveDate: getTodayIsoDate(),
};

const INITIAL_CONSORTIUM: ConsortiumFormState = {
  creditAmountBrl: '',
  adminFeeTotalPercent: '',
  reserveFundTotalPercent: '0',
  monthlyInsurancePercent: '0',
  termMonths: '',
  ownBidBrl: '0',
  embeddedBidBrl: '0',
  bidMode: 'reduce_installment',
};

const INITIAL_FUEL: FuelFormState = {
  distanceKm: '',
  fuelType: 'gasoline',
  consumptionValue: '',
  consumptionUnit: 'km/l',
  energyPriceBrl: '',
  periodLabel: 'Mensal',
};

const INITIAL_OWNERSHIP: OwnershipFormState = {
  accountingMode: 'cashflow',
  periodMonths: '12',
  acquisitionOutflowTotalBrl: '',
  depreciationTotalBrl: '',
  financingInterestTotalBrl: '',
  fuelTotalBrl: '',
  maintenanceTotalBrl: '',
  insuranceTotalBrl: '',
  taxesAndIpvaTotalBrl: '',
  parkingAndTollsTotalBrl: '',
  otherOperatingTotalBrl: '',
  totalDistanceKm: '',
};

function optionalDecimalOrNull(raw: string): string | null {
  const norm = normalizeDecimalInput(raw);
  return norm.length > 0 ? norm : null;
}

function normalizeTag(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim();
}

function isElectricLabel(value: string | null | undefined): boolean {
  if (!value) return false;
  const norm = normalizeTag(value);
  return norm.includes('eletric') || norm.includes('electric');
}

function mapFuelLabelToType(fuelLabel: string, unit: ConsumptionUnit): FuelType {
  const norm = normalizeTag(fuelLabel);
  if (unit === 'kWh/100km' || norm.includes('eletric') || norm.includes('electric')) {
    return unit === 'kWh/100km' ? 'electric' : 'hybrid';
  }
  if (norm.includes('etanol') || norm.includes('ethanol')) return 'ethanol';
  if (norm.includes('diesel')) return 'diesel';
  if (norm.includes('hibrid') || norm.includes('hybrid')) return 'hybrid';
  return 'gasoline';
}

function formatYearTag(modelYear: number | null, isZeroKm: boolean): string {
  if (isZeroKm) {
    return modelYear ? `0 km · ${modelYear}` : '0 km';
  }
  return modelYear ? String(modelYear) : 'Ano N/D';
}

const PBEV_CYCLE_LABELS: Record<'urban' | 'highway' | 'combined', string> = {
  urban: 'urbano',
  highway: 'rodoviário',
  combined: 'combinado',
};

function extractPbevFuelOptions(detail: VehicleDetailResponse['data']): PbevFuelOption[] {
  const options: PbevFuelOption[] = [];
  const seen = new Set<string>();

  for (const rec of detail.consumption) {
    if (rec.unit !== 'km/l' && rec.unit !== 'kWh/100km') continue;
    if (!isPositiveDecimal(rec.value)) continue;
    const fuelType = mapFuelLabelToType(rec.fuel, rec.unit);
    const key = `${fuelType}|${rec.cycle}|${rec.unit}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({
      id: key,
      label: `${rec.fuel} · ${PBEV_CYCLE_LABELS[rec.cycle]} (${rec.value.replace('.', ',')} ${rec.unit})`,
      fuelType,
      unit: rec.unit,
      value: normalizeDecimalInput(rec.value),
      referenceYear: rec.referenceYear,
    });
  }

  // Fallback to summary PBEV fields ONLY when detailed consumption records are absent
  // and vehicle uses liquid fuel (never mixing km/le from EV/PHEV into km/l)
  const v = detail.vehicle;
  if (
    options.length === 0 &&
    detail.consumption.length === 0 &&
    !isElectricLabel(v.fuelType) &&
    !isElectricLabel(v.pbevFuelLabel)
  ) {
    const fuelName = v.pbevFuelLabel || 'Gasolina';
    const fuelType = mapFuelLabelToType(fuelName, 'km/l');
    if (v.pbevUrbanKmL && isPositiveDecimal(v.pbevUrbanKmL)) {
      options.push({
        id: `${fuelType}|urban|km/l`,
        label: `${fuelName} · urbano (${v.pbevUrbanKmL.replace('.', ',')} km/l)`,
        fuelType,
        unit: 'km/l',
        value: normalizeDecimalInput(v.pbevUrbanKmL),
      });
    }
    if (v.pbevHighwayKmL && isPositiveDecimal(v.pbevHighwayKmL)) {
      options.push({
        id: `${fuelType}|highway|km/l`,
        label: `${fuelName} · rodoviário (${v.pbevHighwayKmL.replace('.', ',')} km/l)`,
        fuelType,
        unit: 'km/l',
        value: normalizeDecimalInput(v.pbevHighwayKmL),
      });
    }
  }

  // Sort deterministically: urban gasoline first, then other urban, then highway
  return options.sort((a, b) => {
    const score = (opt: PbevFuelOption) => {
      let s = 0;
      if (opt.id.includes('|urban|')) s -= 4;
      if (opt.fuelType === 'gasoline') s -= 2;
      if (opt.fuelType === 'ethanol') s -= 1;
      return s;
    };
    return score(a) - score(b);
  });
}

function derivePrefilledForms(detail: VehicleDetailResponse['data'] | null | undefined): {
  finance: FinanceFormState;
  consortium: ConsortiumFormState;
  ownership: OwnershipFormState;
  fuel: FuelFormState;
} {
  if (!detail) {
    return {
      finance: INITIAL_FINANCE,
      consortium: INITIAL_CONSORTIUM,
      ownership: INITIAL_OWNERSHIP,
      fuel: INITIAL_FUEL,
    };
  }

  const verifiedFipe =
    detail.vehicle.latestFipePriceBrl && isPositiveDecimal(detail.vehicle.latestFipePriceBrl)
      ? normalizeDecimalInput(detail.vehicle.latestFipePriceBrl)
      : '';

  const pbevOptions = extractPbevFuelOptions(detail);
  let nextFuel: FuelFormState;
  if (pbevOptions.length > 0) {
    const primary = pbevOptions[0]!;
    nextFuel = {
      ...INITIAL_FUEL,
      fuelType: primary.fuelType,
      consumptionUnit: primary.unit,
      consumptionValue: primary.value,
    };
  } else if (isElectricLabel(detail.vehicle.fuelType)) {
    nextFuel = {
      ...INITIAL_FUEL,
      fuelType: 'electric',
      consumptionUnit: 'kWh/100km',
      consumptionValue: '',
    };
  } else {
    nextFuel = {
      ...INITIAL_FUEL,
      fuelType: mapFuelLabelToType(detail.vehicle.fuelType, 'km/l'),
      consumptionUnit: 'km/l',
      consumptionValue: '',
    };
  }

  return {
    finance: { ...INITIAL_FINANCE, vehiclePriceBrl: verifiedFipe },
    consortium: { ...INITIAL_CONSORTIUM, creditAmountBrl: verifiedFipe },
    ownership: { ...INITIAL_OWNERSHIP, acquisitionOutflowTotalBrl: verifiedFipe },
    fuel: nextFuel,
  };
}

interface CompositionSegment {
  readonly id: string;
  readonly label: string;
  readonly percent: number;
  readonly barClass: string;
  readonly dotClass: string;
}

function parseBrlDisplayToPositiveNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = raw.match(/-?[\d.]+,\d{2}/);
  if (!match) return null;
  const numeric = Number(match[0].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
}

/**
 * Derives visual proportional composition bars purely from deterministic engine outputs
 * (never alters or recomputes formulas).
 */
function deriveCompositionSegments(
  result: NormalizedSimulationResult | null,
): CompositionSegment[] {
  if (!result) return [];

  const metricByKey = new Map(result.metrics.map((m) => [m.key, m.value]));

  if (result.simulatorType === 'finance') {
    const principal = parseBrlDisplayToPositiveNumber(metricByKey.get('principal'));
    const interest = parseBrlDisplayToPositiveNumber(metricByKey.get('totalInterest'));
    if (principal !== null && interest !== null && principal + interest > 0) {
      const total = principal + interest;
      return [
        {
          id: 'principal',
          label: 'Principal financiado',
          percent: (principal / total) * 100,
          barClass: 'bg-rpm-label',
          dotClass: 'bg-rpm-label',
        },
        {
          id: 'interest',
          label: 'Total de juros',
          percent: (interest / total) * 100,
          barClass: 'bg-rpm-ruby-light',
          dotClass: 'bg-rpm-ruby-light',
        },
      ];
    }
  }

  if (result.simulatorType === 'amortization') {
    const saved = parseBrlDisplayToPositiveNumber(result.headlineValue);
    const recalc = parseBrlDisplayToPositiveNumber(metricByKey.get('recalcOutflow'));
    if (saved !== null && recalc !== null && saved + recalc > 0) {
      const total = saved + recalc;
      return [
        {
          id: 'recalc',
          label: 'Desembolso recalculado',
          percent: (recalc / total) * 100,
          barClass: 'bg-rpm-label',
          dotClass: 'bg-rpm-label',
        },
        {
          id: 'saved',
          label: 'Economia em juros',
          percent: (saved / total) * 100,
          barClass: 'bg-rpm-verified',
          dotClass: 'bg-rpm-verified',
        },
      ];
    }
  }

  if (result.simulatorType === 'consortium') {
    const netCredit = parseBrlDisplayToPositiveNumber(metricByKey.get('netCredit'));
    const adminFee = parseBrlDisplayToPositiveNumber(metricByKey.get('adminFee')) ?? 0;
    const reserveFund = parseBrlDisplayToPositiveNumber(metricByKey.get('reserveFund')) ?? 0;
    const fees = adminFee + reserveFund;
    if (netCredit !== null && netCredit + fees > 0) {
      const total = netCredit + fees;
      return [
        {
          id: 'net-credit',
          label: 'Crédito líquido',
          percent: (netCredit / total) * 100,
          barClass: 'bg-rpm-label',
          dotClass: 'bg-rpm-label',
        },
        {
          id: 'fees',
          label: 'Taxas e fundo de reserva',
          percent: (fees / total) * 100,
          barClass: 'bg-rpm-ruby-light',
          dotClass: 'bg-rpm-ruby-light',
        },
      ];
    }
  }

  if (result.simulatorType === 'ownership' && result.breakdown.length > 0) {
    const barPalette = [
      { barClass: 'bg-rpm-ruby-light', dotClass: 'bg-rpm-ruby-light' },
      { barClass: 'bg-rpm-label', dotClass: 'bg-rpm-label' },
      { barClass: 'bg-rpm-warning', dotClass: 'bg-rpm-warning' },
      { barClass: 'bg-rpm-verified', dotClass: 'bg-rpm-verified' },
      { barClass: 'bg-rpm-muted', dotClass: 'bg-rpm-muted' },
    ] as const;

    return result.breakdown
      .map((row, idx): CompositionSegment | null => {
        const pct = Number(row.sharePercent.replace(',', '.'));
        if (!Number.isFinite(pct) || pct <= 0) return null;
        const swatch = barPalette[idx % barPalette.length] ?? barPalette[0];
        return {
          id: row.category,
          label: row.label,
          percent: pct,
          barClass: swatch.barClass,
          dotClass: swatch.dotClass,
        };
      })
      .filter((seg): seg is CompositionSegment => seg !== null);
  }

  return [];
}

export function SimulatorsWorkbench({
  initialVehicleId,
  initialVehicleDetail,
}: SimulatorsWorkbenchProps = {}) {
  const { user, authenticated, openAuthDialog } = useAuth();
  const authOwnerKey = authenticated ? (user?.id ?? 'authenticated') : null;
  const { notify } = useToast();

  // Defense-in-depth: validate initialVehicleId against canonical schema before any fetch
  const safeInitialVehicleId = useMemo(() => {
    if (!initialVehicleId) return undefined;
    const parsed = VehicleIdParamSchema.safeParse(initialVehicleId.trim());
    return parsed.success ? parsed.data : undefined;
  }, [initialVehicleId]);

  const [initialPrefill] = useState(() => derivePrefilledForms(initialVehicleDetail));

  const [activeTab, setActiveTab] = useState<SimulatorType>('finance');
  const [finance, setFinance] = useState<FinanceFormState>(() => initialPrefill.finance);
  const [amortization, setAmortization] = useState<AmortizationFormState>(INITIAL_AMORTIZATION);
  const [consortium, setConsortium] = useState<ConsortiumFormState>(
    () => initialPrefill.consortium,
  );
  const [fuel, setFuel] = useState<FuelFormState>(() => initialPrefill.fuel);
  const [ownership, setOwnership] = useState<OwnershipFormState>(() => initialPrefill.ownership);

  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [requestError, setRequestError] = useState<RequestErrorState | null>(null);
  const [resultsByTab, setResultsByTab] = useState<
    Partial<Record<SimulatorType, NormalizedSimulationResult>>
  >({});
  const [lastPayloadByTab, setLastPayloadByTab] = useState<
    Partial<Record<SimulatorType, Record<string, unknown>>>
  >({});
  const [showFullSchedule, setShowFullSchedule] = useState(false);
  const [showOptionalParams, setShowOptionalParams] = useState(false);
  const [showCalculationMemory, setShowCalculationMemory] = useState(true);

  // Saved simulations (lazy-fetched strictly when authenticated user expands drawer — NEVER on mount;
  // keyed by authOwnerKey so same-tab sign-out / account switch never displays a previous user's items)
  const [savingSimulation, setSavingSimulation] = useState(false);
  const [savedSimsOpen, setSavedSimsOpen] = useState(false);
  const [savedSimsLoading, setSavedSimsLoading] = useState(false);
  const [savedSimsError, setSavedSimsError] = useState<string | null>(null);
  const [savedSimsStore, setSavedSimsStore] = useState<{
    ownerKey: string | null;
    loaded: boolean;
    items: SavedSimulationItem[];
  }>({ ownerKey: null, loaded: false, items: [] });
  const [deletingSavedSimId, setDeletingSavedSimId] = useState<string | null>(null);

  const savedSimsLoaded =
    authOwnerKey !== null && savedSimsStore.ownerKey === authOwnerKey && savedSimsStore.loaded;
  const savedSimulations =
    authOwnerKey !== null && savedSimsStore.ownerKey === authOwnerKey ? savedSimsStore.items : [];

  const hasMatchingSsrDetail = Boolean(
    initialVehicleDetail &&
      (!safeInitialVehicleId ||
        initialVehicleDetail.vehicle.id === safeInitialVehicleId ||
        initialVehicleDetail.vehicle.canonicalKey === safeInitialVehicleId),
  );

  // Real catalog vehicle pre-fill state (strictly zero fetches unless valid initialVehicleId without SSR detail, or user opens picker)
  const [loadedVehicle, setLoadedVehicle] = useState<VehicleDetailResponse['data'] | null>(
    () => initialVehicleDetail ?? null,
  );
  const [vehicleLoading, setVehicleLoading] = useState<boolean>(
    () => Boolean(safeInitialVehicleId && !hasMatchingSsrDetail),
  );
  const [vehicleError, setVehicleError] = useState<RequestErrorState | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [catalogQueryText, setCatalogQueryText] = useState('');
  const [catalogItems, setCatalogItems] = useState<CatalogVehicleSummary[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogDbState, setCatalogDbState] = useState<'ready' | 'empty' | 'not_configured'>(
    'ready',
  );

  const catalogAbortRef = useRef<AbortController | null>(null);
  const vehicleAbortRef = useRef<AbortController | null>(null);
  const savedSimsAbortRef = useRef<AbortController | null>(null);
  const searchTimerRef = useRef<number | null>(null);
  const pickerInputId = useId();
  const pickerListboxId = useId();

  const loadedPbevOptions = useMemo(
    () => (loadedVehicle ? extractPbevFuelOptions(loadedVehicle) : []),
    [loadedVehicle],
  );

  const applyLoadedVehicleDetail = useCallback((detail: VehicleDetailResponse['data']) => {
    setLoadedVehicle(detail);
    setVehicleError(null);
    setFieldErrors({});

    const verifiedFipe =
      detail.vehicle.latestFipePriceBrl && isPositiveDecimal(detail.vehicle.latestFipePriceBrl)
        ? normalizeDecimalInput(detail.vehicle.latestFipePriceBrl)
        : null;

    // Always synchronize (or clear) FIPE-derived fields so switching vehicles never leaks stale values
    const nextPrice = verifiedFipe ?? '';
    setFinance((s) => ({ ...s, vehiclePriceBrl: nextPrice }));
    setConsortium((s) => ({ ...s, creditAmountBrl: nextPrice }));
    setOwnership((s) =>
      s.accountingMode === 'cashflow' ? { ...s, acquisitionOutflowTotalBrl: nextPrice } : s,
    );

    const pbevOptions = extractPbevFuelOptions(detail);
    if (pbevOptions.length > 0) {
      const primary = pbevOptions[0]!;
      setFuel((s) => ({
        ...s,
        fuelType: primary.fuelType,
        consumptionUnit: primary.unit,
        consumptionValue: primary.value,
      }));
    } else if (isElectricLabel(detail.vehicle.fuelType)) {
      setFuel((s) => ({
        ...s,
        fuelType: 'electric',
        consumptionUnit: 'kWh/100km',
        consumptionValue: '',
      }));
    } else {
      setFuel((s) => ({
        ...s,
        fuelType: mapFuelLabelToType(detail.vehicle.fuelType, 'km/l'),
        consumptionUnit: 'km/l',
        consumptionValue: '',
      }));
    }
  }, []);

  // Auto-fetch ONLY when a validated initialVehicleId is explicitly supplied WITHOUT SSR initialVehicleDetail
  useEffect(() => {
    if (!safeInitialVehicleId || hasMatchingSsrDetail) return;
    const controller = new AbortController();
    let cancelled = false;

    fetch(`/api/v1/vehicles/${encodeURIComponent(safeInitialVehicleId)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (cancelled) return;
        if (!response.ok) {
          const envelope = body as Partial<ApiErrorEnvelope> | null;
          setVehicleError({
            message:
              envelope?.error?.message ??
              'Não foi possível carregar os dados do veículo informado na URL.',
            requestId: envelope?.error?.requestId,
          });
          return;
        }
        const detail = (body as VehicleDetailResponse | null)?.data;
        if (detail?.vehicle) {
          applyLoadedVehicleDetail(detail);
        } else {
          setVehicleError({
            message: 'Resposta inválida ao carregar premissas do veículo.',
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setVehicleError({
          message: 'Falha de conexão ao carregar os dados reais do veículo.',
        });
      })
      .finally(() => {
        if (!cancelled) setVehicleLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [safeInitialVehicleId, hasMatchingSsrDetail, applyLoadedVehicleDetail]);

  // Cleanup active timers and abort controllers on unmount
  useEffect(() => {
    return () => {
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
      }
      catalogAbortRef.current?.abort();
      vehicleAbortRef.current?.abort();
      savedSimsAbortRef.current?.abort();
    };
  }, []);

  const loadSavedSimulations = useCallback(async () => {
    savedSimsAbortRef.current?.abort();
    const controller = new AbortController();
    savedSimsAbortRef.current = controller;

    setSavedSimsLoading(true);
    setSavedSimsError(null);
    try {
      const response = await fetch('/api/v1/me/simulations', {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as
        | (SavedSimulationsListResponse & Partial<ApiErrorEnvelope>)
        | Partial<ApiErrorEnvelope>
        | null;
      if (controller.signal.aborted) return;

      if (!response.ok) {
        setSavedSimsError(
          body && 'error' in body && body.error?.message
            ? body.error.message
            : `Não foi possível carregar simulações salvas (HTTP ${response.status}).`,
        );
        return;
      }

      const payload = body as SavedSimulationsListResponse | null;
      setSavedSimsStore({
        ownerKey: authOwnerKey,
        loaded: true,
        items: payload?.data?.items ?? [],
      });
    } catch (err: unknown) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setSavedSimsError('Falha de conexão ao carregar simulações salvas.');
    } finally {
      if (!controller.signal.aborted) {
        setSavedSimsLoading(false);
      }
    }
  }, [authOwnerKey]);

  function handleToggleSavedSimulations() {
    setSavedSimsOpen((prev) => {
      const next = !prev;
      if (next && authenticated && !savedSimsLoaded && !savedSimsLoading) {
        void loadSavedSimulations();
      }
      return next;
    });
  }

  async function handleSaveSimulation() {
    if (!activeResult || savingSimulation) return;
    if (!authenticated) {
      openAuthDialog('login');
      return;
    }

    const vehiclePart = loadedVehicle
      ? ` · ${loadedVehicle.vehicle.manufacturer} ${loadedVehicle.vehicle.model}`
      : '';
    const title = `${activeTabInfo.label}${vehiclePart} — ${activeResult.headlineValue}`.slice(
      0,
      120,
    );

    const assumptionsSnapshot = lastPayloadByTab[activeTab] ?? {};
    const resultSummarySnapshot: Record<string, unknown> = {
      engine: activeResult.meta.engine,
      formulaVersion: activeResult.meta.formulaVersion,
      headlineLabel: activeResult.headlineLabel,
      headlineValue: activeResult.headlineValue,
      headlineSubtitle: activeResult.headlineSubtitle ?? null,
      metrics: activeResult.metrics.map((metric) => ({
        key: metric.key,
        label: metric.label,
        value: metric.value,
      })),
    };

    setSavingSimulation(true);
    try {
      await mutateApiJson<{ data: { item: SavedSimulationItem } }>('/api/v1/me/simulations', {
        method: 'POST',
        body: {
          simulationType: activeTab,
          formulaVersion: activeResult.meta.formulaVersion,
          title,
          versionId: loadedVehicle?.vehicle.id ?? null,
          assumptionsSnapshot,
          resultSummarySnapshot,
        },
      });
      notify({
        title: 'Simulação salva',
        description: title,
        tone: 'success',
      });
      if (savedSimsOpen || savedSimsLoaded) {
        void loadSavedSimulations();
      }
    } catch (error: unknown) {
      notify({
        title: 'Não foi possível salvar a simulação',
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setSavingSimulation(false);
    }
  }

  async function handleDeleteSavedSimulation(id: string) {
    if (deletingSavedSimId === id) return;
    setDeletingSavedSimId(id);
    try {
      await mutateApiJson<{ data: { deleted: boolean } }>(
        `/api/v1/me/simulations/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      );
      setSavedSimsStore((prev) => ({
        ...prev,
        items: prev.items.filter((item) => item.id !== id),
      }));
      notify({
        title: 'Simulação removida',
        tone: 'neutral',
      });
    } catch (error: unknown) {
      notify({
        title: 'Não foi possível excluir simulação',
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setDeletingSavedSimId((current) => (current === id ? null : current));
    }
  }

  async function runCatalogSearch(query: string) {
    catalogAbortRef.current?.abort();
    const controller = new AbortController();
    catalogAbortRef.current = controller;

    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const params = new URLSearchParams({ limit: '6', sort: 'relevance' });
      if (query) {
        params.set('q', query);
      }
      const response = await fetch(`/api/v1/catalog?${params.toString()}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      const body: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) return;

      if (!response.ok) {
        const envelope = body as Partial<ApiErrorEnvelope> | null;
        setCatalogError(
          envelope?.error?.message ?? 'Não foi possível consultar o catálogo de veículos.',
        );
        setCatalogItems([]);
        return;
      }

      const payload = body as CatalogListResponse | null;
      setCatalogDbState(payload?.data?.databaseState ?? 'ready');
      setCatalogItems(payload?.data?.items ?? []);
    } catch (err: unknown) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setCatalogError('Falha de conexão ao pesquisar o catálogo.');
      setCatalogItems([]);
    } finally {
      if (!controller.signal.aborted) {
        setCatalogLoading(false);
      }
    }
  }

  async function handleSelectCatalogVehicle(vehicleId: string) {
    vehicleAbortRef.current?.abort();
    const controller = new AbortController();
    vehicleAbortRef.current = controller;

    setPickerOpen(false);
    setVehicleLoading(true);
    setVehicleError(null);

    try {
      const response = await fetch(`/api/v1/vehicles/${encodeURIComponent(vehicleId)}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      const body: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) return;

      if (!response.ok) {
        const envelope = body as Partial<ApiErrorEnvelope> | null;
        setVehicleError({
          message:
            envelope?.error?.message ?? 'Não foi possível carregar os dados do veículo escolhido.',
          requestId: envelope?.error?.requestId,
        });
        return;
      }

      const detail = (body as VehicleDetailResponse | null)?.data;
      if (detail?.vehicle) {
        applyLoadedVehicleDetail(detail);
      } else {
        setVehicleError({
          message: 'Resposta inválida ao carregar premissas do veículo.',
        });
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setVehicleError({
        message: 'Falha de conexão ao carregar os dados reais do veículo.',
      });
    } finally {
      if (!controller.signal.aborted) {
        setVehicleLoading(false);
      }
    }
  }

  function handleOpenPicker() {
    setPickerOpen(true);
    setCatalogQueryText('');
    void runCatalogSearch('');
  }

  function handleClosePicker() {
    setPickerOpen(false);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    catalogAbortRef.current?.abort();
  }

  function handleCatalogQueryChange(nextValue: string) {
    setCatalogQueryText(nextValue);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
    }
    searchTimerRef.current = window.setTimeout(() => {
      searchTimerRef.current = null;
      void runCatalogSearch(nextValue.trim());
    }, 180);
  }

  function handleClearLoadedVehicle() {
    vehicleAbortRef.current?.abort();
    setLoadedVehicle(null);
    setVehicleError(null);
    setVehicleLoading(false);
    setFinance((s) => ({ ...s, vehiclePriceBrl: '' }));
    setConsortium((s) => ({ ...s, creditAmountBrl: '' }));
    setOwnership((s) => ({ ...s, acquisitionOutflowTotalBrl: '' }));
    setFuel((s) => ({ ...s, consumptionValue: '' }));
  }

  const activeResult = resultsByTab[activeTab] ?? null;

  function resetCurrentTab() {
    setFieldErrors({});
    setRequestError(null);
    setShowFullSchedule(false);
    setResultsByTab((prev) => ({ ...prev, [activeTab]: undefined }));
    if (activeTab === 'finance') setFinance(INITIAL_FINANCE);
    if (activeTab === 'amortization') setAmortization(INITIAL_AMORTIZATION);
    if (activeTab === 'consortium') setConsortium(INITIAL_CONSORTIUM);
    if (activeTab === 'fuel') setFuel(INITIAL_FUEL);
    if (activeTab === 'ownership') setOwnership(INITIAL_OWNERSHIP);
  }

  function fillHypotheticalExample() {
    setFieldErrors({});
    setRequestError(null);
    if (activeTab === 'finance') {
      setFinance({
        vehiclePriceBrl: '80000.00',
        downPaymentBrl: '20000.00',
        financedFeesBrl: '0.00',
        termMonths: '48',
        monthlyInterestRatePercent: '1.49',
        system: 'price',
      });
    } else if (activeTab === 'amortization') {
      setAmortization({
        currentBalanceBrl: '45000.00',
        remainingTermMonths: '36',
        monthlyInterestRatePercent: '1.49',
        extraPaymentBrl: '10000.00',
        system: 'price',
        mode: 'reduce_term',
        effectiveDate: getTodayIsoDate(),
      });
    } else if (activeTab === 'consortium') {
      setConsortium({
        creditAmountBrl: '80000.00',
        adminFeeTotalPercent: '15.00',
        reserveFundTotalPercent: '2.00',
        monthlyInsurancePercent: '0.05',
        termMonths: '72',
        ownBidBrl: '15000.00',
        embeddedBidBrl: '0.00',
        bidMode: 'reduce_installment',
      });
    } else if (activeTab === 'fuel') {
      setFuel({
        distanceKm: '1200',
        fuelType: 'gasoline',
        consumptionValue: '12.5',
        consumptionUnit: 'km/l',
        energyPriceBrl: '6.19',
        periodLabel: 'Mensal',
      });
    } else {
      setOwnership({
        accountingMode: 'cashflow',
        periodMonths: '12',
        acquisitionOutflowTotalBrl: '21000.00',
        depreciationTotalBrl: '',
        financingInterestTotalBrl: '',
        fuelTotalBrl: '6600.00',
        maintenanceTotalBrl: '1800.00',
        insuranceTotalBrl: '3200.00',
        taxesAndIpvaTotalBrl: '2400.00',
        parkingAndTollsTotalBrl: '1200.00',
        otherOperatingTotalBrl: '0.00',
        totalDistanceKm: '15000',
      });
    }
  }

  function validateAndBuildPayload(type: SimulatorType): {
    payload?:
      | FinancePayload
      | AmortizationPayload
      | ConsortiumPayload
      | FuelPayload
      | OwnershipPayload;
    errors: Record<string, string>;
  } {
    const errors: Record<string, string> = {};

    if (type === 'finance') {
      if (!isPositiveDecimal(finance.vehiclePriceBrl)) {
        errors.vehiclePriceBrl = 'Informe um valor positivo para o veículo.';
      }
      if (!isNonNegativeDecimal(finance.downPaymentBrl || '0')) {
        errors.downPaymentBrl = 'A entrada deve ser maior ou igual a zero.';
      }
      if (!isNonNegativeDecimal(finance.financedFeesBrl || '0')) {
        errors.financedFeesBrl = 'Os encargos financiados devem ser maiores ou iguais a zero.';
      }
      if (!isPositiveInt(finance.termMonths, 360)) {
        errors.termMonths = 'Informe um prazo inteiro entre 1 e 360 meses.';
      }
      if (!isNonNegativeDecimal(finance.monthlyInterestRatePercent)) {
        errors.monthlyInterestRatePercent = 'Informe uma taxa mensal válida (0% a 30%).';
      }
      if (
        !errors.vehiclePriceBrl &&
        !errors.downPaymentBrl &&
        Number(normalizeDecimalInput(finance.downPaymentBrl || '0')) >
          Number(normalizeDecimalInput(finance.vehiclePriceBrl))
      ) {
        errors.downPaymentBrl = 'A entrada não pode ser maior que o valor do veículo.';
      }
      if (Object.keys(errors).length > 0) return { errors };
      return {
        errors,
        payload: {
          vehiclePriceBrl: normalizeDecimalInput(finance.vehiclePriceBrl),
          downPaymentBrl: normalizeDecimalInput(finance.downPaymentBrl || '0'),
          financedFeesBrl: normalizeDecimalInput(finance.financedFeesBrl || '0'),
          termMonths: Number(finance.termMonths.trim()),
          monthlyInterestRatePercent: normalizeDecimalInput(finance.monthlyInterestRatePercent),
          system: finance.system,
        },
      };
    }

    if (type === 'amortization') {
      if (!isPositiveDecimal(amortization.currentBalanceBrl)) {
        errors.currentBalanceBrl = 'Informe o saldo devedor atual (> 0).';
      }
      if (!isPositiveInt(amortization.remainingTermMonths, 360)) {
        errors.remainingTermMonths = 'Informe as parcelas restantes (1 a 360).';
      }
      if (!isNonNegativeDecimal(amortization.monthlyInterestRatePercent)) {
        errors.monthlyInterestRatePercent = 'Informe a taxa mensal efetiva (%).';
      }
      if (!isPositiveDecimal(amortization.extraPaymentBrl)) {
        errors.extraPaymentBrl = 'Informe um aporte extraordinário positivo.';
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(amortization.effectiveDate.trim())) {
        errors.effectiveDate = 'Informe uma data válida (AAAA-MM-DD).';
      }
      if (
        !errors.currentBalanceBrl &&
        !errors.extraPaymentBrl &&
        Number(normalizeDecimalInput(amortization.extraPaymentBrl)) >
          Number(normalizeDecimalInput(amortization.currentBalanceBrl))
      ) {
        errors.extraPaymentBrl = 'O aporte não pode exceder o saldo devedor atual.';
      }
      if (Object.keys(errors).length > 0) return { errors };
      return {
        errors,
        payload: {
          currentBalanceBrl: normalizeDecimalInput(amortization.currentBalanceBrl),
          remainingTermMonths: Number(amortization.remainingTermMonths.trim()),
          monthlyInterestRatePercent: normalizeDecimalInput(
            amortization.monthlyInterestRatePercent,
          ),
          extraPaymentBrl: normalizeDecimalInput(amortization.extraPaymentBrl),
          system: amortization.system,
          mode: amortization.mode,
          effectiveDate: amortization.effectiveDate.trim(),
        },
      };
    }

    if (type === 'consortium') {
      if (!isPositiveDecimal(consortium.creditAmountBrl)) {
        errors.creditAmountBrl = 'Informe um valor positivo para a carta de crédito.';
      }
      if (!isNonNegativeDecimal(consortium.adminFeeTotalPercent)) {
        errors.adminFeeTotalPercent = 'Informe a taxa de administração total (%).';
      }
      if (!isNonNegativeDecimal(consortium.reserveFundTotalPercent || '0')) {
        errors.reserveFundTotalPercent = 'Fundo de reserva deve ser >= 0%.';
      }
      if (!isNonNegativeDecimal(consortium.monthlyInsurancePercent || '0')) {
        errors.monthlyInsurancePercent = 'Seguro mensal deve ser >= 0%.';
      }
      if (!isPositiveInt(consortium.termMonths, 240)) {
        errors.termMonths = 'Informe um prazo inteiro entre 1 e 240 meses.';
      }
      if (!isNonNegativeDecimal(consortium.ownBidBrl || '0')) {
        errors.ownBidBrl = 'Lance próprio deve ser >= 0.';
      }
      if (!isNonNegativeDecimal(consortium.embeddedBidBrl || '0')) {
        errors.embeddedBidBrl = 'Lance embutido deve ser >= 0.';
      }
      if (Object.keys(errors).length > 0) return { errors };
      return {
        errors,
        payload: {
          creditAmountBrl: normalizeDecimalInput(consortium.creditAmountBrl),
          termMonths: Number(consortium.termMonths.trim()),
          adminFeeTotalPercent: normalizeDecimalInput(consortium.adminFeeTotalPercent),
          reserveFundTotalPercent: normalizeDecimalInput(consortium.reserveFundTotalPercent || '0'),
          monthlyInsurancePercent: normalizeDecimalInput(consortium.monthlyInsurancePercent || '0'),
          ownBidBrl: normalizeDecimalInput(consortium.ownBidBrl || '0'),
          embeddedBidBrl: normalizeDecimalInput(consortium.embeddedBidBrl || '0'),
          bidMode: consortium.bidMode,
        },
      };
    }

    if (type === 'fuel') {
      if (!isPositiveDecimal(fuel.distanceKm)) {
        errors.distanceKm = 'Informe uma distância positiva em km.';
      }
      if (!isPositiveDecimal(fuel.consumptionValue)) {
        errors.consumptionValue = 'Informe o consumo médio (> 0).';
      }
      if (!isPositiveDecimal(fuel.energyPriceBrl)) {
        errors.energyPriceBrl = 'Informe o preço unitário em R$ (> 0).';
      }
      if (fuel.fuelType === 'electric' && fuel.consumptionUnit !== 'kWh/100km') {
        errors.consumptionUnit = 'Veículos elétricos devem usar kWh/100km.';
      }
      if (
        (fuel.fuelType === 'gasoline' ||
          fuel.fuelType === 'ethanol' ||
          fuel.fuelType === 'flex' ||
          fuel.fuelType === 'diesel') &&
        fuel.consumptionUnit !== 'km/l'
      ) {
        errors.consumptionUnit = 'Combustíveis líquidos devem usar km/l.';
      }
      if (Object.keys(errors).length > 0) return { errors };
      return {
        errors,
        payload: {
          distanceKm: normalizeDecimalInput(fuel.distanceKm),
          fuelType: fuel.fuelType,
          consumptionValue: normalizeDecimalInput(fuel.consumptionValue),
          consumptionUnit: fuel.consumptionUnit,
          energyPriceBrl: normalizeDecimalInput(fuel.energyPriceBrl),
          cycleLabel: 'user_custom',
          periodLabel: fuel.periodLabel.trim() || 'Período informado',
        },
      };
    }

    // ownership
    if (!isPositiveInt(ownership.periodMonths, 240)) {
      errors.periodMonths = 'Informe um período inteiro entre 1 e 240 meses.';
    }
    const optionalNumericKeys: Array<
      keyof Omit<OwnershipFormState, 'accountingMode' | 'periodMonths' | 'totalDistanceKm'>
    > = [
      'acquisitionOutflowTotalBrl',
      'depreciationTotalBrl',
      'financingInterestTotalBrl',
      'fuelTotalBrl',
      'maintenanceTotalBrl',
      'insuranceTotalBrl',
      'taxesAndIpvaTotalBrl',
      'parkingAndTollsTotalBrl',
      'otherOperatingTotalBrl',
    ];
    for (const key of optionalNumericKeys) {
      if (ownership[key].trim().length > 0 && !isNonNegativeDecimal(ownership[key])) {
        errors[key] = 'Informe um valor maior ou igual a zero.';
      }
    }
    if (ownership.totalDistanceKm.trim().length > 0 && !isPositiveDecimal(ownership.totalDistanceKm)) {
      errors.totalDistanceKm = 'A distância total deve ser estritamente positiva.';
    }
    if (Object.keys(errors).length > 0) return { errors };

    return {
      errors,
      payload: {
        periodMonths: Number(ownership.periodMonths.trim()),
        accountingMode: ownership.accountingMode,
        acquisitionOutflowTotalBrl:
          ownership.accountingMode === 'cashflow'
            ? optionalDecimalOrNull(ownership.acquisitionOutflowTotalBrl)
            : null,
        depreciationTotalBrl:
          ownership.accountingMode === 'economic'
            ? optionalDecimalOrNull(ownership.depreciationTotalBrl)
            : null,
        financingInterestTotalBrl:
          ownership.accountingMode === 'economic'
            ? optionalDecimalOrNull(ownership.financingInterestTotalBrl)
            : null,
        fuelTotalBrl: optionalDecimalOrNull(ownership.fuelTotalBrl),
        maintenanceTotalBrl: optionalDecimalOrNull(ownership.maintenanceTotalBrl),
        insuranceTotalBrl: optionalDecimalOrNull(ownership.insuranceTotalBrl),
        taxesAndIpvaTotalBrl: optionalDecimalOrNull(ownership.taxesAndIpvaTotalBrl),
        parkingAndTollsTotalBrl: optionalDecimalOrNull(ownership.parkingAndTollsTotalBrl),
        otherOperatingTotalBrl: optionalDecimalOrNull(ownership.otherOperatingTotalBrl),
        totalDistanceKm: optionalDecimalOrNull(ownership.totalDistanceKm),
      },
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRequestError(null);
    setShowFullSchedule(false);

    const { payload, errors } = validateAndBuildPayload(activeTab);
    setFieldErrors(errors);
    if (!payload || Object.keys(errors).length > 0) {
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`/api/v1/simulations/${activeTab}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const body: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const envelope = body as Partial<ApiErrorEnvelope> | null;
        const apiError = envelope?.error;
        if (apiError?.fieldErrors && apiError.fieldErrors.length > 0) {
          const nextFieldErrors: Record<string, string> = {};
          for (const item of apiError.fieldErrors) {
            nextFieldErrors[item.field] = item.message;
          }
          setFieldErrors(nextFieldErrors);
        }
        setRequestError({
          message:
            apiError?.message ??
            'Não foi possível processar a simulação no servidor. Verifique as premissas informadas.',
          requestId: apiError?.requestId,
        });
        return;
      }

      const normalized = normalizeSimulationResponse(activeTab, body);
      setResultsByTab((prev) => ({ ...prev, [activeTab]: normalized }));
      setLastPayloadByTab((prev) => ({
        ...prev,
        [activeTab]: payload as unknown as Record<string, unknown>,
      }));
    } catch {
      setRequestError({
        message:
          'Falha de conexão ao consultar o motor de simulação. Tente novamente em instantes.',
      });
    } finally {
      setLoading(false);
    }
  }

  const activeTabInfo = SIMULATOR_TABS.find((t) => t.id === activeTab) ?? SIMULATOR_TABS[0]!;

  const visibleScheduleRows =
    activeResult && activeResult.schedule.length > 0
      ? showFullSchedule || activeResult.schedule.length <= 10
        ? activeResult.schedule
        : [...activeResult.schedule.slice(0, 6), ...activeResult.schedule.slice(-3)]
      : [];

  const compositionSegments = deriveCompositionSegments(activeResult);

  const hasFinanceOptionalSignal =
    Boolean(fieldErrors.financedFeesBrl) ||
    (finance.financedFeesBrl.trim() !== '' &&
      finance.financedFeesBrl.trim() !== '0' &&
      finance.financedFeesBrl.trim() !== '0.00');
  const financeOptionalExpanded = showOptionalParams || hasFinanceOptionalSignal;

  const hasConsortiumOptionalSignal =
    Boolean(
      fieldErrors.reserveFundTotalPercent ||
        fieldErrors.monthlyInsurancePercent ||
        fieldErrors.ownBidBrl ||
        fieldErrors.embeddedBidBrl,
    ) ||
    [
      consortium.reserveFundTotalPercent,
      consortium.monthlyInsurancePercent,
      consortium.ownBidBrl,
      consortium.embeddedBidBrl,
    ].some((v) => v.trim() !== '' && v.trim() !== '0' && v.trim() !== '0.00');
  const consortiumOptionalExpanded = showOptionalParams || hasConsortiumOptionalSignal;

  const hasOwnershipOptionalSignal =
    Boolean(
      fieldErrors.parkingAndTollsTotalBrl ||
        fieldErrors.otherOperatingTotalBrl ||
        fieldErrors.totalDistanceKm,
    ) ||
    [
      ownership.parkingAndTollsTotalBrl,
      ownership.otherOperatingTotalBrl,
      ownership.totalDistanceKm,
    ].some((v) => v.trim().length > 0);
  const ownershipOptionalExpanded = showOptionalParams || hasOwnershipOptionalSignal;

  return (
    <div className="space-y-6">
      {/* Architectural Vehicle Pre-fill Strip (light studio surface, subtle Ruby hairline) */}
      <div className="min-h-[86px] rounded-[14px] border border-white/[0.07] border-l-2 border-l-rpm-ruby-light bg-rpm-surface/75 px-4 py-4 sm:px-5 space-y-3.5">
        {vehicleLoading ? (
          <div
            role="status"
            aria-label="Carregando premissas reais do veículo"
            className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-3.5 w-48" />
              <Skeleton className="h-5 w-72 max-w-full" />
            </div>
            <Skeleton className="h-9 w-36 rounded-[10px]" />
          </div>
        ) : loadedVehicle ? (
          <div className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="ruby" className="text-[11px]">
                    <Database className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Base real RPM</span>
                  </Badge>
                  <span className="font-mono text-[11px] text-rpm-secondary tabular-nums">
                    {formatYearTag(loadedVehicle.vehicle.modelYear, loadedVehicle.vehicle.isZeroKm)}
                  </span>
                  {loadedVehicle.vehicle.fipeCode ? (
                    <span className="font-mono text-[11px] text-rpm-muted tabular-nums">
                      FIPE {loadedVehicle.vehicle.fipeCode}
                    </span>
                  ) : null}
                  {loadedVehicle.vehicle.latestFipeReferenceMonth ? (
                    <span className="font-mono text-[11px] text-rpm-muted tabular-nums">
                      Ref. {loadedVehicle.vehicle.latestFipeReferenceMonth}
                    </span>
                  ) : null}
                </div>

                <div className="font-[family-name:var(--font-display)] text-base font-semibold tracking-[-0.015em] text-rpm-text leading-snug">
                  {loadedVehicle.vehicle.manufacturer} {loadedVehicle.vehicle.model}{' '}
                  <span className="font-normal text-rpm-label">
                    {loadedVehicle.vehicle.versionName}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="font-mono tabular-nums text-rpm-secondary">
                    {loadedVehicle.vehicle.latestFipePriceBrl &&
                    isPositiveDecimal(loadedVehicle.vehicle.latestFipePriceBrl) ? (
                      <>
                        FIPE:{' '}
                        <strong className="font-semibold text-rpm-text">
                          {formatBrlDisplay(loadedVehicle.vehicle.latestFipePriceBrl)}
                        </strong>
                      </>
                    ) : (
                      <span className="text-rpm-warning-text">FIPE indisponível</span>
                    )}
                  </span>

                  {loadedPbevOptions.length > 0 ? (
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-rpm-secondary">
                      <Fuel className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                      <span>PBEV: {loadedPbevOptions[0]!.label}</span>
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button variant="ghost" size="sm" onClick={handleOpenPicker}>
                  <Search className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                  <span>Trocar veículo</span>
                </Button>
                <Button variant="outline" size="sm" onClick={handleClearLoadedVehicle}>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Limpar veículo</span>
                </Button>
              </div>
            </div>

            <p className="border-t border-white/[0.06] pt-2.5 text-[11px] text-rpm-secondary leading-relaxed">
              Premissas iniciais carregadas da base real do RPM. Taxas de juros, seguro, IPVA e
              demais parâmetros permanecem editáveis.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-rpm-ruby-light/30 bg-rpm-ruby/20 text-rpm-ruby-text">
                <Car className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <SectionEyebrow>Carregar premissas de um veículo real</SectionEyebrow>
                <p className="mt-1 text-xs text-rpm-secondary leading-relaxed">
                  Importe valor FIPE e consumo PBEV verificados do catálogo para preencher os campos
                  editáveis sem inventar taxas ou seguros.
                </p>
              </div>
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={pickerOpen ? handleClosePicker : handleOpenPicker}
              className="shrink-0"
            >
              <Search className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
              <span>
                {pickerOpen ? 'Fechar busca' : 'Selecionar veículo do catálogo'}
              </span>
            </Button>
          </div>
        )}

        {vehicleError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-rpm-error/35 bg-rpm-danger-well px-3.5 py-2.5 text-xs text-rpm-error-text"
          >
            <div className="space-y-0.5">
              <p>{vehicleError.message}</p>
              {vehicleError.requestId ? (
                <p className="font-mono text-[11px] text-rpm-secondary">
                  Ref.: {vehicleError.requestId}
                </p>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {initialVehicleId ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleSelectCatalogVehicle(initialVehicleId)}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tentar novamente</span>
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" onClick={() => setVehicleError(null)}>
                Fechar
              </Button>
            </div>
          </div>
        ) : null}

        {pickerOpen ? (
          <div className="rounded-[12px] border border-rpm-ruby-light/35 bg-rpm-inset p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <label htmlFor={pickerInputId} className="sr-only">
                Buscar veículo real no catálogo
              </label>
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-rpm-ruby-text"
                  aria-hidden="true"
                />
                <input
                  id={pickerInputId}
                  type="search"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-controls={pickerListboxId}
                  aria-expanded={pickerOpen}
                  aria-label="Buscar veículo real no catálogo"
                  value={catalogQueryText}
                  autoFocus
                  onChange={(e) => handleCatalogQueryChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') handleClosePicker();
                  }}
                  placeholder="Digite fabricante, modelo, versão, ano ou código FIPE..."
                  className="rpm-input pl-9 pr-3 text-xs"
                />
              </div>
              <Button variant="ghost" size="sm" onClick={handleClosePicker}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Fechar</span>
              </Button>
            </div>

            <div className="max-h-64 overflow-y-auto">
              {catalogLoading ? (
                <div className="space-y-1.5" role="status" aria-label="Buscando veículos reais">
                  <Skeleton className="h-11 w-full rounded-[8px]" />
                  <Skeleton className="h-11 w-full rounded-[8px]" />
                  <Skeleton className="h-11 w-full rounded-[8px]" />
                </div>
              ) : catalogError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 p-2 text-xs text-rpm-error"
                >
                  <span>{catalogError}</span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void runCatalogSearch(catalogQueryText.trim())}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tentar novamente</span>
                  </Button>
                </div>
              ) : catalogDbState !== 'ready' ? (
                <p className="p-2 text-xs text-rpm-secondary">
                  {catalogDbState === 'not_configured'
                    ? 'Banco PostgreSQL não conectado neste ambiente.'
                    : 'Catálogo sem versões ativas no momento.'}
                </p>
              ) : catalogItems.length === 0 ? (
                <p className="p-2 text-xs text-rpm-secondary">
                  Nenhum veículo encontrado para &ldquo;{catalogQueryText.trim()}&rdquo;.
                </p>
              ) : (
                <ul
                  id={pickerListboxId}
                  role="listbox"
                  aria-label="Resultados do catálogo para pré-preenchimento"
                  className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
                >
                  {catalogItems.map((item) => (
                    <li key={item.id} role="none">
                      <button
                        type="button"
                        role="option"
                        aria-selected={loadedVehicle?.vehicle.id === item.id}
                        onClick={() => void handleSelectCatalogVehicle(item.id)}
                        className="flex min-h-[44px] w-full items-start justify-between gap-2 rounded-[9px] border border-white/[0.08] bg-rpm-surface px-3 py-2.5 text-left text-xs transition-colors duration-[150ms] hover:border-rpm-ruby-light/50 hover:bg-rpm-raised cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-rpm-text">
                            {item.manufacturer} {item.model}{' '}
                            <span className="font-mono text-[11px] text-rpm-secondary">
                              ({formatYearTag(item.modelYear, item.isZeroKm)})
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-rpm-muted">
                            {item.versionName}
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                          <div className="text-rpm-text">
                            {item.latestFipePriceBrl
                              ? formatBrlDisplay(item.latestFipePriceBrl)
                              : 'Sem FIPE'}
                          </div>
                          {item.pbevUrbanKmL ? (
                            <div className="text-[11px] text-rpm-secondary">
                              PBEV {item.pbevUrbanKmL.replace('.', ',')}
                            </div>
                          ) : null}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Collapsible Saved Simulations Bar (Authenticated only, lazily loaded on expand) */}
      {authenticated ? (
        <div className="rounded-[14px] border border-white/[0.07] bg-rpm-surface/75">
          <button
            type="button"
            aria-expanded={savedSimsOpen}
            onClick={handleToggleSavedSimulations}
            className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-[14px] px-4 py-3 text-left transition-colors duration-[150ms] hover:bg-white/[0.03] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-xs font-medium text-rpm-text">
              <Bookmark className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
              <span>Simulações salvas</span>
              {savedSimsLoaded ? (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {savedSimulations.length}
                </Badge>
              ) : null}
            </span>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-rpm-secondary transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                savedSimsOpen && 'scale-y-[-1]',
              )}
              aria-hidden="true"
            />
          </button>

          {savedSimsOpen ? (
            <div className="border-t border-white/[0.06] px-4 py-3 space-y-2">
              {savedSimsLoading ? (
                <div className="space-y-2" role="status" aria-label="Carregando simulações salvas">
                  <Skeleton className="h-12 w-full rounded-[9px]" />
                  <Skeleton className="h-12 w-full rounded-[9px]" />
                </div>
              ) : savedSimsError ? (
                <ErrorState
                  title="Não foi possível carregar simulações salvas"
                  message={savedSimsError}
                  onRetry={() => {
                    void loadSavedSimulations();
                  }}
                />
              ) : savedSimulations.length === 0 ? (
                <p className="text-xs text-rpm-secondary">
                  Nenhuma simulação salva ainda. Execute qualquer cálculo abaixo e clique em{' '}
                  <strong className="text-rpm-text">Salvar simulação</strong>.
                </p>
              ) : (
                <ul className="divide-y divide-white/[0.06]" role="list">
                  {savedSimulations.map((item) => {
                    const typeLabel =
                      SAVED_SIMULATION_TYPE_LABELS[item.simulationType] ?? item.simulationType;
                    const displayTitle = item.title?.trim() || typeLabel;
                    const headlineVal =
                      typeof item.resultSummarySnapshot?.headlineValue === 'string'
                        ? item.resultSummarySnapshot.headlineValue
                        : null;

                    return (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="ruby" className="px-2 py-0 text-[11px]">
                              {typeLabel}
                            </Badge>
                            <Badge variant="outline" className="font-mono px-2 py-0 text-[11px]">
                              {item.formulaVersion}
                            </Badge>
                            <span className="font-mono text-[11px] text-rpm-muted">
                              {formatSavedSimDatePtBr(item.createdAt)}
                            </span>
                          </div>
                          <div className="truncate text-xs font-medium text-rpm-text">
                            {displayTitle}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-rpm-secondary">
                            {item.vehicleLabel ? (
                              <span className="truncate">{item.vehicleLabel}</span>
                            ) : null}
                            {headlineVal ? (
                              <span className="font-mono font-medium text-rpm-label tabular-nums">
                                {headlineVal}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={deletingSavedSimId === item.id}
                          aria-label={`Excluir simulação salva ${displayTitle}`}
                          onClick={() => void handleDeleteSavedSimulation(item.id)}
                          className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-[8px] border border-white/[0.08] text-rpm-secondary transition-colors duration-[150ms] hover:border-rpm-error/45 hover:bg-rpm-danger-surface hover:text-rpm-error-text disabled:opacity-45 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      <Tabs
        value={activeTab}
        onValueChange={(next) => {
          setActiveTab(next as SimulatorType);
          setFieldErrors({});
          setRequestError(null);
          setShowFullSchedule(false);
          setShowOptionalParams(false);
        }}
        className="space-y-5"
      >
        <div className="border-b border-white/[0.06] pb-3">
          <TabsList aria-label="Tipos de simuladores automotivos">
            {SIMULATOR_TABS.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id}>
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {SIMULATOR_TABS.map((tab) => (
          <TabsContent key={tab.id} value={tab.id} className="mt-0">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)] lg:items-start">
              {/* Left Column: Configuration & Premises */}
              <Card className="border-white/[0.07] bg-rpm-surface/85 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <SectionEyebrow>Configuração e premissas</SectionEyebrow>
                    <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-medium tracking-[-0.02em] text-rpm-text">
                      {activeTabInfo.label}
                    </h2>
                    <p className="mt-1 text-xs text-rpm-secondary leading-relaxed">
                      {activeTabInfo.subtitle}
                    </p>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-2 border-b border-white/[0.06] pb-4">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={fillHypotheticalExample}
                    disabled={loading}
                  >
                    <Sparkles className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                    Preencher exemplo hipotético
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={resetCurrentTab}
                    disabled={loading}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Limpar
                  </Button>
                </div>

                <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
                  {tab.id === 'finance' ? (
                    <>
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Valor do veículo"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="Ex.: 80000.00"
                          value={finance.vehiclePriceBrl}
                          onChange={(e) =>
                            setFinance((s) => ({ ...s, vehiclePriceBrl: e.target.value }))
                          }
                          error={fieldErrors.vehiclePriceBrl}
                        />
                        <SimulatorInput
                          label="Entrada"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="0.00"
                          value={finance.downPaymentBrl}
                          onChange={(e) =>
                            setFinance((s) => ({ ...s, downPaymentBrl: e.target.value }))
                          }
                          error={fieldErrors.downPaymentBrl}
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Prazo"
                          suffix="meses"
                          inputMode="numeric"
                          placeholder="Ex.: 48"
                          value={finance.termMonths}
                          onChange={(e) =>
                            setFinance((s) => ({ ...s, termMonths: e.target.value }))
                          }
                          error={fieldErrors.termMonths}
                        />
                        <SimulatorInput
                          label="Taxa mensal efetiva"
                          suffix="% a.m."
                          inputMode="decimal"
                          placeholder="Ex.: 1.49"
                          value={finance.monthlyInterestRatePercent}
                          onChange={(e) =>
                            setFinance((s) => ({
                              ...s,
                              monthlyInterestRatePercent: e.target.value,
                            }))
                          }
                          error={fieldErrors.monthlyInterestRatePercent}
                        />
                      </div>
                      <SimulatorSelect
                        label="Sistema de amortização"
                        value={finance.system}
                        onChange={(e) =>
                          setFinance((s) => ({
                            ...s,
                            system: e.target.value as 'price' | 'sac',
                          }))
                        }
                        options={[
                          { value: 'price', label: 'Tabela Price (parcelas fixas)' },
                          { value: 'sac', label: 'SAC (amortização constante)' },
                        ]}
                        error={fieldErrors.system}
                      />

                      {/* Discreet expandable secondary parameters (hairline disclosure) */}
                      <div className="border-t border-white/[0.06] pt-2">
                        <button
                          type="button"
                          aria-expanded={financeOptionalExpanded}
                          onClick={() => setShowOptionalParams((prev) => !prev)}
                          className="flex min-h-[40px] w-full items-center justify-between gap-2 py-2 text-left text-xs font-medium text-rpm-secondary transition-colors duration-[150ms] hover:text-rpm-text cursor-pointer"
                        >
                          <span>Encargos extras financiados (opcional)</span>
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 text-rpm-muted transition-transform duration-[200ms]',
                              financeOptionalExpanded && 'scale-y-[-1]',
                            )}
                            aria-hidden="true"
                          />
                        </button>
                        {financeOptionalExpanded ? (
                          <div className="pt-2">
                            <SimulatorInput
                              label="Encargos financiados"
                              prefix="R$"
                              inputMode="decimal"
                              placeholder="0.00"
                              value={finance.financedFeesBrl}
                              onChange={(e) =>
                                setFinance((s) => ({ ...s, financedFeesBrl: e.target.value }))
                              }
                              error={fieldErrors.financedFeesBrl}
                              hint="Tarifas explicitamente incorporadas ao saldo financiado"
                            />
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : null}

                  {tab.id === 'amortization' ? (
                    <>
                      <SimulatorInput
                        label="Saldo devedor atual"
                        prefix="R$"
                        inputMode="decimal"
                        placeholder="Ex.: 45000.00"
                        value={amortization.currentBalanceBrl}
                        onChange={(e) =>
                          setAmortization((s) => ({ ...s, currentBalanceBrl: e.target.value }))
                        }
                        error={fieldErrors.currentBalanceBrl}
                      />
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Parcelas restantes"
                          suffix="meses"
                          inputMode="numeric"
                          placeholder="Ex.: 36"
                          value={amortization.remainingTermMonths}
                          onChange={(e) =>
                            setAmortization((s) => ({
                              ...s,
                              remainingTermMonths: e.target.value,
                            }))
                          }
                          error={fieldErrors.remainingTermMonths}
                        />
                        <SimulatorInput
                          label="Taxa mensal efetiva"
                          suffix="% a.m."
                          inputMode="decimal"
                          placeholder="Ex.: 1.49"
                          value={amortization.monthlyInterestRatePercent}
                          onChange={(e) =>
                            setAmortization((s) => ({
                              ...s,
                              monthlyInterestRatePercent: e.target.value,
                            }))
                          }
                          error={fieldErrors.monthlyInterestRatePercent}
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Aporte extraordinário"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="Ex.: 10000.00"
                          value={amortization.extraPaymentBrl}
                          onChange={(e) =>
                            setAmortization((s) => ({ ...s, extraPaymentBrl: e.target.value }))
                          }
                          error={fieldErrors.extraPaymentBrl}
                        />
                        <SimulatorInput
                          label="Data efetiva do aporte"
                          type="date"
                          value={amortization.effectiveDate}
                          onChange={(e) =>
                            setAmortization((s) => ({ ...s, effectiveDate: e.target.value }))
                          }
                          error={fieldErrors.effectiveDate}
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorSelect
                          label="Sistema do contrato"
                          value={amortization.system}
                          onChange={(e) =>
                            setAmortization((s) => ({
                              ...s,
                              system: e.target.value as 'price' | 'sac',
                            }))
                          }
                          options={[
                            { value: 'price', label: 'Tabela Price' },
                            { value: 'sac', label: 'SAC' },
                          ]}
                        />
                        <SimulatorSelect
                          label="Objetivo da amortização"
                          value={amortization.mode}
                          onChange={(e) =>
                            setAmortization((s) => ({
                              ...s,
                              mode: e.target.value as 'reduce_term' | 'reduce_installment',
                            }))
                          }
                          options={[
                            { value: 'reduce_term', label: 'Reduzir prazo' },
                            { value: 'reduce_installment', label: 'Reduzir parcela' },
                          ]}
                        />
                      </div>
                    </>
                  ) : null}

                  {tab.id === 'consortium' ? (
                    <>
                      <SimulatorInput
                        label="Carta de crédito"
                        prefix="R$"
                        inputMode="decimal"
                        placeholder="Ex.: 80000.00"
                        value={consortium.creditAmountBrl}
                        onChange={(e) =>
                          setConsortium((s) => ({ ...s, creditAmountBrl: e.target.value }))
                        }
                        error={fieldErrors.creditAmountBrl}
                      />
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Prazo total"
                          suffix="meses"
                          inputMode="numeric"
                          placeholder="Ex.: 72"
                          value={consortium.termMonths}
                          onChange={(e) =>
                            setConsortium((s) => ({ ...s, termMonths: e.target.value }))
                          }
                          error={fieldErrors.termMonths}
                        />
                        <SimulatorInput
                          label="Taxa de administração total"
                          suffix="%"
                          inputMode="decimal"
                          placeholder="Ex.: 15.00"
                          value={consortium.adminFeeTotalPercent}
                          onChange={(e) =>
                            setConsortium((s) => ({
                              ...s,
                              adminFeeTotalPercent: e.target.value,
                            }))
                          }
                          error={fieldErrors.adminFeeTotalPercent}
                        />
                      </div>

                      <div className="border-t border-white/[0.06] pt-2">
                        <button
                          type="button"
                          aria-expanded={consortiumOptionalExpanded}
                          onClick={() => setShowOptionalParams((prev) => !prev)}
                          className="flex min-h-[40px] w-full items-center justify-between gap-2 py-2 text-left text-xs font-medium text-rpm-secondary transition-colors duration-[150ms] hover:text-rpm-text cursor-pointer"
                        >
                          <span>Fundo de reserva, seguro e lances (opcional)</span>
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 text-rpm-muted transition-transform duration-[200ms]',
                              consortiumOptionalExpanded && 'scale-y-[-1]',
                            )}
                            aria-hidden="true"
                          />
                        </button>
                        {consortiumOptionalExpanded ? (
                          <div className="pt-2 space-y-3.5">
                            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                              <SimulatorInput
                                label="Fundo de reserva total"
                                suffix="%"
                                inputMode="decimal"
                                placeholder="0.00"
                                value={consortium.reserveFundTotalPercent}
                                onChange={(e) =>
                                  setConsortium((s) => ({
                                    ...s,
                                    reserveFundTotalPercent: e.target.value,
                                  }))
                                }
                                error={fieldErrors.reserveFundTotalPercent}
                              />
                              <SimulatorInput
                                label="Seguro mensal"
                                suffix="% a.m."
                                inputMode="decimal"
                                placeholder="0.00"
                                value={consortium.monthlyInsurancePercent}
                                onChange={(e) =>
                                  setConsortium((s) => ({
                                    ...s,
                                    monthlyInsurancePercent: e.target.value,
                                  }))
                                }
                                error={fieldErrors.monthlyInsurancePercent}
                              />
                            </div>
                            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                              <SimulatorInput
                                label="Lance próprio"
                                prefix="R$"
                                inputMode="decimal"
                                placeholder="0.00"
                                value={consortium.ownBidBrl}
                                onChange={(e) =>
                                  setConsortium((s) => ({ ...s, ownBidBrl: e.target.value }))
                                }
                                error={fieldErrors.ownBidBrl}
                              />
                              <SimulatorInput
                                label="Lance embutido"
                                prefix="R$"
                                inputMode="decimal"
                                placeholder="0.00"
                                value={consortium.embeddedBidBrl}
                                onChange={(e) =>
                                  setConsortium((s) => ({
                                    ...s,
                                    embeddedBidBrl: e.target.value,
                                  }))
                                }
                                error={fieldErrors.embeddedBidBrl}
                                hint="Descontado da carta líquida"
                              />
                            </div>
                            <SimulatorSelect
                              label="Aplicação do lance"
                              value={consortium.bidMode}
                              onChange={(e) =>
                                setConsortium((s) => ({
                                  ...s,
                                  bidMode: e.target.value as 'reduce_installment' | 'reduce_term',
                                }))
                              }
                              options={[
                                { value: 'reduce_installment', label: 'Abater valor da parcela' },
                                { value: 'reduce_term', label: 'Abater prazo restante' },
                              ]}
                            />
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : null}

                  {tab.id === 'fuel' ? (
                    <>
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Distância no período"
                          suffix="km"
                          inputMode="decimal"
                          placeholder="Ex.: 1200"
                          value={fuel.distanceKm}
                          onChange={(e) => setFuel((s) => ({ ...s, distanceKm: e.target.value }))}
                          error={fieldErrors.distanceKm}
                        />
                        <SimulatorInput
                          label="Rótulo do período"
                          placeholder="Ex.: Mensal, Viagem"
                          value={fuel.periodLabel}
                          onChange={(e) => setFuel((s) => ({ ...s, periodLabel: e.target.value }))}
                          error={fieldErrors.periodLabel}
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorSelect
                          label="Combustível / propulsão"
                          value={fuel.fuelType}
                          onChange={(e) => {
                            const nextFuel = e.target.value as FuelType;
                            const forcedUnit: ConsumptionUnit =
                              nextFuel === 'electric'
                                ? 'kWh/100km'
                                : nextFuel === 'hybrid'
                                  ? fuel.consumptionUnit
                                  : 'km/l';
                            setFuel((s) => ({
                              ...s,
                              fuelType: nextFuel,
                              consumptionUnit: forcedUnit,
                            }));
                          }}
                          options={[
                            { value: 'gasoline', label: 'Gasolina' },
                            { value: 'ethanol', label: 'Etanol' },
                            { value: 'flex', label: 'Flex (ciclo específico)' },
                            { value: 'diesel', label: 'Diesel' },
                            { value: 'hybrid', label: 'Híbrido' },
                            { value: 'electric', label: 'Elétrico (BEV)' },
                          ]}
                        />
                        <SimulatorSelect
                          label="Unidade de consumo"
                          value={fuel.consumptionUnit}
                          disabled={fuel.fuelType !== 'hybrid'}
                          onChange={(e) =>
                            setFuel((s) => ({
                              ...s,
                              consumptionUnit: e.target.value as ConsumptionUnit,
                            }))
                          }
                          options={[
                            { value: 'km/l', label: 'km/l (líquido)' },
                            { value: 'kWh/100km', label: 'kWh/100km (elétrico)' },
                          ]}
                          error={fieldErrors.consumptionUnit}
                          hint="Unidade alinhada ao combustível"
                        />
                      </div>
                      {loadedPbevOptions.length > 0 ? (
                        <div className="rounded-[12px] border border-white/[0.08] bg-rpm-inset p-3.5 space-y-2">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-rpm-ruby-text">
                            Ciclos PBEV verificados do veículo carregado
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {loadedPbevOptions.map((opt) => {
                              const isSelected =
                                fuel.fuelType === opt.fuelType &&
                                fuel.consumptionUnit === opt.unit &&
                                normalizeDecimalInput(fuel.consumptionValue) === opt.value;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  aria-pressed={isSelected}
                                  onClick={() =>
                                    setFuel((s) => ({
                                      ...s,
                                      fuelType: opt.fuelType,
                                      consumptionUnit: opt.unit,
                                      consumptionValue: opt.value,
                                    }))
                                  }
                                  className={cn(
                                    'inline-flex min-h-[34px] sm:min-h-[32px] items-center rounded-[8px] border px-2.5 font-mono text-[11px] tabular-nums transition-colors duration-[150ms] cursor-pointer',
                                    isSelected
                                      ? 'border-rpm-ruby-light/65 bg-rpm-ruby/30 text-rpm-ruby-soft'
                                      : 'border-white/[0.09] bg-rpm-raised text-rpm-secondary hover:border-white/[0.2] hover:text-rpm-text',
                                  )}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Consumo declarado"
                          suffix={fuel.consumptionUnit}
                          inputMode="decimal"
                          placeholder={fuel.consumptionUnit === 'km/l' ? 'Ex.: 12.5' : 'Ex.: 15.2'}
                          value={fuel.consumptionValue}
                          onChange={(e) =>
                            setFuel((s) => ({ ...s, consumptionValue: e.target.value }))
                          }
                          error={fieldErrors.consumptionValue}
                        />
                        <SimulatorInput
                          label={
                            fuel.consumptionUnit === 'km/l' ? 'Preço por litro' : 'Preço por kWh'
                          }
                          prefix="R$"
                          inputMode="decimal"
                          placeholder={fuel.consumptionUnit === 'km/l' ? 'Ex.: 6.19' : 'Ex.: 0.92'}
                          value={fuel.energyPriceBrl}
                          onChange={(e) =>
                            setFuel((s) => ({ ...s, energyPriceBrl: e.target.value }))
                          }
                          error={fieldErrors.energyPriceBrl}
                        />
                      </div>
                    </>
                  ) : null}

                  {tab.id === 'ownership' ? (
                    <>
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorSelect
                          label="Regime contábil"
                          value={ownership.accountingMode}
                          onChange={(e) => {
                            const nextMode = e.target.value as 'cashflow' | 'economic';
                            setOwnership((s) => ({
                              ...s,
                              accountingMode: nextMode,
                              acquisitionOutflowTotalBrl:
                                nextMode === 'economic' ? '' : s.acquisitionOutflowTotalBrl,
                              depreciationTotalBrl:
                                nextMode === 'cashflow' ? '' : s.depreciationTotalBrl,
                              financingInterestTotalBrl:
                                nextMode === 'cashflow' ? '' : s.financingInterestTotalBrl,
                            }));
                          }}
                          options={[
                            { value: 'cashflow', label: 'Fluxo de caixa (parcelas/compra)' },
                            { value: 'economic', label: 'Custo econômico (depreciação)' },
                          ]}
                          hint="Nunca soma compra integral e depreciação juntas."
                        />
                        <SimulatorInput
                          label="Horizonte de análise"
                          suffix="meses"
                          inputMode="numeric"
                          placeholder="12"
                          value={ownership.periodMonths}
                          onChange={(e) =>
                            setOwnership((s) => ({ ...s, periodMonths: e.target.value }))
                          }
                          error={fieldErrors.periodMonths}
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Aquisição / parcelas no período"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="Opcional"
                          disabled={ownership.accountingMode !== 'cashflow'}
                          value={ownership.acquisitionOutflowTotalBrl}
                          onChange={(e) =>
                            setOwnership((s) => ({
                              ...s,
                              acquisitionOutflowTotalBrl: e.target.value,
                            }))
                          }
                          error={fieldErrors.acquisitionOutflowTotalBrl}
                          hint={
                            ownership.accountingMode === 'cashflow'
                              ? 'Ativo no modo Fluxo de caixa'
                              : 'Excluído no modo Econômico'
                          }
                        />
                        <SimulatorInput
                          label="Depreciação total no período"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="Opcional"
                          disabled={ownership.accountingMode !== 'economic'}
                          value={ownership.depreciationTotalBrl}
                          onChange={(e) =>
                            setOwnership((s) => ({ ...s, depreciationTotalBrl: e.target.value }))
                          }
                          error={fieldErrors.depreciationTotalBrl}
                          hint={
                            ownership.accountingMode === 'economic'
                              ? 'Ativo no modo Custo econômico'
                              : 'Excluído no modo Fluxo de caixa'
                          }
                        />
                      </div>

                      {ownership.accountingMode === 'economic' ? (
                        <SimulatorInput
                          label="Juros de financiamento no período"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="Opcional (somente juros)"
                          value={ownership.financingInterestTotalBrl}
                          onChange={(e) =>
                            setOwnership((s) => ({
                              ...s,
                              financingInterestTotalBrl: e.target.value,
                            }))
                          }
                          error={fieldErrors.financingInterestTotalBrl}
                        />
                      ) : null}

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Combustível / energia no período"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="Opcional"
                          value={ownership.fuelTotalBrl}
                          onChange={(e) =>
                            setOwnership((s) => ({ ...s, fuelTotalBrl: e.target.value }))
                          }
                          error={fieldErrors.fuelTotalBrl}
                        />
                        <SimulatorInput
                          label="Manutenção no período"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="Opcional"
                          value={ownership.maintenanceTotalBrl}
                          onChange={(e) =>
                            setOwnership((s) => ({ ...s, maintenanceTotalBrl: e.target.value }))
                          }
                          error={fieldErrors.maintenanceTotalBrl}
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <SimulatorInput
                          label="Seguro no período"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="Opcional"
                          value={ownership.insuranceTotalBrl}
                          onChange={(e) =>
                            setOwnership((s) => ({ ...s, insuranceTotalBrl: e.target.value }))
                          }
                          error={fieldErrors.insuranceTotalBrl}
                        />
                        <SimulatorInput
                          label="IPVA e impostos no período"
                          prefix="R$"
                          inputMode="decimal"
                          placeholder="Opcional"
                          value={ownership.taxesAndIpvaTotalBrl}
                          onChange={(e) =>
                            setOwnership((s) => ({ ...s, taxesAndIpvaTotalBrl: e.target.value }))
                          }
                          error={fieldErrors.taxesAndIpvaTotalBrl}
                        />
                      </div>

                      <div className="border-t border-white/[0.06] pt-2">
                        <button
                          type="button"
                          aria-expanded={ownershipOptionalExpanded}
                          onClick={() => setShowOptionalParams((prev) => !prev)}
                          className="flex min-h-[40px] w-full items-center justify-between gap-2 py-2 text-left text-xs font-medium text-rpm-secondary transition-colors duration-[150ms] hover:text-rpm-text cursor-pointer"
                        >
                          <span>Despesas adicionais e distância (opcional)</span>
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 text-rpm-muted transition-transform duration-[200ms]',
                              ownershipOptionalExpanded && 'scale-y-[-1]',
                            )}
                            aria-hidden="true"
                          />
                        </button>
                        {ownershipOptionalExpanded ? (
                          <div className="pt-2 space-y-3.5">
                            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                              <SimulatorInput
                                label="Estacionamento e pedágios"
                                prefix="R$"
                                inputMode="decimal"
                                placeholder="Opcional"
                                value={ownership.parkingAndTollsTotalBrl}
                                onChange={(e) =>
                                  setOwnership((s) => ({
                                    ...s,
                                    parkingAndTollsTotalBrl: e.target.value,
                                  }))
                                }
                                error={fieldErrors.parkingAndTollsTotalBrl}
                              />
                              <SimulatorInput
                                label="Outras despesas no período"
                                prefix="R$"
                                inputMode="decimal"
                                placeholder="Opcional"
                                value={ownership.otherOperatingTotalBrl}
                                onChange={(e) =>
                                  setOwnership((s) => ({
                                    ...s,
                                    otherOperatingTotalBrl: e.target.value,
                                  }))
                                }
                                error={fieldErrors.otherOperatingTotalBrl}
                              />
                            </div>

                            <SimulatorInput
                              label="Distância total no período (opcional)"
                              suffix="km"
                              inputMode="decimal"
                              placeholder="Ex.: 15000 (para calcular R$/km)"
                              value={ownership.totalDistanceKm}
                              onChange={(e) =>
                                setOwnership((s) => ({ ...s, totalDistanceKm: e.target.value }))
                              }
                              error={fieldErrors.totalDistanceKm}
                            />
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : null}

                  <div className="pt-2">
                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      loading={loading}
                      className="w-full"
                    >
                      <Calculator className="h-4 w-4" aria-hidden="true" />
                      {loading ? 'Calculando cenário...' : 'Calcular cenário'}
                    </Button>
                  </div>
                </form>
              </Card>

              {/* Right Column (Sticky on desktop): Calm Studio Results, Composition & Calculation Memory */}
              <div className="relative overflow-hidden rounded-[18px] border border-white/[0.09] bg-rpm-surface p-5 sm:p-6 flex flex-col justify-between gap-5 lg:sticky lg:top-20 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_20px_50px_rgba(0,0,0,0.34)]">
                <div aria-hidden="true" className="rpm-hero-rim" />

                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div>
                      <SectionEyebrow>Resultados e memória de cálculo</SectionEyebrow>
                      <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-medium tracking-[-0.02em] text-rpm-text">
                        {activeResult ? activeResult.headlineLabel : 'Aguardando suas premissas'}
                      </h2>
                    </div>
                    {activeResult ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {activeResult.meta.engine} · {activeResult.meta.formulaVersion}
                        </Badge>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={savingSimulation}
                          onClick={() => void handleSaveSimulation()}
                        >
                          <Bookmark className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                          <span>Salvar simulação</span>
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {loading ? (
                    <div className="space-y-4" aria-busy="true" aria-label="Calculando simulação">
                      <Skeleton className="h-12 w-56" />
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <SkeletonCard />
                        <SkeletonCard />
                      </div>
                      <Skeleton className="h-24 w-full" />
                    </div>
                  ) : requestError ? (
                    <ErrorState
                      title="Não foi possível calcular o cenário"
                      message={requestError.message}
                      requestId={requestError.requestId}
                      onRetry={() => setRequestError(null)}
                      retryLabel="Revisar premissas"
                    />
                  ) : activeResult ? (
                    <div
                      key={`${activeTab}-${activeResult.headlineValue}-${activeResult.metrics.length}`}
                      className="space-y-5 rpm-reveal"
                    >
                      {/* Protagonist Financial Headline + Proportional Composition Bar */}
                      <div className="space-y-4 border-t border-white/[0.06] pt-4">
                        <div>
                          <div className="font-mono text-3xl sm:text-[40px] font-medium tracking-[-0.04em] text-rpm-text tabular-nums leading-none">
                            {activeResult.headlineValue}
                          </div>
                          {activeResult.headlineSubtitle ? (
                            <p className="mt-2.5 text-xs text-rpm-secondary leading-relaxed">
                              {activeResult.headlineSubtitle}
                            </p>
                          ) : null}
                        </div>

                        {compositionSegments.length > 0 ? (
                          <div className="space-y-2.5 pt-1">
                            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06] gap-[2px]">
                              {compositionSegments.map((seg) => (
                                <div
                                  key={seg.id}
                                  className={cn(
                                    'h-full first:rounded-l-full last:rounded-r-full transition-[width] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                                    seg.barClass,
                                  )}
                                  style={{ width: `${Math.max(2, seg.percent)}%` }}
                                />
                              ))}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
                              {compositionSegments.map((seg) => (
                                <span
                                  key={seg.id}
                                  className="inline-flex items-center gap-1.5 text-rpm-secondary"
                                >
                                  <span
                                    aria-hidden="true"
                                    className={cn('h-2 w-2 rounded-full shrink-0', seg.dotClass)}
                                  />
                                  <span className="truncate max-w-[180px]">{seg.label}</span>
                                  <span className="font-mono font-medium text-rpm-text tabular-nums">
                                    {seg.percent.toFixed(1).replace('.', ',')}%
                                  </span>
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>

                      {/* Key Metrics — Calm Architectural Hairline Grid */}
                      <div className="grid grid-cols-1 gap-x-6 border-y border-white/[0.07] sm:grid-cols-2">
                        {activeResult.metrics.map((item) => (
                          <div
                            key={item.key}
                            className="flex flex-col justify-between gap-1 border-b border-white/[0.06] py-3 last:border-b-0 sm:[&:nth-last-child(-n+2)]:border-b-0"
                          >
                            <span className="text-[11px] text-rpm-secondary">{item.label}</span>
                            <span
                              className={cn(
                                'font-mono text-base font-medium tabular-nums tracking-[-0.02em]',
                                item.highlight ? 'text-rpm-ruby-text' : 'text-rpm-text',
                              )}
                            >
                              {item.value}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Ownership Breakdown */}
                      {activeResult.breakdown.length > 0 ? (
                        <div className="space-y-2.5">
                          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-rpm-secondary">
                            Detalhamento por categoria
                          </h3>
                          <div className="overflow-x-auto rounded-[12px] border border-white/[0.06] bg-rpm-inset/75">
                            <table className="w-full min-w-[400px] border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-white/[0.07] text-rpm-secondary">
                                  <th className="px-3 py-2.5 text-left font-medium">Categoria</th>
                                  <th className="px-3 py-2.5 text-right font-medium">Total</th>
                                  <th className="px-3 py-2.5 text-right font-medium">Mensal</th>
                                  <th className="px-3 py-2.5 text-right font-medium">Peso</th>
                                </tr>
                              </thead>
                              <tbody>
                                {activeResult.breakdown.map((row) => (
                                  <tr
                                    key={row.category}
                                    className="border-b border-white/[0.06] last:border-b-0"
                                  >
                                    <td className="px-3 py-2.5 text-rpm-text">{row.label}</td>
                                    <td className="px-3 py-2.5 text-right font-mono text-rpm-text tabular-nums">
                                      {formatBrlDisplay(row.totalBrl)}
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono text-rpm-secondary tabular-nums">
                                      {formatBrlDisplay(row.monthlyBrl)}
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono text-rpm-ruby-text tabular-nums">
                                      {row.sharePercent}%
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : null}

                      {/* Ownership Excluded Items */}
                      {activeResult.excludedItems.length > 0 ? (
                        <div className="space-y-1.5 border-t border-white/[0.06] pt-3.5">
                          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-rpm-secondary">
                            Itens não incluídos no total
                          </h3>
                          <ul className="text-xs text-rpm-secondary">
                            {activeResult.excludedItems.map((item) => (
                              <li
                                key={item.category}
                                className="rpm-spec-row flex-wrap"
                              >
                                <span className="text-rpm-label">{item.label}</span>
                                <span className="text-[11px] text-rpm-muted">{item.reason}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      {/* Expandable Calculation Memory (expanded by default for auditability, using .rpm-spec-row) */}
                      {activeResult.memoryLines.length > 0 ? (
                        <div className="border-t border-white/[0.06] pt-2">
                          <button
                            type="button"
                            aria-expanded={showCalculationMemory}
                            onClick={() => setShowCalculationMemory((prev) => !prev)}
                            className="flex min-h-[42px] w-full items-center justify-between gap-2 py-2 text-left transition-colors duration-[150ms] hover:text-rpm-ruby-soft cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <FileSpreadsheet
                                className="h-4 w-4 text-rpm-ruby-text"
                                aria-hidden="true"
                              />
                              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-rpm-text">
                                Memória de cálculo
                              </span>
                            </span>
                            <ChevronDown
                              className={cn(
                                'h-4 w-4 text-rpm-secondary transition-transform duration-[200ms]',
                                showCalculationMemory && 'scale-y-[-1]',
                              )}
                              aria-hidden="true"
                            />
                          </button>

                          {showCalculationMemory ? (
                            <dl className="pt-1 text-xs">
                              {activeResult.memoryLines.map((line, index) => (
                                <div
                                  key={`${line.label}-${index}`}
                                  className="rpm-spec-row flex-col items-stretch gap-1 py-2.5"
                                >
                                  <dt className="text-[11px] text-rpm-secondary">{line.label}</dt>
                                  <dd className="font-mono text-xs text-rpm-text break-words">
                                    {line.value}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Schedule Preview Table */}
                      {visibleScheduleRows.length > 0 ? (
                        <div className="space-y-2.5 border-t border-white/[0.06] pt-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-rpm-secondary">
                              Cronograma ({activeResult.schedule.length} parcelas)
                            </h3>
                            {activeResult.schedule.length > 10 ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowFullSchedule((prev) => !prev)}
                              >
                                {showFullSchedule ? (
                                  <>
                                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                                    Resumir tabela
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                    Ver todas ({activeResult.schedule.length})
                                  </>
                                )}
                              </Button>
                            ) : null}
                          </div>

                          <div className="overflow-x-auto rounded-[12px] border border-white/[0.06] bg-rpm-inset/75">
                            <table className="w-full min-w-[460px] border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-white/[0.07] text-rpm-secondary">
                                  <th className="px-3 py-2 text-left font-medium">Mês</th>
                                  <th className="px-3 py-2 text-right font-medium">Parcela</th>
                                  <th className="px-3 py-2 text-right font-medium">Amortização</th>
                                  <th className="px-3 py-2 text-right font-medium">Juros</th>
                                  <th className="px-3 py-2 text-right font-medium">Saldo final</th>
                                </tr>
                              </thead>
                              <tbody>
                                {visibleScheduleRows.map((row, idx) => {
                                  const showGapMarker =
                                    !showFullSchedule &&
                                    activeResult.schedule.length > 10 &&
                                    idx === 6;
                                  return (
                                    <tr
                                      key={row.month}
                                      className="border-b border-white/[0.06] last:border-b-0"
                                    >
                                      <td className="px-3 py-2 font-mono text-rpm-secondary tabular-nums">
                                        {showGapMarker ? `… ${row.month}` : row.month}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono text-rpm-text tabular-nums">
                                        {formatBrlDisplay(row.installmentBrl)}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono text-rpm-label tabular-nums">
                                        {formatBrlDisplay(row.amortizationBrl)}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono text-rpm-error tabular-nums">
                                        {formatBrlDisplay(row.interestBrl)}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono text-rpm-secondary tabular-nums">
                                        {formatBrlDisplay(row.endingBalanceBrl)}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : null}

                      {/* Explicit Assumptions */}
                      {activeResult.assumptions.length > 0 ? (
                        <div className="border-t border-white/[0.06] pt-3.5 space-y-2">
                          <div className="flex items-center gap-2">
                            <Info className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                            <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-rpm-text">
                              Premissas consideradas
                            </h3>
                          </div>
                          <ul className="list-disc pl-4 space-y-1.5 text-xs text-rpm-secondary leading-relaxed">
                            {activeResult.assumptions.map((line, index) => (
                              <li key={index}>{line}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <EmptyState
                      eyebrow="Motor determinístico conectado"
                      title="Informe as premissas para gerar a memória de cálculo"
                      description="Os cálculos são executados pelo motor determinístico em precisão decimal exata (Decimal.js), sem valores presumidos ou ofertas comerciais. Use o botão de exemplo hipotético caso deseje testar o cálculo rapidamente."
                      icon={<Calculator className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
                      className="border-white/[0.06] bg-rpm-inset/50"
                    />
                  )}
                </div>

                {/* Mandatory Non-Commercial Legal Disclaimer */}
                <div className="border-t border-white/[0.06] pt-3.5 text-[11px] text-rpm-secondary leading-relaxed flex items-start gap-2.5">
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0 text-rpm-warning"
                    aria-hidden="true"
                  />
                  <p>{activeResult?.meta.disclaimer ?? FINANCIAL_DISCLAIMER}</p>
                </div>
              </div>
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
